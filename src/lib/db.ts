import Database from "better-sqlite3";
import fs from "fs";
import path from "path";

let singletonDb: Database.Database | null = null;
const SCHEMA_VERSION = "mvp-v4-docs";
const COMPATIBLE_VERSIONS = new Set(["mvp-v3-scheduled", "mvp-v4-docs"]);

export function createSchema(db: Database.Database): void {
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");

  const hasMetaTable = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='schema_meta'"
    )
    .get();
  const metaRow = hasMetaTable
    ? (db
        .prepare("SELECT value FROM schema_meta WHERE key='version'")
        .get() as { value?: string } | undefined)
    : undefined;

  if (!metaRow || !metaRow.value || !COMPATIBLE_VERSIONS.has(metaRow.value)) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      DROP TABLE IF EXISTS status_history;
      DROP TABLE IF EXISTS assignment_history;
      DROP TABLE IF EXISTS callback_requests;
      DROP TABLE IF EXISTS bookings;
      DROP TABLE IF EXISTS slot_holds;
      DROP TABLE IF EXISTS scheduling_config;
      DROP TABLE IF EXISTS rr_state;
      DROP TABLE IF EXISTS pocs;
      DROP TABLE IF EXISTS schema_meta;
      PRAGMA foreign_keys = ON;
    `);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pocs (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      mobile TEXT NOT NULL,
      email TEXT,
      username TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rr_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      last_poc_id TEXT
    );

    CREATE TABLE IF NOT EXISTS scheduling_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      config_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      booking_code TEXT NOT NULL UNIQUE,
      customer_name TEXT NOT NULL,
      customer_mobile TEXT NOT NULL,
      customer_email TEXT,
      loan_requirement TEXT,
      slot_date TEXT NOT NULL,
      slot_time TEXT NOT NULL,
      slot_start_utc TEXT NOT NULL,
      slot_end_utc TEXT NOT NULL,
      poc_id TEXT REFERENCES pocs(id),
      status TEXT NOT NULL DEFAULT 'Scheduled',
      followup_date TEXT,
      followup_time TEXT,
      is_duplicate INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_poc_slot ON bookings(poc_id, slot_start_utc);
    CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
    CREATE INDEX IF NOT EXISTS idx_bookings_mobile ON bookings(customer_mobile);

    CREATE TABLE IF NOT EXISTS slot_holds (
      id TEXT PRIMARY KEY,
      slot_start_utc TEXT NOT NULL,
      session_key TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS status_history (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      from_status TEXT,
      to_status TEXT NOT NULL,
      note TEXT,
      changed_by TEXT NOT NULL,
      changed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assignment_history (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      from_poc_id TEXT,
      from_poc_name TEXT,
      to_poc_id TEXT,
      to_poc_name TEXT,
      reason TEXT NOT NULL,
      assigned_by TEXT NOT NULL,
      assigned_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS poc_leaves (
      id TEXT PRIMARY KEY,
      poc_id TEXT NOT NULL REFERENCES pocs(id) ON DELETE CASCADE,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'full',
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      booking_code TEXT NOT NULL,
      recipient_mobile TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS doc_collection_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      config_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS doc_collection_requests (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL UNIQUE,
      booking_id TEXT REFERENCES bookings(id) ON DELETE SET NULL,
      customer_name TEXT NOT NULL,
      customer_mobile TEXT NOT NULL,
      customer_email TEXT,
      loan_requirement TEXT,
      required_loan_amount TEXT,
      monthly_income TEXT,
      employment_type TEXT,
      required_docs_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_doc_requests_token ON doc_collection_requests(token);
    CREATE INDEX IF NOT EXISTS idx_doc_requests_mobile ON doc_collection_requests(customer_mobile);

    CREATE TABLE IF NOT EXISTS customer_documents (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL REFERENCES doc_collection_requests(id) ON DELETE CASCADE,
      doc_type TEXT NOT NULL,
      doc_label TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      stored_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'Uploaded',
      rejection_reason TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      is_current INTEGER NOT NULL DEFAULT 1,
      uploaded_at TEXT NOT NULL,
      reviewed_at TEXT,
      reviewed_by TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_customer_docs_req ON customer_documents(request_id, doc_type, is_current);

    CREATE TABLE IF NOT EXISTS doc_otp_challenges (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL REFERENCES doc_collection_requests(id) ON DELETE CASCADE,
      mobile TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      verified_at TEXT,
      created_at TEXT NOT NULL
    );
  `);

  db.prepare(
    "INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('version', ?)"
  ).run(SCHEMA_VERSION);
  db.prepare(
    "INSERT OR IGNORE INTO rr_state (id, last_poc_id) VALUES (1, NULL)"
  ).run();
}

export function getDb(customPath?: string): Database.Database {
  if (customPath === ":memory:") {
    const memDb = new Database(":memory:");
    createSchema(memDb);
    return memDb;
  }

  if (singletonDb) return singletonDb;

  const dataDir = path.join(process.cwd(), "data");
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const dbPath = customPath || path.join(dataDir, "loangrid.db");
  const db = new Database(dbPath);
  createSchema(db);
  singletonDb = db;
  return db;
}
