# LoanGrid Slot Availability & Round-Robin Assignment Logic

This document explains how consultation slots, temporary holds, Round-Robin assignment, rescheduling, and cancellations work.

---

## 1. Slot Availability (`getAvailableSlots`)

For each day in `0 .. bookingWindowDays - 1` (IST):
1. Skip configured **Holidays** and closed **Business Days**.
2. Generate time slots between `startTime` and `endTime` at `slotDurationMin` intervals (default `30 min`).
3. Exclude slots that are already in the past (`slotStartUtc <= now`).
4. Count how many `Active` POCs are **not on leave** during that slot (`poc_leaves` full day or matching half-day window) and have **no overlapping active booking** (`Scheduled`, `Pending`, `Follow-up Required`).
5. Subtract active **5-minute slot holds** (`slot_holds`) from other customer sessions.
6. Return **only slots with `freeCapacity > 0`** — if all active available POCs are booked or on leave for a slot, that slot is hidden from customers.

---

## 2. Atomic Booking & Round-Robin Assignment

```mermaid
flowchart TD
    A["Customer selects slot (5-min hold)"] --> B["Submits Booking Form"]
    B --> C["Start Atomic SQLite Transaction"]
    C --> D["Release caller's slot hold & re-check freeCapacity > 0"]
    D -- Full --> E["Reject cleanly (409 Slot Unavailable)"]
    D -- Available --> F["Rotate Active POCs from rr_state.last_poc_id + 1"]
    F --> G["Pick first Active POC who is free in this slot"]
    G --> H["Save Booking (Scheduled), update rr_state.last_poc_id,<br/>write status_history & assignment_history"]
```

- **Example**: If POC A and POC C already have a booking at `11:00 AM` while POC B is free, the `11:00 AM` slot remains visible (`1 open`), and the Round-Robin rotation selects **POC B**.
- **Duplicate detection**: Repeat bookings from the same mobile number are created and flagged with `is_duplicate = 1` for Admin visibility.

---

## 3. Rescheduling, Cancellation & Deactivation

- **Customer Reschedule**: Checks availability for the new slot; retains the existing POC if `Active` and free in the new slot, otherwise selects the next eligible POC via Round-Robin.
- **Customer Cancel**: Marks booking `Cancelled`, immediately releasing that POC's slot capacity so other customers can book it.
- **POC Deactivated**: Excludes that POC from future Round-Robin assignments; any active bookings assigned to them are flagged on Admin's dashboard for manual reassignment.
- **POC Sick / On Leave (`markPocLeave`)**:
  - Covers `full` day, `half_am` (`< 13:30 IST`), or `half_pm` (`>= 13:30 IST`) across `[startDate, endDate]`.
  - Excludes the POC from `getAvailableSlots` and `pickEligibleRoundRobinPoc` for matching slots.
  - Iterates future non-`Completed`/non-`Cancelled` bookings overlapping the leave, preserves customer date & time, and auto-reassigns each via Round-Robin (logging `assignment_history` and a customer `notifications` record).
  - If no eligible POC is free for a slot, sets `poc_id = NULL` (`Unassigned`) so Admin can handle it manually.
- **Cancel Leave (`cancelPocLeave`)**: Deletes the leave record so the POC becomes eligible for new assignments again; already-reassigned bookings remain unchanged.
- **Due Call Promotion**: Bookings whose `slot_start_utc <= now` automatically promote from `Scheduled` to `Pending`.
