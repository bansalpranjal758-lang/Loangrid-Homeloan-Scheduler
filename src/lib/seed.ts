import type Database from "better-sqlite3";
import { addDaysIst, istDateTimeToUtc, toIstParts } from "./time";
import type { SchedulingConfig } from "./types";

export const DEFAULT_SCHEDULING_CONFIG: SchedulingConfig = {
  businessDays: [1, 2, 3, 4, 5, 6], // Mon-Sat
  startTime: "10:00",
  endTime: "19:00",
  slotDurationMin: 30,
  bookingWindowDays: 7,
  holidays: [{ date: "2026-12-25", name: "Christmas Day" }],
};

export function seedIfEmpty(db: Database.Database, now = new Date()): void {
  const countRow = db
    .prepare("SELECT COUNT(*) as cnt FROM pocs")
    .get() as { cnt: number };
  if (countRow.cnt > 0) return;

  const nowIso = now.toISOString();
  const istNow = toIstParts(now);
  const tomorrow = addDaysIst(istNow.dateStr, 1);
  const dayAfter = addDaysIst(istNow.dateStr, 2);

  db.prepare(
    "INSERT OR REPLACE INTO scheduling_config (id, config_json, updated_at) VALUES (1, ?, ?)"
  ).run(JSON.stringify(DEFAULT_SCHEDULING_CONFIG), nowIso);

  const insertPoc = db.prepare(`
    INSERT INTO pocs (id, name, mobile, email, username, password, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertPoc.run(
    "poc-1",
    "Priya Sharma",
    "9845011223",
    "priya@loangrid.in",
    "priya",
    "pass123",
    "Active",
    "2026-11-26T03:00:00.000Z"
  );
  insertPoc.run(
    "poc-2",
    "Aarav Mehta",
    "9820133445",
    "aarav@loangrid.in",
    "aarav",
    "pass123",
    "Active",
    "2026-11-26T03:01:00.000Z"
  );
  insertPoc.run(
    "poc-3",
    "Neha Iyer",
    "9840955667",
    "neha@loangrid.in",
    "neha",
    "pass123",
    "Active",
    "2026-11-26T03:02:00.000Z"
  );

  // Start RR cursor after poc-3 so next incoming booking starts at poc-1
  db.prepare("UPDATE rr_state SET last_poc_id = 'poc-3' WHERE id = 1").run();

  const insertBooking = db.prepare(`
    INSERT INTO bookings (
      id, booking_code, customer_name, customer_mobile, customer_email,
      loan_requirement, slot_date, slot_time, slot_start_utc, slot_end_utc,
      poc_id, status, followup_date, followup_time, is_duplicate,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `);

  const insertAssign = db.prepare(`
    INSERT INTO assignment_history (
      id, booking_id, from_poc_id, from_poc_name, to_poc_id, to_poc_name,
      reason, assigned_by, assigned_at
    ) VALUES (?, ?, NULL, NULL, ?, ?, 'Auto Round-Robin Assignment', 'System', ?)
  `);

  const insertStatus = db.prepare(`
    INSERT INTO status_history (
      id, booking_id, from_status, to_status, note, changed_by, changed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const pastToday = new Date(now.getTime() - 20 * 60_000);
  const pastIst = toIstParts(pastToday);
  const tmr11 = istDateTimeToUtc(tomorrow, "11:00");
  const dayAfter15 = istDateTimeToUtc(dayAfter, "15:00");

  const samples = [
    {
      id: "bk-seed-1",
      code: "LG-1001",
      name: "Siddharth Rao",
      mobile: "9880144552",
      email: "siddharth@example.com",
      req: "New Home Loan · ₹75L · Bengaluru",
      date: pastIst.dateStr,
      time: pastIst.timeStr,
      start: pastToday.toISOString(),
      end: new Date(pastToday.getTime() + 30 * 60_000).toISOString(),
      pocId: "poc-1",
      pocName: "Priya Sharma",
      status: "Pending",
      note: "Scheduled time arrived — ready to call",
    },
    {
      id: "bk-seed-2",
      code: "LG-1002",
      name: "Karan Malhotra",
      mobile: "9811233440",
      email: "karan@example.com",
      req: "Balance Transfer · ₹90L · Mumbai",
      date: tomorrow,
      time: "11:00",
      start: tmr11.toISOString(),
      end: new Date(tmr11.getTime() + 30 * 60_000).toISOString(),
      pocId: "poc-2",
      pocName: "Aarav Mehta",
      status: "Scheduled",
      note: "Booking confirmed",
    },
    {
      id: "bk-seed-3",
      code: "LG-1003",
      name: "Aditi Joshi",
      mobile: "9766099881",
      email: null,
      req: "Home Construction · ₹45L · Pune",
      date: dayAfter,
      time: "15:00",
      start: dayAfter15.toISOString(),
      end: new Date(dayAfter15.getTime() + 30 * 60_000).toISOString(),
      pocId: "poc-3",
      pocName: "Neha Iyer",
      status: "Scheduled",
      note: "Booking confirmed",
    },
  ];

  for (const s of samples) {
    insertBooking.run(
      s.id,
      s.code,
      s.name,
      s.mobile,
      s.email,
      s.req,
      s.date,
      s.time,
      s.start,
      s.end,
      s.pocId,
      s.status,
      null,
      null,
      nowIso,
      nowIso
    );
    insertAssign.run(`ah-${s.id}`, s.id, s.pocId, s.pocName, nowIso);
    insertStatus.run(
      `sh-${s.id}`,
      s.id,
      null,
      s.status,
      s.note,
      "System",
      nowIso
    );
  }
}
