export type PocStatus = "Active" | "Inactive";

export type CallStatus =
  | "Scheduled"
  | "Pending"
  | "Contacted"
  | "Follow-up Required"
  | "Not Reachable"
  | "Cancelled"
  | "Completed";

export const CALL_STATUSES: CallStatus[] = [
  "Scheduled",
  "Pending",
  "Contacted",
  "Follow-up Required",
  "Not Reachable",
  "Cancelled",
  "Completed",
];

export interface Poc {
  id: string;
  name: string;
  mobile: string;
  email: string | null;
  username: string;
  password: string;
  status: PocStatus;
  created_at: string;
}

export interface SchedulingConfig {
  businessDays: number[]; // 0=Sun..6=Sat
  startTime: string; // "09:00" IST
  endTime: string; // "19:00" IST
  slotDurationMin: 15 | 30 | 60;
  bookingWindowDays: number;
  holidays: { date: string; name: string }[];
}

export interface BookingRecord {
  id: string;
  booking_code: string;
  customer_name: string;
  customer_mobile: string;
  customer_email: string | null;
  loan_requirement: string | null;
  slot_date: string; // YYYY-MM-DD IST
  slot_time: string; // HH:MM IST
  slot_start_utc: string;
  slot_end_utc: string;
  poc_id: string | null;
  status: CallStatus;
  followup_date: string | null;
  followup_time: string | null;
  is_duplicate: number;
  created_at: string;
  updated_at: string;
}

export interface AvailableSlot {
  slotDate: string; // YYYY-MM-DD IST
  slotTime: string; // HH:MM IST
  slotStartUtc: string;
  slotEndUtc: string;
  displayTime: string; // e.g. "11:30 AM"
  freeCapacity: number;
}

export interface StatusHistoryEntry {
  id: string;
  booking_id: string;
  from_status: string | null;
  to_status: CallStatus;
  note: string | null;
  changed_by: string;
  changed_at: string;
}

export interface AssignmentHistoryEntry {
  id: string;
  booking_id: string;
  from_poc_id: string | null;
  from_poc_name: string | null;
  to_poc_id: string | null;
  to_poc_name: string | null;
  reason: string;
  assigned_by: string;
  assigned_at: string;
}

export type LeaveKind = "full" | "half_am" | "half_pm";

export interface PocLeave {
  id: string;
  poc_id: string;
  start_date: string; // YYYY-MM-DD IST
  end_date: string; // YYYY-MM-DD IST
  kind: LeaveKind;
  reason: string;
  created_at: string;
}

export interface CustomerNotification {
  id: string;
  booking_id: string;
  booking_code: string;
  recipient_mobile: string;
  message: string;
  created_at: string;
}

export type DocCollectionStatus = "Active" | "Closed" | "Expired";

export type DocumentItemStatus =
  | "Pending"
  | "Uploaded"
  | "Under Review"
  | "Rejected";

export interface DocCollectionRequest {
  id: string;
  token: string;
  booking_id: string | null;
  customer_name: string;
  customer_mobile: string;
  customer_email: string | null;
  loan_requirement: string | null;
  required_loan_amount: string | null;
  monthly_income: string | null;
  employment_type: string | null;
  required_docs_json: string;
  status: DocCollectionStatus;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface CustomerDocumentRecord {
  id: string;
  request_id: string;
  doc_type: string;
  doc_label: string;
  original_filename: string;
  stored_path: string;
  mime_type: string;
  file_size: number;
  status: Exclude<DocumentItemStatus, "Pending">;
  rejection_reason: string | null;
  version: number;
  is_current: number;
  uploaded_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
}

export interface DocOtpChallenge {
  id: string;
  request_id: string;
  mobile: string;
  otp_hash: string;
  expires_at: string;
  attempts: number;
  verified_at: string | null;
  created_at: string;
}
