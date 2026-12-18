import { describe, expect, it } from "vitest";
import { getDb } from "../db";
import {
  cancelBooking,
  cancelPocLeave,
  createBooking,
  getAvailableSlots,
  getBookingDetails,
  holdSlot,
  markPocLeave,
  reassignBooking,
  rescheduleBooking,
  saveSchedulingConfig,
  updateBookingStatus,
} from "../engine";
import { DEFAULT_SCHEDULING_CONFIG, seedIfEmpty } from "../seed";

function setupTestDb(now = new Date("2026-11-26T04:00:00.000Z")) {
  // 2026-11-26 09:30 IST (Thursday)
  const db = getDb(":memory:");
  seedIfEmpty(db, now);
  return { db, now };
}

describe("LoanGrid Consultation Call Scheduling & Management", () => {
  it("generates only future slots inside business hours, excluding closed days and holidays", () => {
    const { db, now } = setupTestDb();
    saveSchedulingConfig(db, {
      ...DEFAULT_SCHEDULING_CONFIG,
      holidays: [{ date: "2026-11-27", name: "Holiday Friday" }],
    });

    const slots = getAvailableSlots(db, { now });
    expect(slots.length).toBeGreaterThan(0);
    // All slots must be strictly in the future
    expect(slots.every((s) => new Date(s.slotStartUtc) > now)).toBe(true);
    // Holiday 2026-11-27 excluded
    expect(slots.some((s) => s.slotDate === "2026-11-27")).toBe(false);
    // Sunday (day 0 = 2026-11-29) excluded
    expect(slots.some((s) => s.slotDate === "2026-11-29")).toBe(false);
  });

  it("assigns via Round-Robin, selects free POC when others are occupied, and hides full slots", () => {
    const { db, now } = setupTestDb();
    const targetDate = "2026-11-28"; // Saturday
    const targetTime = "11:00";

    // 3 active POCs (poc-1, poc-2, poc-3) -> 3 bookings fill 11:00 completely
    const b1 = createBooking(db, {
      customerName: "C1",
      customerMobile: "9000000001",
      slotDate: targetDate,
      slotTime: targetTime,
      now,
    });
    const b2 = createBooking(db, {
      customerName: "C2",
      customerMobile: "9000000002",
      slotDate: targetDate,
      slotTime: targetTime,
      now,
    });
    const b3 = createBooking(db, {
      customerName: "C3",
      customerMobile: "9000000003",
      slotDate: targetDate,
      slotTime: targetTime,
      now,
    });

    expect(b1.ok && b1.assignedPoc?.id).toBe("poc-1");
    expect(b2.ok && b2.assignedPoc?.id).toBe("poc-2");
    expect(b3.ok && b3.assignedPoc?.id).toBe("poc-3");

    // Now 11:00 on 2026-11-28 has 0 capacity -> must NOT appear in available slots
    const slotsAfter = getAvailableSlots(db, { now });
    expect(
      slotsAfter.some(
        (s) => s.slotDate === targetDate && s.slotTime === targetTime
      )
    ).toBe(false);

    // 4th booking on same slot must fail cleanly
    const b4 = createBooking(db, {
      customerName: "C4",
      customerMobile: "9000000004",
      slotDate: targetDate,
      slotTime: targetTime,
      now,
    });
    expect(b4.ok).toBe(false);
  });

  it("supports 5-minute temporary slot holds and releases capacity on cancellation", () => {
    const { db, now } = setupTestDb();
    // Leave only poc-1 active so slot capacity is 1
    db.prepare("UPDATE pocs SET status = 'Inactive' WHERE id != 'poc-1'").run();

    const slots = getAvailableSlots(db, { now });
    const slot = slots[0];

    // Session A holds the slot
    holdSlot(db, slot.slotStartUtc, "session-A", now);

    // Session B should no longer see that slot while held
    const slotsForB = getAvailableSlots(db, { sessionKey: "session-B", now });
    expect(
      slotsForB.some((s) => s.slotStartUtc === slot.slotStartUtc)
    ).toBe(false);

    // Session A confirms the booking
    const booked = createBooking(db, {
      customerName: "Session A",
      customerMobile: "9111111111",
      slotDate: slot.slotDate,
      slotTime: slot.slotTime,
      sessionKey: "session-A",
      now,
    });
    expect(booked.ok).toBe(true);
    if (!booked.ok) return;

    // Customer cancels -> slot capacity is released immediately
    cancelBooking(db, booked.booking.id, "Customer", "Changed plans", now);
    const slotsAfterCancel = getAvailableSlots(db, { now });
    expect(
      slotsAfterCancel.some((s) => s.slotStartUtc === slot.slotStartUtc)
    ).toBe(true);
  });

  it("reschedules retaining existing POC if free, or assigns another eligible POC", () => {
    const { db, now } = setupTestDb();
    const date = "2026-11-28";

    const b1 = createBooking(db, {
      customerName: "Resched User",
      customerMobile: "9222222222",
      slotDate: date,
      slotTime: "10:00",
      now,
    });
    expect(b1.ok).toBe(true);
    if (!b1.ok || !b1.assignedPoc) return;
    const origPocId = b1.assignedPoc.id;

    // Reschedule to 14:00 when origPoc is free -> retains origPocId
    const r1 = rescheduleBooking(db, b1.booking.id, date, "14:00", { now });
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.assignedPoc.id).toBe(origPocId);
    }

    // Occupy origPoc at 16:00 with another customer, then reschedule b1 to 16:00 -> picks different POC
    db.prepare(
      `INSERT INTO bookings (id, booking_code, customer_name, customer_mobile, slot_date, slot_time, slot_start_utc, slot_end_utc, poc_id, status, is_duplicate, created_at, updated_at)
       VALUES ('bk-block', 'LG-9999', 'Blocker', '9999999999', ?, '16:00', ?, ?, ?, 'Scheduled', 0, ?, ?)`
    ).run(
      date,
      getAvailableSlots(db, { now }).find(
        (s) => s.slotDate === date && s.slotTime === "16:00"
      )!.slotStartUtc,
      getAvailableSlots(db, { now }).find(
        (s) => s.slotDate === date && s.slotTime === "16:00"
      )!.slotEndUtc,
      origPocId,
      now.toISOString(),
      now.toISOString()
    );

    const r2 = rescheduleBooking(db, b1.booking.id, date, "16:00", { now });
    expect(r2.ok).toBe(true);
    if (r2.ok) {
      expect(r2.assignedPoc.id).not.toBe(origPocId);
    }
  });

  it("flags duplicate mobile bookings, records follow-up status, and preserves reassignment history", () => {
    const { db, now } = setupTestDb();
    const first = createBooking(db, {
      customerName: "Dup User",
      customerMobile: "9333333333",
      slotDate: "2026-11-28",
      slotTime: "10:00",
      now,
    });
    const second = createBooking(db, {
      customerName: "Dup User",
      customerMobile: "9333333333",
      slotDate: "2026-11-28",
      slotTime: "12:00",
      now,
    });
    expect(first.ok && first.booking.is_duplicate).toBe(0);
    expect(second.ok && second.booking.is_duplicate).toBe(1);
    if (!first.ok) return;

    updateBookingStatus(db, first.booking.id, {
      status: "Follow-up Required",
      note: "Call back with rate sheet",
      followupDate: "2026-11-30",
      followupTime: "11:00",
      changedBy: "Priya Sharma",
      now,
    });

    reassignBooking(db, first.booking.id, "poc-2", "Admin", "Manual Reassign", now);

    const details = getBookingDetails(db, first.booking.id);
    expect(details?.booking.status).toBe("Follow-up Required");
    expect(details?.booking.followup_date).toBe("2026-11-30");
    expect(details?.booking.poc_id).toBe("poc-2");
    expect(details?.assignmentHistory.length).toBe(2);
    expect(details?.statusHistory.length).toBe(2);
  });

  it("auto-reassigns upcoming bookings on full sick leave, flags full slots Unassigned, and logs customer notifications", () => {
    const { db, now } = setupTestDb();
    const date = "2026-11-27";

    // Create 3 bookings for poc-1 at 10:00, 11:00, 12:00
    const b10 = createBooking(db, { customerName: "Cust 10", customerMobile: "9000000010", slotDate: date, slotTime: "10:00", now });
    const b11 = createBooking(db, { customerName: "Cust 11", customerMobile: "9000000011", slotDate: date, slotTime: "11:00", now });
    const b12 = createBooking(db, { customerName: "Cust 12", customerMobile: "9000000012", slotDate: date, slotTime: "12:00", now });
    if (!b10.ok || !b11.ok || !b12.ok) throw new Error("Setup bookings failed");
    if (b10.booking.poc_id !== "poc-1") reassignBooking(db, b10.booking.id, "poc-1", "Admin", "Test Setup", now);
    if (b11.booking.poc_id !== "poc-1") reassignBooking(db, b11.booking.id, "poc-1", "Admin", "Test Setup", now);
    if (b12.booking.poc_id !== "poc-1") reassignBooking(db, b12.booking.id, "poc-1", "Admin", "Test Setup", now);

    // Fill 14:00 across all 3 POCs (poc-1, poc-2, poc-3)
    const f1 = createBooking(db, { customerName: "Slot14 A", customerMobile: "9000000141", slotDate: date, slotTime: "14:00", now });
    const f2 = createBooking(db, { customerName: "Slot14 B", customerMobile: "9000000142", slotDate: date, slotTime: "14:00", now });
    const f3 = createBooking(db, { customerName: "Slot14 C", customerMobile: "9000000143", slotDate: date, slotTime: "14:00", now });
    if (!f1.ok || !f2.ok || !f3.ok) throw new Error("14:00 bookings failed");
    const poc1Slot14 = [f1.booking, f2.booking, f3.booking].find((b) => b.poc_id === "poc-1");
    expect(poc1Slot14).toBeTruthy();
    if (!poc1Slot14) return;

    const leaveRes = markPocLeave(db, "poc-1", {
      startDate: date,
      endDate: date,
      kind: "full",
      reason: "Sick Leave",
      actor: "Priya Sharma",
      now,
    });

    expect(leaveRes.ok).toBe(true);
    if (!leaveRes.ok) return;
    expect(leaveRes.reassigned.length).toBe(3);
    expect(leaveRes.unassigned.length).toBe(1);
    expect(leaveRes.unassigned[0].bookingCode).toBe(poc1Slot14.booking_code);

    const details10 = getBookingDetails(db, b10.booking.id);
    expect(details10?.booking.poc_id).not.toBe("poc-1");
    expect(details10?.booking.poc_id).toBeTruthy();
    expect(details10?.notifications.length).toBeGreaterThanOrEqual(1);

    const details14 = getBookingDetails(db, poc1Slot14.id);
    expect(details14?.booking.poc_id).toBeNull();
    expect(details14?.booking.slot_date).toBe(date);
    expect(details14?.booking.slot_time).toBe("14:00");
  });

  it("handles half-day leave only for overlapping hours and skips past, completed, or cancelled bookings", () => {
    const { db, now } = setupTestDb(); // 2026-11-26 09:30 IST
    const date = "2026-11-26";

    const morningCancelled = createBooking(db, { customerName: "Cancel AM", customerMobile: "9111111101", slotDate: date, slotTime: "10:00", now });
    const morningDone = createBooking(db, { customerName: "Done AM", customerMobile: "9111111102", slotDate: date, slotTime: "10:30", now });
    const pastSlot = createBooking(db, { customerName: "Past Slot", customerMobile: "9111111103", slotDate: date, slotTime: "11:00", now });
    const futureMorning = createBooking(db, { customerName: "Future AM", customerMobile: "9111111104", slotDate: date, slotTime: "13:00", now });
    const futureAfternoon = createBooking(db, { customerName: "Future PM", customerMobile: "9111111105", slotDate: date, slotTime: "15:00", now });
    if (!morningCancelled.ok || !morningDone.ok || !pastSlot.ok || !futureMorning.ok || !futureAfternoon.ok) {
      throw new Error("Setup bookings failed");
    }

    for (const b of [morningCancelled.booking, morningDone.booking, pastSlot.booking, futureMorning.booking, futureAfternoon.booking]) {
      if (b.poc_id !== "poc-1") reassignBooking(db, b.id, "poc-1", "Admin", "Setup", now);
    }

    cancelBooking(db, morningCancelled.booking.id, "Customer", "No longer needed", now);
    updateBookingStatus(db, morningDone.booking.id, { status: "Completed", note: "Done early", changedBy: "Priya Sharma", now });

    // Advance clock to 12:00 IST so 11:00 is past, 13:00 (AM) and 15:00 (PM) are future
    const midDay = new Date("2026-11-26T06:30:00.000Z");
    const leaveRes = markPocLeave(db, "poc-1", {
      startDate: date,
      kind: "half_am",
      reason: "Doctor visit",
      actor: "Priya Sharma",
      now: midDay,
    });

    expect(leaveRes.ok).toBe(true);
    if (!leaveRes.ok) return;
    expect(leaveRes.reassigned.map((r) => r.bookingCode)).toEqual([futureMorning.booking.booking_code]);
    expect(leaveRes.unassigned.length).toBe(0);

    expect(getBookingDetails(db, morningCancelled.booking.id)?.booking.poc_id).toBe("poc-1");
    expect(getBookingDetails(db, morningDone.booking.id)?.booking.poc_id).toBe("poc-1");
    expect(getBookingDetails(db, pastSlot.booking.id)?.booking.poc_id).toBe("poc-1");
    expect(getBookingDetails(db, futureMorning.booking.id)?.booking.poc_id).not.toBe("poc-1");
    expect(getBookingDetails(db, futureAfternoon.booking.id)?.booking.poc_id).toBe("poc-1");
  });

  it("restores POC eligibility when leave is cancelled without reverting reassigned bookings", () => {
    const { db, now } = setupTestDb();
    const date = "2026-11-27";

    const b1 = createBooking(db, { customerName: "Reassign Keep", customerMobile: "9222222201", slotDate: date, slotTime: "10:00", now });
    if (!b1.ok) throw new Error("Setup failed");
    if (b1.booking.poc_id !== "poc-1") reassignBooking(db, b1.booking.id, "poc-1", "Admin", "Setup", now);

    const leaveRes = markPocLeave(db, "poc-1", {
      startDate: date,
      kind: "full",
      reason: "Sick Leave",
      now,
    });
    expect(leaveRes.ok).toBe(true);
    if (!leaveRes.ok) return;

    const newOwnerBeforeCancel = getBookingDetails(db, b1.booking.id)?.booking.poc_id;
    expect(newOwnerBeforeCancel).not.toBe("poc-1");

    // While on leave, 16:30 only has 2 active non-leave POCs
    const slot1630WhileOnLeave = getAvailableSlots(db, { now }).find((s) => s.slotDate === date && s.slotTime === "16:30");
    expect(slot1630WhileOnLeave?.freeCapacity).toBe(2);

    const cancelRes = cancelPocLeave(db, "poc-1", leaveRes.leave.id);
    expect(cancelRes.ok).toBe(true);

    // Already-reassigned booking remains unchanged
    expect(getBookingDetails(db, b1.booking.id)?.booking.poc_id).toBe(newOwnerBeforeCancel);

    // After cancelling leave, 16:30 capacity is restored to 3 and poc-1 can be assigned again
    const slot1630AfterCancel = getAvailableSlots(db, { now }).find((s) => s.slotDate === date && s.slotTime === "16:30");
    expect(slot1630AfterCancel?.freeCapacity).toBe(3);

    const x1 = createBooking(db, { customerName: "X1", customerMobile: "9222222211", slotDate: date, slotTime: "16:30", now });
    const x2 = createBooking(db, { customerName: "X2", customerMobile: "9222222212", slotDate: date, slotTime: "16:30", now });
    const x3 = createBooking(db, { customerName: "X3", customerMobile: "9222222213", slotDate: date, slotTime: "16:30", now });
    expect(x1.ok && x2.ok && x3.ok).toBe(true);
    if (x1.ok && x2.ok && x3.ok) {
      const assignedIds = [x1.booking.poc_id, x2.booking.poc_id, x3.booking.poc_id];
      expect(assignedIds).toContain("poc-1");
    }
  });
});
