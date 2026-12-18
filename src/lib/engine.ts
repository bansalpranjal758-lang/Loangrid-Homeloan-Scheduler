import type Database from "better-sqlite3";
import crypto from "crypto";
import { DEFAULT_SCHEDULING_CONFIG } from "./seed";
import {
  addDaysIst,
  formatTime12h,
  istDateTimeToUtc,
  minutesToTime,
  timeToMinutes,
  toIstParts,
} from "./time";
import type {
  AssignmentHistoryEntry,
  AvailableSlot,
  BookingRecord,
  CallStatus,
  CustomerNotification,
  LeaveKind,
  Poc,
  PocLeave,
  SchedulingConfig,
  StatusHistoryEntry,
} from "./types";

export function validateMobile(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return null;
  return digits;
}

export function getAllPocs(db: Database.Database): Poc[] {
  return db
    .prepare("SELECT * FROM pocs ORDER BY created_at ASC, id ASC")
    .all() as Poc[];
}

export function getActivePocs(db: Database.Database): Poc[] {
  return db
    .prepare(
      "SELECT * FROM pocs WHERE status = 'Active' ORDER BY created_at ASC, id ASC"
    )
    .all() as Poc[];
}

export function getSchedulingConfig(db: Database.Database): SchedulingConfig {
  const row = db
    .prepare("SELECT config_json FROM scheduling_config WHERE id = 1")
    .get() as { config_json: string } | undefined;
  if (!row) return DEFAULT_SCHEDULING_CONFIG;
  try {
    return JSON.parse(row.config_json) as SchedulingConfig;
  } catch {
    return DEFAULT_SCHEDULING_CONFIG;
  }
}

export function saveSchedulingConfig(
  db: Database.Database,
  config: SchedulingConfig
): SchedulingConfig {
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO scheduling_config (id, config_json, updated_at) VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at`
  ).run(JSON.stringify(config), nowIso);
  return config;
}

function doesLeaveCoverSlot(
  leave: { start_date: string; end_date: string; kind: string },
  slotDate: string,
  slotMinutesFromMidnight: number
): boolean {
  if (slotDate < leave.start_date || slotDate > leave.end_date) return false;
  if (leave.kind === "full") return true;
  if (leave.kind === "half_am") return slotMinutesFromMidnight < 13 * 60 + 30;
  if (leave.kind === "half_pm") return slotMinutesFromMidnight >= 13 * 60 + 30;
  return false;
}

function isPocFreeInSlot(
  db: Database.Database,
  pocId: string,
  slotStartUtc: string,
  slotEndUtc: string,
  excludeBookingId?: string
): boolean {
  const slotIst = toIstParts(new Date(slotStartUtc));
  const leaves = db
    .prepare(
      "SELECT start_date, end_date, kind FROM poc_leaves WHERE poc_id = ? AND start_date <= ? AND end_date >= ?"
    )
    .all(pocId, slotIst.dateStr, slotIst.dateStr) as {
    start_date: string;
    end_date: string;
    kind: string;
  }[];

  for (const lv of leaves) {
    if (doesLeaveCoverSlot(lv, slotIst.dateStr, slotIst.minutesFromMidnight)) {
      return false;
    }
  }

  const params: string[] = [pocId, slotEndUtc, slotStartUtc];
  let excludeSql = "";
  if (excludeBookingId) {
    excludeSql = "AND id != ?";
    params.push(excludeBookingId);
  }
  const row = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM bookings
       WHERE poc_id = ?
         AND status IN ('Scheduled', 'Pending', 'Follow-up Required')
         AND slot_start_utc < ?
         AND slot_end_utc > ?
         ${excludeSql}`
    )
    .get(...params) as { cnt: number };
  return row.cnt === 0;
}

export function getAvailableSlots(
  db: Database.Database,
  options: { sessionKey?: string; excludeBookingId?: string; now?: Date } = {}
): AvailableSlot[] {
  const now = options.now || new Date();
  const config = getSchedulingConfig(db);
  const activePocs = getActivePocs(db);
  if (activePocs.length === 0) return [];

  // Purge expired 5-minute slot holds
  db.prepare("DELETE FROM slot_holds WHERE expires_at <= ?").run(
    now.toISOString()
  );

  const holdRows = options.sessionKey
    ? (db
        .prepare(
          "SELECT slot_start_utc, COUNT(*) as cnt FROM slot_holds WHERE session_key != ? GROUP BY slot_start_utc"
        )
        .all(options.sessionKey) as { slot_start_utc: string; cnt: number }[])
    : (db
        .prepare(
          "SELECT slot_start_utc, COUNT(*) as cnt FROM slot_holds GROUP BY slot_start_utc"
        )
        .all() as { slot_start_utc: string; cnt: number }[]);
  const holdMap = new Map(holdRows.map((h) => [h.slot_start_utc, h.cnt]));

  const holidaySet = new Set(config.holidays.map((h) => h.date));
  const nowIst = toIstParts(now);
  const startMin = timeToMinutes(config.startTime);
  const endMin = timeToMinutes(config.endTime);
  const duration = config.slotDurationMin;

  const available: AvailableSlot[] = [];

  for (let d = 0; d < config.bookingWindowDays; d++) {
    const dateStr = addDaysIst(nowIst.dateStr, d);
    if (holidaySet.has(dateStr)) continue;

    const dayOfWeek = toIstParts(istDateTimeToUtc(dateStr, "12:00")).dayOfWeek;
    if (!config.businessDays.includes(dayOfWeek)) continue;

    for (let m = startMin; m + duration <= endMin; m += duration) {
      const timeStr = minutesToTime(m);
      const slotStartDate = istDateTimeToUtc(dateStr, timeStr);
      if (slotStartDate <= now) continue; // only future slots

      const slotEndDate = new Date(slotStartDate.getTime() + duration * 60_000);
      const slotStartUtc = slotStartDate.toISOString();
      const slotEndUtc = slotEndDate.toISOString();

      let freePocs = 0;
      for (const poc of activePocs) {
        if (
          isPocFreeInSlot(
            db,
            poc.id,
            slotStartUtc,
            slotEndUtc,
            options.excludeBookingId
          )
        ) {
          freePocs++;
        }
      }

      const otherHolds = holdMap.get(slotStartUtc) || 0;
      const freeCapacity = Math.max(0, freePocs - otherHolds);
      if (freeCapacity > 0) {
        available.push({
          slotDate: dateStr,
          slotTime: timeStr,
          slotStartUtc,
          slotEndUtc,
          displayTime: formatTime12h(timeStr),
          freeCapacity,
        });
      }
    }
  }

  return available;
}

export function holdSlot(
  db: Database.Database,
  slotStartUtc: string,
  sessionKey: string,
  now = new Date()
): { ok: true; expiresAt: string } {
  db.prepare("DELETE FROM slot_holds WHERE expires_at <= ? OR session_key = ?").run(
    now.toISOString(),
    sessionKey
  );
  const expiresAt = new Date(now.getTime() + 5 * 60_000).toISOString();
  db.prepare(
    "INSERT INTO slot_holds (id, slot_start_utc, session_key, expires_at) VALUES (?, ?, ?, ?)"
  ).run(
    `hold-${crypto.randomBytes(4).toString("hex")}`,
    slotStartUtc,
    sessionKey,
    expiresAt
  );
  return { ok: true, expiresAt };
}

/**
 * Picks the next eligible (free) Active POC in Round-Robin order for the given slot.
 * Must be called inside a DB transaction.
 */
export function pickEligibleRoundRobinPoc(
  db: Database.Database,
  slotStartUtc: string,
  slotEndUtc: string,
  excludeBookingId?: string
): Poc | null {
  const activePocs = getActivePocs(db);
  if (activePocs.length === 0) return null;

  const state = db
    .prepare("SELECT last_poc_id FROM rr_state WHERE id = 1")
    .get() as { last_poc_id: string | null } | undefined;

  let startIdx = 0;
  if (state?.last_poc_id) {
    const lastIdx = activePocs.findIndex((p) => p.id === state.last_poc_id);
    if (lastIdx !== -1) {
      startIdx = (lastIdx + 1) % activePocs.length;
    }
  }

  for (let offset = 0; offset < activePocs.length; offset++) {
    const candidate = activePocs[(startIdx + offset) % activePocs.length];
    if (
      isPocFreeInSlot(
        db,
        candidate.id,
        slotStartUtc,
        slotEndUtc,
        excludeBookingId
      )
    ) {
      db.prepare("UPDATE rr_state SET last_poc_id = ? WHERE id = 1").run(
        candidate.id
      );
      return candidate;
    }
  }

  return null;
}

export interface CreateBookingInput {
  customerName: string;
  customerMobile: string;
  customerEmail?: string;
  loanRequirement?: string;
  slotDate: string; // YYYY-MM-DD IST
  slotTime: string; // HH:MM IST
  sessionKey?: string;
  now?: Date;
}

export function createBooking(
  db: Database.Database,
  input: CreateBookingInput
):
  | { ok: true; booking: BookingRecord; assignedPoc: Poc | null }
  | { ok: false; code: string; message: string } {
  const name = input.customerName.trim();
  if (!name) {
    return { ok: false, code: "VALIDATION", message: "Name is mandatory." };
  }
  const cleanMobile = validateMobile(input.customerMobile);
  if (!cleanMobile) {
    return {
      ok: false,
      code: "VALIDATION",
      message: "Please enter a valid mobile number (10–15 digits).",
    };
  }
  if (!input.slotDate || !input.slotTime) {
    return {
      ok: false,
      code: "VALIDATION",
      message: "Preferred date and time slot are mandatory.",
    };
  }

  const now = input.now || new Date();
  const nowIso = now.toISOString();

  const txn = db.transaction(() => {
    if (input.sessionKey) {
      db.prepare("DELETE FROM slot_holds WHERE session_key = ?").run(
        input.sessionKey
      );
    }

    const availableSlots = getAvailableSlots(db, {
      sessionKey: input.sessionKey,
      now,
    });
    const matchedSlot = availableSlots.find(
      (s) => s.slotDate === input.slotDate && s.slotTime === input.slotTime
    );

    if (!matchedSlot || matchedSlot.freeCapacity <= 0) {
      return {
        ok: false as const,
        code: "SLOT_UNAVAILABLE",
        message:
          "This slot is no longer available. Please choose another available slot.",
      };
    }

    const assignedPoc = pickEligibleRoundRobinPoc(
      db,
      matchedSlot.slotStartUtc,
      matchedSlot.slotEndUtc
    );
    if (!assignedPoc) {
      return {
        ok: false as const,
        code: "SLOT_UNAVAILABLE",
        message:
          "All consultants for this slot were just booked. Please select another slot.",
      };
    }

    const dupRow = db
      .prepare("SELECT id FROM bookings WHERE customer_mobile = ? LIMIT 1")
      .get(cleanMobile);
    const isDuplicate = dupRow ? 1 : 0;

    const countRow = db
      .prepare("SELECT COUNT(*) as cnt FROM bookings")
      .get() as { cnt: number };
    const seq = 1001 + countRow.cnt;
    let bookingCode = `LG-${seq}`;
    if (
      db
        .prepare("SELECT id FROM bookings WHERE booking_code = ?")
        .get(bookingCode)
    ) {
      bookingCode = `LG-${seq}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
    }
    const id = `bk-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;

    db.prepare(
      `INSERT INTO bookings (
        id, booking_code, customer_name, customer_mobile, customer_email,
        loan_requirement, slot_date, slot_time, slot_start_utc, slot_end_utc,
        poc_id, status, is_duplicate, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Scheduled', ?, ?, ?)`
    ).run(
      id,
      bookingCode,
      name,
      cleanMobile,
      input.customerEmail?.trim() || null,
      input.loanRequirement?.trim() || null,
      matchedSlot.slotDate,
      matchedSlot.slotTime,
      matchedSlot.slotStartUtc,
      matchedSlot.slotEndUtc,
      assignedPoc.id,
      isDuplicate,
      nowIso,
      nowIso
    );

    db.prepare(
      `INSERT INTO status_history (id, booking_id, from_status, to_status, note, changed_by, changed_at)
       VALUES (?, ?, NULL, 'Scheduled', ?, 'Customer', ?)`
    ).run(
      `sh-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      id,
      `Booked for ${matchedSlot.slotDate} at ${matchedSlot.displayTime}`,
      nowIso
    );

    db.prepare(
      `INSERT INTO assignment_history (id, booking_id, from_poc_id, from_poc_name, to_poc_id, to_poc_name, reason, assigned_by, assigned_at)
       VALUES (?, ?, NULL, NULL, ?, ?, 'Auto Round-Robin Assignment', 'System', ?)`
    ).run(
      `ah-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      id,
      assignedPoc.id,
      assignedPoc.name,
      nowIso
    );

    const booking = db
      .prepare("SELECT * FROM bookings WHERE id = ?")
      .get(id) as BookingRecord;

    return { ok: true as const, booking, assignedPoc };
  });

  return txn();
}

export function rescheduleBooking(
  db: Database.Database,
  bookingIdOrCode: string,
  newSlotDate: string,
  newSlotTime: string,
  options: { sessionKey?: string; now?: Date } = {}
):
  | { ok: true; booking: BookingRecord; assignedPoc: Poc }
  | { ok: false; message: string } {
  const existing = db
    .prepare("SELECT * FROM bookings WHERE id = ? OR booking_code = ?")
    .get(bookingIdOrCode, bookingIdOrCode) as BookingRecord | undefined;
  if (!existing) return { ok: false, message: "Booking not found." };
  if (["Cancelled", "Completed"].includes(existing.status)) {
    return {
      ok: false,
      message: `Cannot reschedule a ${existing.status} booking.`,
    };
  }

  const now = options.now || new Date();
  const nowIso = now.toISOString();

  const txn = db.transaction(() => {
    const available = getAvailableSlots(db, {
      sessionKey: options.sessionKey,
      excludeBookingId: existing.id,
      now,
    });
    const targetSlot = available.find(
      (s) => s.slotDate === newSlotDate && s.slotTime === newSlotTime
    );
    if (!targetSlot) {
      return {
        ok: false as const,
        message: "Selected slot is not available. Please choose another.",
      };
    }

    // Retain existing POC if Active & free in new slot (Section 8)
    let chosenPoc: Poc | null = null;
    if (existing.poc_id) {
      const currPoc = db
        .prepare("SELECT * FROM pocs WHERE id = ? AND status = 'Active'")
        .get(existing.poc_id) as Poc | undefined;
      if (
        currPoc &&
        isPocFreeInSlot(
          db,
          currPoc.id,
          targetSlot.slotStartUtc,
          targetSlot.slotEndUtc,
          existing.id
        )
      ) {
        chosenPoc = currPoc;
      }
    }

    if (!chosenPoc) {
      chosenPoc = pickEligibleRoundRobinPoc(
        db,
        targetSlot.slotStartUtc,
        targetSlot.slotEndUtc,
        existing.id
      );
    }

    if (!chosenPoc) {
      return {
        ok: false as const,
        message: "No eligible consultant available for that slot.",
      };
    }

    db.prepare(
      `UPDATE bookings SET
        slot_date = ?,
        slot_time = ?,
        slot_start_utc = ?,
        slot_end_utc = ?,
        poc_id = ?,
        status = 'Scheduled',
        updated_at = ?
       WHERE id = ?`
    ).run(
      targetSlot.slotDate,
      targetSlot.slotTime,
      targetSlot.slotStartUtc,
      targetSlot.slotEndUtc,
      chosenPoc.id,
      nowIso,
      existing.id
    );

    db.prepare(
      `INSERT INTO status_history (id, booking_id, from_status, to_status, note, changed_by, changed_at)
       VALUES (?, ?, ?, 'Scheduled', ?, 'Customer', ?)`
    ).run(
      `sh-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      existing.id,
      existing.status,
      `Rescheduled from ${existing.slot_date} ${existing.slot_time} to ${targetSlot.slotDate} ${targetSlot.displayTime}`,
      nowIso
    );

    if (chosenPoc.id !== existing.poc_id) {
      const oldPoc = existing.poc_id
        ? (db
            .prepare("SELECT name FROM pocs WHERE id = ?")
            .get(existing.poc_id) as { name: string } | undefined)
        : undefined;
      db.prepare(
        `INSERT INTO assignment_history (id, booking_id, from_poc_id, from_poc_name, to_poc_id, to_poc_name, reason, assigned_by, assigned_at)
         VALUES (?, ?, ?, ?, ?, ?, 'Customer Reschedule Reassignment', 'System', ?)`
      ).run(
        `ah-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
        existing.id,
        existing.poc_id,
        oldPoc?.name || null,
        chosenPoc.id,
        chosenPoc.name,
        nowIso
      );
    }

    const updated = db
      .prepare("SELECT * FROM bookings WHERE id = ?")
      .get(existing.id) as BookingRecord;
    return { ok: true as const, booking: updated, assignedPoc: chosenPoc };
  });

  return txn();
}

export function cancelBooking(
  db: Database.Database,
  bookingIdOrCode: string,
  changedBy = "Customer",
  note = "Cancelled by customer",
  now = new Date()
): { ok: true; booking: BookingRecord } | { ok: false; message: string } {
  const existing = db
    .prepare("SELECT * FROM bookings WHERE id = ? OR booking_code = ?")
    .get(bookingIdOrCode, bookingIdOrCode) as BookingRecord | undefined;
  if (!existing) return { ok: false, message: "Booking not found." };

  const nowIso = now.toISOString();
  db.transaction(() => {
    db.prepare(
      "UPDATE bookings SET status = 'Cancelled', updated_at = ? WHERE id = ?"
    ).run(nowIso, existing.id);

    db.prepare(
      `INSERT INTO status_history (id, booking_id, from_status, to_status, note, changed_by, changed_at)
       VALUES (?, ?, ?, 'Cancelled', ?, ?, ?)`
    ).run(
      `sh-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      existing.id,
      existing.status,
      note,
      changedBy,
      nowIso
    );
  })();

  const updated = db
    .prepare("SELECT * FROM bookings WHERE id = ?")
    .get(existing.id) as BookingRecord;
  return { ok: true, booking: updated };
}

export function updateBookingStatus(
  db: Database.Database,
  bookingId: string,
  input: {
    status: CallStatus;
    note?: string;
    followupDate?: string;
    followupTime?: string;
    changedBy: string;
    now?: Date;
  }
): { ok: true; booking: BookingRecord } | { ok: false; message: string } {
  const existing = db
    .prepare("SELECT * FROM bookings WHERE id = ?")
    .get(bookingId) as BookingRecord | undefined;
  if (!existing) return { ok: false, message: "Booking not found." };

  const nowIso = (input.now || new Date()).toISOString();
  db.transaction(() => {
    db.prepare(
      `UPDATE bookings SET
        status = ?,
        followup_date = COALESCE(?, followup_date),
        followup_time = COALESCE(?, followup_time),
        updated_at = ?
       WHERE id = ?`
    ).run(
      input.status,
      input.followupDate || null,
      input.followupTime || null,
      nowIso,
      bookingId
    );

    const noteParts = [
      input.note?.trim(),
      input.status === "Follow-up Required" && input.followupDate
        ? `Follow-up: ${input.followupDate} ${input.followupTime || ""}`.trim()
        : null,
    ].filter(Boolean);

    db.prepare(
      `INSERT INTO status_history (id, booking_id, from_status, to_status, note, changed_by, changed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `sh-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      bookingId,
      existing.status,
      input.status,
      noteParts.join(" · ") || null,
      input.changedBy,
      nowIso
    );
  })();

  const updated = db
    .prepare("SELECT * FROM bookings WHERE id = ?")
    .get(bookingId) as BookingRecord;
  return { ok: true, booking: updated };
}

export function reassignBooking(
  db: Database.Database,
  bookingId: string,
  targetPocId: string,
  assignedBy = "Admin",
  reason = "Admin Manual Reassignment",
  now = new Date()
): { ok: true; booking: BookingRecord } | { ok: false; message: string } {
  const existing = db
    .prepare("SELECT * FROM bookings WHERE id = ?")
    .get(bookingId) as BookingRecord | undefined;
  if (!existing) return { ok: false, message: "Booking not found." };

  const targetPoc = db
    .prepare("SELECT * FROM pocs WHERE id = ?")
    .get(targetPocId) as Poc | undefined;
  if (!targetPoc) return { ok: false, message: "Target POC not found." };

  const oldPoc = existing.poc_id
    ? (db
        .prepare("SELECT name FROM pocs WHERE id = ?")
        .get(existing.poc_id) as { name: string } | undefined)
    : undefined;

  const nowIso = now.toISOString();
  db.transaction(() => {
    db.prepare(
      "UPDATE bookings SET poc_id = ?, updated_at = ? WHERE id = ?"
    ).run(targetPocId, nowIso, bookingId);

    db.prepare(
      `INSERT INTO assignment_history (id, booking_id, from_poc_id, from_poc_name, to_poc_id, to_poc_name, reason, assigned_by, assigned_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `ah-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      bookingId,
      existing.poc_id,
      oldPoc?.name || null,
      targetPoc.id,
      targetPoc.name,
      reason,
      assignedBy,
      nowIso
    );
  })();

  const updated = db
    .prepare("SELECT * FROM bookings WHERE id = ?")
    .get(bookingId) as BookingRecord;
  return { ok: true, booking: updated };
}

export function getBookingDetails(
  db: Database.Database,
  bookingIdOrCode: string
): {
  booking: BookingRecord;
  poc: Poc | null;
  statusHistory: StatusHistoryEntry[];
  assignmentHistory: AssignmentHistoryEntry[];
  notifications: CustomerNotification[];
} | null {
  const booking = db
    .prepare("SELECT * FROM bookings WHERE id = ? OR booking_code = ?")
    .get(bookingIdOrCode, bookingIdOrCode) as BookingRecord | undefined;
  if (!booking) return null;

  const poc = booking.poc_id
    ? ((db
        .prepare("SELECT * FROM pocs WHERE id = ?")
        .get(booking.poc_id) as Poc | undefined) || null)
    : null;

  const statusHistory = db
    .prepare(
      "SELECT * FROM status_history WHERE booking_id = ? ORDER BY changed_at DESC"
    )
    .all(booking.id) as StatusHistoryEntry[];

  const assignmentHistory = db
    .prepare(
      "SELECT * FROM assignment_history WHERE booking_id = ? ORDER BY assigned_at DESC"
    )
    .all(booking.id) as AssignmentHistoryEntry[];

  const notifications = db
    .prepare(
      "SELECT * FROM notifications WHERE booking_id = ? ORDER BY created_at DESC"
    )
    .all(booking.id) as CustomerNotification[];

  return { booking, poc, statusHistory, assignmentHistory, notifications };
}

export function markPocLeave(
  db: Database.Database,
  pocId: string,
  input: {
    startDate: string;
    endDate?: string;
    kind?: LeaveKind;
    reason?: string;
    actor?: string;
    now?: Date;
  }
):
  | {
      ok: true;
      leave: PocLeave;
      reassigned: { bookingCode: string; toPocName: string }[];
      unassigned: { bookingCode: string }[];
      skippedCount: number;
    }
  | { ok: false; message: string } {
  const poc = db.prepare("SELECT * FROM pocs WHERE id = ?").get(pocId) as
    | Poc
    | undefined;
  if (!poc) return { ok: false, message: "POC not found." };

  const startDate = input.startDate;
  const endDate = input.endDate || startDate;
  if (!startDate || endDate < startDate) {
    return { ok: false, message: "Invalid leave date range." };
  }

  const kind: LeaveKind = input.kind || "full";
  const reason = input.reason?.trim() || "Sick Leave";
  const actor = input.actor || poc.name;
  const now = input.now || new Date();
  const nowIso = now.toISOString();
  const leaveId = `lv-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;

  const txn = db.transaction(() => {
    db.prepare(
      `INSERT INTO poc_leaves (id, poc_id, start_date, end_date, kind, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(leaveId, pocId, startDate, endDate, kind, reason, nowIso);

    // Fetch only future bookings not Completed or Cancelled
    const futureBookings = db
      .prepare(
        `SELECT * FROM bookings
         WHERE poc_id = ?
           AND slot_start_utc > ?
           AND status NOT IN ('Completed', 'Cancelled')
         ORDER BY slot_start_utc ASC`
      )
      .all(pocId, nowIso) as BookingRecord[];

    const reassigned: { bookingCode: string; toPocName: string }[] = [];
    const unassigned: { bookingCode: string }[] = [];
    let skippedCount = 0;

    for (const bk of futureBookings) {
      const slotMinutes = timeToMinutes(bk.slot_time);
      if (
        !doesLeaveCoverSlot(
          { start_date: startDate, end_date: endDate, kind },
          bk.slot_date,
          slotMinutes
        )
      ) {
        skippedCount++;
        continue;
      }

      const newPoc = pickEligibleRoundRobinPoc(
        db,
        bk.slot_start_utc,
        bk.slot_end_utc,
        bk.id
      );

      db.prepare(
        "UPDATE bookings SET poc_id = ?, updated_at = ? WHERE id = ?"
      ).run(newPoc ? newPoc.id : null, nowIso, bk.id);

      if (newPoc) {
        reassigned.push({
          bookingCode: bk.booking_code,
          toPocName: newPoc.name,
        });

        db.prepare(
          `INSERT INTO assignment_history (id, booking_id, from_poc_id, from_poc_name, to_poc_id, to_poc_name, reason, assigned_by, assigned_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          `ah-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
          bk.id,
          poc.id,
          poc.name,
          newPoc.id,
          newPoc.name,
          `Auto Leave Reassignment (${reason})`,
          actor,
          nowIso
        );

        // Notify customer because their assigned consultant changed
        db.prepare(
          `INSERT INTO notifications (id, booking_id, booking_code, recipient_mobile, message, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          `notif-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
          bk.id,
          bk.booking_code,
          bk.customer_mobile,
          `Update for ${bk.booking_code}: Your loan consultant for ${bk.slot_date} at ${formatTime12h(bk.slot_time)} is now ${newPoc.name}.`,
          nowIso
        );
      } else {
        unassigned.push({ bookingCode: bk.booking_code });

        db.prepare(
          `INSERT INTO assignment_history (id, booking_id, from_poc_id, from_poc_name, to_poc_id, to_poc_name, reason, assigned_by, assigned_at)
           VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, ?)`
        ).run(
          `ah-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
          bk.id,
          poc.id,
          poc.name,
          `Unassigned (Leave — No POC Available)`,
          actor,
          nowIso
        );
      }
    }

    const leave = db
      .prepare("SELECT * FROM poc_leaves WHERE id = ?")
      .get(leaveId) as PocLeave;

    return { ok: true as const, leave, reassigned, unassigned, skippedCount };
  });

  return txn();
}

export function cancelPocLeave(
  db: Database.Database,
  pocId: string,
  leaveId: string
): { ok: true } | { ok: false; message: string } {
  const res = db
    .prepare("DELETE FROM poc_leaves WHERE id = ? AND poc_id = ?")
    .run(leaveId, pocId);
  if (res.changes === 0) {
    return { ok: false, message: "Leave record not found." };
  }
  return { ok: true };
}
