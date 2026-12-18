# LoanGrid – Consultation Call Scheduling & Management (MVP PRD)

**Date:** 26 November 2026

## 1. Overview
LoanGrid provides home loan consultation services to customers exploring home loan options. Customers schedule a consultation callback by selecting a preferred date and available time slot. The backend automatically assigns an eligible active POC via Round-Robin, POCs manage their scheduled calls and update status/notes, and Admin has full visibility and control over scheduled calls, POCs, and scheduling configuration.

## 2. User Roles
| User | Responsibility | Route |
| :--- | :--- | :--- |
| **Customer** | Schedule, reschedule, or cancel a consultation call | `/` |
| **POC** | View assigned calls, contact customers, add notes, update status | `/poc` |
| **Admin** | Monitor all bookings, reassign POCs, manage POCs & scheduling config | `/admin` |

## 3. Customer Flow (`/`)
- **Fields**: `Name` (Mandatory), `Mobile Number` (Mandatory), `Email` (Optional), `Loan Amount / Requirement` (Optional), `Preferred Date` (Mandatory), `Preferred Time Slot` (Mandatory).
- **Date & Time Selection**: Next `bookingWindowDays` (default 7 days), skipping closed business days, holidays, past slots, and slots with 0 free POC capacity.
- **5-Minute Temporary Hold**: Selecting a slot holds capacity for 5 minutes while confirming; atomic booking transaction prevents double-booking the last capacity.
- **Confirmation**: Unique `Booking ID` (`LG-XXXX`), assigned POC, and message: *"Your consultation call has been scheduled for <Day> at <Time>. Our loan consultant will contact you."*
- **Reschedule & Cancel**: Customers can reschedule to a new available slot (retaining same POC if free, else Round-Robin) or cancel (immediately releasing POC slot capacity).

## 4. POC Dashboard (`/poc`)
- Individual login (`username` + `password`).
- **My Scheduled Calls**: `Booking ID`, `Customer Name`, `Mobile Number`, `Loan Requirement`, `Scheduled Date`, `Scheduled Time`, `Status`.
- **Call Management**: Direct `tel:` dial link, customer details, notes history, and status updates (`Scheduled`, `Pending`, `Contacted`, `Follow-up Required` with follow-up date/time, `Not Reachable`, `Cancelled`, `Completed`).
- **Simple Leave / Sick Leave**: POCs can mark themselves Sick / On Leave (`Full Day`, `Half Day - Morning`, `Half Day - Afternoon`) or cancel leave directly from `/poc`.

## 5. Admin Panel (`/admin`)
- **Scheduled Calls Dashboard**: Filters by Date, Assigned POC, Booking Status, and Customer Name/Mobile; flags `Possible Duplicate`, `Auto-Reassigned` (with original POC name), and `Unassigned` / `Needs Reassignment`; manual reassignment preserving date/time and retaining assignment & status history; displays simulated Customer Notifications log.
- **POC Management**: Dynamically Add/Edit/Activate/Deactivate POCs (`Name`, `Mobile`, `Email`, `Login Credentials`, `Status`), view Assigned / Pending / Completed counts, and mark/cancel leave on behalf of any POC.
- **Scheduling Configuration**: Business Days, Business Hours (start/end), Slot Duration (15/30/60 min), Booking Window (days), and Holidays.

## 6. Simple Leave & Auto-Reassignment Rules
1. Only **future** active bookings (`slot_start_utc > now`, status not `Completed` or `Cancelled`) falling within the leave period (`full`, `half_am` `< 13:30 IST`, `half_pm` `>= 13:30 IST`) are reassigned.
2. Each affected booking keeps its customer-chosen date & time and is automatically reassigned to an available `Active` POC via Round-Robin (respecting existing calls, slot capacity, and other POC leaves).
3. If no POC has free capacity in that slot, the booking is marked **Unassigned** for Admin action.
4. Customers receive a notification entry when their assigned consultant changes, and `assignment_history` preserves the trail.
5. Cancelling leave restores the POC's future slot eligibility while leaving already-reassigned bookings unchanged.
