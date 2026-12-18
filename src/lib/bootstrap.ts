import type Database from "better-sqlite3";
import { getDb } from "./db";
import { seedIfEmpty } from "./seed";

export function promoteDueBookings(
  db: Database.Database,
  now = new Date()
): void {
  const nowIso = now.toISOString();
  db.prepare(
    `UPDATE bookings
     SET status = 'Pending', updated_at = ?
     WHERE status = 'Scheduled'
       AND slot_start_utc <= ?`
  ).run(nowIso, nowIso);
}

export function getReadyDb(): Database.Database {
  const db = getDb();
  seedIfEmpty(db);
  promoteDueBookings(db);
  return db;
}
