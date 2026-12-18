# LoanGrid — Consultation Call Scheduling & Management

Full-stack Next.js + SQLite (`better-sqlite3`) implementation of the **LoanGrid Consultation Call Scheduling & Management MVP**.

## Views
- **Schedule Call (`/`)**: Date & available time-slot picker (7-day window, 30-min default slots, 5-min temporary slot hold, atomic Round-Robin assignment), booking confirmation with `Booking ID`, and **Reschedule / Cancel**.
- **POC Dashboard (`/poc`)**: Individual POC login (`priya`, `aarav`, `neha` / `pass123`), scheduled calls table, customer details with `tel:` dial link, status updates (`Scheduled`, `Pending`, `Contacted`, `Follow-up Required` + follow-up date/time, `Not Reachable`, `Cancelled`, `Completed`), and conversation notes.
- **Admin Panel (`/admin`)**: Scheduled calls dashboard with Date/POC/Status/Search filters, `Possible Duplicate` and `Needs Reassignment` flags, manual reassignment with history, dynamic POC management, and Scheduling Configuration (Business Days, Hours, Slot Duration, Booking Window, Holidays).

## Run Locally

```bash
npm install
npm test
npm run dev
```
