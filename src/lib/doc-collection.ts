import type Database from "better-sqlite3";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import {
  DEFAULT_DOCUMENT_TYPES,
  DEFAULT_QUICK_ADD_DOCS,
  type DocRequirementConfig,
  getDocTypeDefinition,
  sanitizeRequiredDocs,
  validateUploadedFile,
} from "./doc-config";
import { validateMobile } from "./engine";
import type {
  BookingRecord,
  CustomerDocumentRecord,
  DocCollectionRequest,
  DocCollectionStatus,
  DocOtpChallenge,
  DocumentItemStatus,
} from "./types";

export const DOC_SESSION_COOKIE = "lg_doc_session";

export interface DocSlotSummary {
  docType: string;
  label: string;
  mandatory: boolean;
  allowMultiple: boolean;
  status: DocumentItemStatus;
  files: Omit<CustomerDocumentRecord, "stored_path">[];
  latestFile: Omit<CustomerDocumentRecord, "stored_path"> | null;
}

export interface DocProgressSummary {
  mandatoryTotal: number;
  mandatoryUploaded: number;
  pendingCount: number;
  totalSlots: number;
  uploadedSlots: number;
  rejectedCount: number;
  underReviewCount: number;
  otherDocumentsCount: number;
  progressPercent: number;
  allMandatoryUploaded: boolean;
  lastUploadedAt: string | null;
  overallStatus: "Completed" | "Partial" | "Pending";
}

export interface DocMatrixRow {
  request: DocCollectionRequest;
  effectiveStatus: DocCollectionStatus;
  requiredDocs: DocRequirementConfig[];
  slots: Record<string, DocSlotSummary>;
  progress: DocProgressSummary;
  linkedBookingCode: string | null;
}

export interface ExistingCustomerOption {
  mobile: string;
  name: string;
  email: string | null;
  loanRequirement: string | null;
  suggestedLoanAmount: string | null;
  bookingId: string;
  bookingCode: string;
  activeRequestId: string | null;
  activeRequestToken: string | null;
}

export function normalizeMobileLast10(raw: string): string | null {
  const valid = validateMobile(raw);
  if (!valid) return null;
  return valid.slice(-10);
}

export function maskMobile(mobile: string): string {
  const digits = mobile.replace(/\D/g, "");
  if (digits.length < 4) return "****";
  return `${"*".repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export function getDefaultUploadRootDir(): string {
  return path.join(process.cwd(), "data", "uploads");
}

function getSessionSecret(db: Database.Database): string {
  if (process.env.DOC_SESSION_SECRET) {
    return process.env.DOC_SESSION_SECRET;
  }
  const row = db
    .prepare("SELECT value FROM schema_meta WHERE key = 'doc_session_secret'")
    .get() as { value: string } | undefined;
  if (row?.value) return row.value;

  const secret = crypto.randomBytes(32).toString("hex");
  db.prepare(
    "INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('doc_session_secret', ?)"
  ).run(secret);
  return secret;
}

export function signDocSession(
  db: Database.Database,
  payload: { requestId: string; mobile: string; exp: number }
): string {
  const secret = getSessionSecret(db);
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sig = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyDocSession(
  db: Database.Database,
  cookieValue: string | undefined | null,
  expectedRequestId: string,
  now = new Date()
): { valid: true; requestId: string; mobile: string } | { valid: false } {
  if (!cookieValue || !cookieValue.includes(".")) return { valid: false };
  const [encoded, providedSig] = cookieValue.split(".");
  if (!encoded || !providedSig) return { valid: false };

  const secret = getSessionSecret(db);
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return { valid: false };
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as { requestId?: string; mobile?: string; exp?: number };
    if (
      !parsed.requestId ||
      !parsed.mobile ||
      !parsed.exp ||
      parsed.requestId !== expectedRequestId ||
      now.getTime() > parsed.exp
    ) {
      return { valid: false };
    }
    return {
      valid: true,
      requestId: parsed.requestId,
      mobile: parsed.mobile,
    };
  } catch {
    return { valid: false };
  }
}

function readDocSettingsRaw(db: Database.Database): {
  defaultDocs: DocRequirementConfig[];
  quickAddDocs: DocRequirementConfig[];
} {
  const row = db
    .prepare("SELECT config_json FROM doc_collection_settings WHERE id = 1")
    .get() as { config_json: string } | undefined;
  if (!row) {
    return {
      defaultDocs: DEFAULT_DOCUMENT_TYPES,
      quickAddDocs: DEFAULT_QUICK_ADD_DOCS,
    };
  }
  try {
    const parsed = JSON.parse(row.config_json) as
      | DocRequirementConfig[]
      | {
          defaultDocs?: DocRequirementConfig[];
          quickAddDocs?: DocRequirementConfig[];
        };
    if (Array.isArray(parsed)) {
      return {
        defaultDocs: parsed.length > 0 ? parsed : DEFAULT_DOCUMENT_TYPES,
        quickAddDocs: DEFAULT_QUICK_ADD_DOCS,
      };
    }
    return {
      defaultDocs:
        Array.isArray(parsed.defaultDocs) && parsed.defaultDocs.length > 0
          ? parsed.defaultDocs
          : DEFAULT_DOCUMENT_TYPES,
      quickAddDocs: Array.isArray(parsed.quickAddDocs)
        ? parsed.quickAddDocs
        : DEFAULT_QUICK_ADD_DOCS,
    };
  } catch {
    return {
      defaultDocs: DEFAULT_DOCUMENT_TYPES,
      quickAddDocs: DEFAULT_QUICK_ADD_DOCS,
    };
  }
}

export function getDocRequirementsConfig(
  db: Database.Database
): DocRequirementConfig[] {
  return readDocSettingsRaw(db).defaultDocs;
}

export function getQuickAddDocsConfig(
  db: Database.Database
): DocRequirementConfig[] {
  return readDocSettingsRaw(db).quickAddDocs;
}

export function saveDocRequirementsConfig(
  db: Database.Database,
  items: DocRequirementConfig[],
  now = new Date()
): DocRequirementConfig[] {
  const current = readDocSettingsRaw(db);
  const sanitized = sanitizeRequiredDocs(items);
  const finalDocs = sanitized.length > 0 ? sanitized : DEFAULT_DOCUMENT_TYPES;
  db.prepare(
    `INSERT OR REPLACE INTO doc_collection_settings (id, config_json, updated_at)
     VALUES (1, ?, ?)`
  ).run(
    JSON.stringify({
      defaultDocs: finalDocs,
      quickAddDocs: current.quickAddDocs,
    }),
    now.toISOString()
  );
  return finalDocs;
}

export function saveQuickAddDocsConfig(
  db: Database.Database,
  items: Partial<DocRequirementConfig>[],
  now = new Date()
): DocRequirementConfig[] {
  const current = readDocSettingsRaw(db);
  const sanitized = sanitizeRequiredDocs(items);
  db.prepare(
    `INSERT OR REPLACE INTO doc_collection_settings (id, config_json, updated_at)
     VALUES (1, ?, ?)`
  ).run(
    JSON.stringify({
      defaultDocs: current.defaultDocs,
      quickAddDocs: sanitized,
    }),
    now.toISOString()
  );
  return sanitized;
}

export function parseRequestDocs(
  req: Pick<DocCollectionRequest, "required_docs_json">
): DocRequirementConfig[] {
  try {
    const parsed = JSON.parse(req.required_docs_json) as DocRequirementConfig[];
    return Array.isArray(parsed) && parsed.length > 0
      ? parsed
      : DEFAULT_DOCUMENT_TYPES;
  } catch {
    return DEFAULT_DOCUMENT_TYPES;
  }
}

export function getEffectiveRequestStatus(
  req: Pick<DocCollectionRequest, "status" | "expires_at">,
  now = new Date()
): DocCollectionStatus {
  if (req.status === "Closed") return "Closed";
  if (req.status === "Expired") return "Expired";
  const expMs = new Date(req.expires_at).getTime();
  if (Number.isNaN(expMs) || expMs <= now.getTime()) return "Expired";
  return "Active";
}

function stripStoredPath(
  doc: CustomerDocumentRecord
): Omit<CustomerDocumentRecord, "stored_path"> {
  const { stored_path: _omitted, ...safe } = doc;
  void _omitted;
  return safe;
}

export function buildSlotsAndProgress(
  requiredDocs: DocRequirementConfig[],
  currentDocs: CustomerDocumentRecord[]
): { slots: Record<string, DocSlotSummary>; progress: DocProgressSummary } {
  const slots: Record<string, DocSlotSummary> = {};
  let mandatoryTotal = 0;
  let mandatoryUploaded = 0;
  let uploadedSlots = 0;
  let rejectedCount = 0;
  let underReviewCount = 0;
  let otherDocumentsCount = 0;
  let lastUploadedAt: string | null = null;

  for (const def of requiredDocs) {
    const filesForType = currentDocs
      .filter((d) => d.doc_type === def.key)
      .sort(
        (a, b) =>
          new Date(b.uploaded_at).getTime() - new Date(a.uploaded_at).getTime()
      );
    const safeFiles = filesForType.map(stripStoredPath);
    const latest = safeFiles[0] || null;

    let slotStatus: DocumentItemStatus = "Pending";
    if (latest) {
      slotStatus = latest.status;
      if (filesForType.some((f) => f.status === "Rejected")) {
        rejectedCount += filesForType.filter(
          (f) => f.status === "Rejected"
        ).length;
      }
      if (filesForType.some((f) => f.status === "Under Review")) {
        underReviewCount += 1;
      }
    }

    if (def.key === "other_documents") {
      otherDocumentsCount = filesForType.length;
    }

    const hasAcceptedUpload = filesForType.some((f) => f.status !== "Rejected");
    if (hasAcceptedUpload) {
      uploadedSlots += 1;
    }

    if (def.mandatory) {
      mandatoryTotal += 1;
      if (hasAcceptedUpload) {
        mandatoryUploaded += 1;
      }
    }

    for (const f of filesForType) {
      if (
        !lastUploadedAt ||
        new Date(f.uploaded_at).getTime() > new Date(lastUploadedAt).getTime()
      ) {
        lastUploadedAt = f.uploaded_at;
      }
    }

    slots[def.key] = {
      docType: def.key,
      label: def.label,
      mandatory: def.mandatory,
      allowMultiple: def.allowMultiple,
      status: slotStatus,
      files: safeFiles,
      latestFile: latest,
    };
  }

  const pendingCount = Math.max(0, mandatoryTotal - mandatoryUploaded);
  const progressPercent =
    mandatoryTotal > 0
      ? Math.round((mandatoryUploaded / mandatoryTotal) * 100)
      : uploadedSlots > 0
        ? 100
        : 0;
  const allMandatoryUploaded =
    mandatoryTotal > 0 ? mandatoryUploaded === mandatoryTotal : uploadedSlots > 0;

  let overallStatus: "Completed" | "Partial" | "Pending" = "Pending";
  if (allMandatoryUploaded) {
    overallStatus = "Completed";
  } else if (uploadedSlots > 0 || otherDocumentsCount > 0) {
    overallStatus = "Partial";
  }

  return {
    slots,
    progress: {
      mandatoryTotal,
      mandatoryUploaded,
      pendingCount,
      totalSlots: requiredDocs.length,
      uploadedSlots,
      rejectedCount,
      underReviewCount,
      otherDocumentsCount,
      progressPercent,
      allMandatoryUploaded,
      lastUploadedAt,
      overallStatus,
    },
  };
}

function extractLoanAmountHint(reqText: string | null): string | null {
  if (!reqText) return null;
  const match = reqText.match(/₹\s*[\d.,]+\s*(?:L|Lakhs?|Cr|Crores?|K)?/i);
  return match ? match[0].trim() : null;
}

export function listExistingCustomersForCollection(
  db: Database.Database,
  now = new Date()
): ExistingCustomerOption[] {
  const bookings = db
    .prepare("SELECT * FROM bookings ORDER BY created_at DESC")
    .all() as BookingRecord[];
  const requests = db
    .prepare(
      "SELECT id, token, customer_mobile, status, expires_at FROM doc_collection_requests ORDER BY created_at DESC"
    )
    .all() as Pick<
    DocCollectionRequest,
    "id" | "token" | "customer_mobile" | "status" | "expires_at"
  >[];

  const activeByMobile = new Map<
    string,
    { id: string; token: string }
  >();
  for (const r of requests) {
    if (getEffectiveRequestStatus(r, now) === "Active") {
      const m10 = normalizeMobileLast10(r.customer_mobile) || r.customer_mobile;
      if (!activeByMobile.has(m10)) {
        activeByMobile.set(m10, { id: r.id, token: r.token });
      }
    }
  }

  const seenMobiles = new Set<string>();
  const customers: ExistingCustomerOption[] = [];

  for (const b of bookings) {
    const m10 = normalizeMobileLast10(b.customer_mobile) || b.customer_mobile;
    if (seenMobiles.has(m10)) continue;
    seenMobiles.add(m10);
    const active = activeByMobile.get(m10);
    customers.push({
      mobile: b.customer_mobile,
      name: b.customer_name,
      email: b.customer_email,
      loanRequirement: b.loan_requirement,
      suggestedLoanAmount: extractLoanAmountHint(b.loan_requirement),
      bookingId: b.id,
      bookingCode: b.booking_code,
      activeRequestId: active?.id || null,
      activeRequestToken: active?.token || null,
    });
  }

  return customers;
}

export function findActiveRequestByMobile(
  db: Database.Database,
  mobile: string,
  now = new Date()
): DocCollectionRequest | null {
  const target10 = normalizeMobileLast10(mobile);
  if (!target10) return null;
  const rows = db
    .prepare(
      "SELECT * FROM doc_collection_requests WHERE status = 'Active' ORDER BY created_at DESC"
    )
    .all() as DocCollectionRequest[];

  for (const row of rows) {
    if (
      normalizeMobileLast10(row.customer_mobile) === target10 &&
      getEffectiveRequestStatus(row, now) === "Active"
    ) {
      return row;
    }
  }
  return null;
}

export function createDocCollectionRequest(
  db: Database.Database,
  input: {
    customerName: string;
    customerMobile: string;
    customerEmail?: string | null;
    loanRequirement?: string | null;
    requiredLoanAmount?: string | null;
    monthlyIncome?: string | null;
    employmentType?: string | null;
    bookingId?: string | null;
    expiresInDays?: number;
    requiredDocs?: DocRequirementConfig[];
  },
  now = new Date()
):
  | { ok: true; request: DocCollectionRequest }
  | {
      ok: false;
      code: string;
      message: string;
      existingRequest?: DocCollectionRequest;
    } {
  const name = input.customerName?.trim();
  const validMobile = validateMobile(input.customerMobile || "");
  if (!name) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message: "Customer name is required.",
    };
  }
  if (!validMobile) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message: "Enter a valid 10 to 15 digit mobile number.",
    };
  }

  const existing = findActiveRequestByMobile(db, validMobile, now);
  if (existing) {
    return {
      ok: false,
      code: "DUPLICATE_ACTIVE_REQUEST",
      message: `An active document collection link already exists for ${existing.customer_name} (${existing.customer_mobile}).`,
      existingRequest: existing,
    };
  }

  let bookingId = input.bookingId?.trim() || null;
  if (!bookingId) {
    const m10 = validMobile.slice(-10);
    const matchingBooking = db
      .prepare(
        "SELECT id FROM bookings WHERE substr(customer_mobile, -10) = ? ORDER BY created_at DESC LIMIT 1"
      )
      .get(m10) as { id: string } | undefined;
    bookingId = matchingBooking?.id || null;
  }

  const days = Math.min(Math.max(Number(input.expiresInDays) || 14, 1), 90);
  const expiresAt = new Date(now.getTime() + days * 24 * 60 * 60_000);
  const nowIso = now.toISOString();
  const id = `dcr-${crypto.randomUUID().slice(0, 8)}`;
  const token = crypto.randomBytes(24).toString("base64url");
  let reqDocs: DocRequirementConfig[];
  if (input.requiredDocs !== undefined) {
    const sanitized = sanitizeRequiredDocs(input.requiredDocs);
    if (sanitized.length === 0) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "Select at least one required or optional document for this customer.",
      };
    }
    reqDocs = sanitized;
  } else {
    reqDocs = getDocRequirementsConfig(db);
  }

  db.prepare(
    `INSERT INTO doc_collection_requests (
      id, token, booking_id, customer_name, customer_mobile, customer_email,
      loan_requirement, required_loan_amount, monthly_income, employment_type,
      required_docs_json, status, expires_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?, ?)`
  ).run(
    id,
    token,
    bookingId,
    name,
    validMobile,
    input.customerEmail?.trim() || null,
    input.loanRequirement?.trim() || null,
    input.requiredLoanAmount?.trim() || null,
    input.monthlyIncome?.trim() || null,
    input.employmentType?.trim() || null,
    JSON.stringify(reqDocs),
    expiresAt.toISOString(),
    nowIso,
    nowIso
  );

  const created = db
    .prepare("SELECT * FROM doc_collection_requests WHERE id = ?")
    .get(id) as DocCollectionRequest;
  return { ok: true, request: created };
}

export function updateDocCollectionRequest(
  db: Database.Database,
  id: string,
  patch: {
    customerName?: string;
    customerMobile?: string;
    customerEmail?: string | null;
    loanRequirement?: string | null;
    requiredLoanAmount?: string | null;
    monthlyIncome?: string | null;
    employmentType?: string | null;
    status?: DocCollectionStatus;
    extendDays?: number;
    requiredDocs?: DocRequirementConfig[];
  },
  now = new Date()
): { ok: true; request: DocCollectionRequest } | { ok: false; message: string } {
  const existing = db
    .prepare("SELECT * FROM doc_collection_requests WHERE id = ?")
    .get(id) as DocCollectionRequest | undefined;
  if (!existing) {
    return { ok: false, message: "Document collection request not found." };
  }

  let nextMobile = existing.customer_mobile;
  if (patch.customerMobile !== undefined) {
    const valid = validateMobile(patch.customerMobile);
    if (!valid) {
      return { ok: false, message: "Enter a valid mobile number." };
    }
    nextMobile = valid;
  }

  let nextExpiresAt = existing.expires_at;
  let nextStatus = patch.status ?? existing.status;
  if (patch.extendDays && patch.extendDays > 0) {
    const baseMs = Math.max(now.getTime(), new Date(existing.expires_at).getTime());
    nextExpiresAt = new Date(
      baseMs + patch.extendDays * 24 * 60 * 60_000
    ).toISOString();
    if (nextStatus === "Expired" || nextStatus === "Closed") {
      nextStatus = "Active";
    }
  }

  let nextDocsJson = existing.required_docs_json;
  if (patch.requiredDocs !== undefined) {
    const sanitized = sanitizeRequiredDocs(patch.requiredDocs);
    if (sanitized.length === 0) {
      return {
        ok: false,
        message: "Customer must have at least one document in their checklist.",
      };
    }
    nextDocsJson = JSON.stringify(sanitized);
  }

  db.prepare(
    `UPDATE doc_collection_requests
     SET customer_name = ?,
         customer_mobile = ?,
         customer_email = ?,
         loan_requirement = ?,
         required_loan_amount = ?,
         monthly_income = ?,
         employment_type = ?,
         required_docs_json = ?,
         status = ?,
         expires_at = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(
    patch.customerName !== undefined
      ? patch.customerName.trim() || existing.customer_name
      : existing.customer_name,
    nextMobile,
    patch.customerEmail !== undefined
      ? patch.customerEmail?.trim() || null
      : existing.customer_email,
    patch.loanRequirement !== undefined
      ? patch.loanRequirement?.trim() || null
      : existing.loan_requirement,
    patch.requiredLoanAmount !== undefined
      ? patch.requiredLoanAmount?.trim() || null
      : existing.required_loan_amount,
    patch.monthlyIncome !== undefined
      ? patch.monthlyIncome?.trim() || null
      : existing.monthly_income,
    patch.employmentType !== undefined
      ? patch.employmentType?.trim() || null
      : existing.employment_type,
    nextDocsJson,
    nextStatus,
    nextExpiresAt,
    now.toISOString(),
    id
  );

  const updated = db
    .prepare("SELECT * FROM doc_collection_requests WHERE id = ?")
    .get(id) as DocCollectionRequest;
  return { ok: true, request: updated };
}

export function listDocCollectionMatrix(
  db: Database.Database,
  filters?: {
    search?: string;
    submissionStatus?: string; // "All" | "Completed" | "Partial" | "Pending" | "Expired" | "Closed"
  },
  now = new Date()
): {
  rows: DocMatrixRow[];
  stats: {
    total: number;
    completed: number;
    partial: number;
    pending: number;
    activeLinks: number;
  };
} {
  const requests = db
    .prepare(
      "SELECT * FROM doc_collection_requests ORDER BY updated_at DESC, created_at DESC"
    )
    .all() as DocCollectionRequest[];

  const currentDocs = db
    .prepare(
      "SELECT * FROM customer_documents WHERE is_current = 1 ORDER BY uploaded_at DESC"
    )
    .all() as CustomerDocumentRecord[];

  const bookings = db
    .prepare("SELECT id, booking_code FROM bookings")
    .all() as { id: string; booking_code: string }[];
  const bookingCodeMap = new Map(bookings.map((b) => [b.id, b.booking_code]));

  const docsByReq = new Map<string, CustomerDocumentRecord[]>();
  for (const doc of currentDocs) {
    const arr = docsByReq.get(doc.request_id) || [];
    arr.push(doc);
    docsByReq.set(doc.request_id, arr);
  }

  const allRows: DocMatrixRow[] = requests.map((req) => {
    const requiredDocs = parseRequestDocs(req);
    const reqDocs = docsByReq.get(req.id) || [];
    const { slots, progress } = buildSlotsAndProgress(requiredDocs, reqDocs);
    return {
      request: req,
      effectiveStatus: getEffectiveRequestStatus(req, now),
      requiredDocs,
      slots,
      progress,
      linkedBookingCode: req.booking_id
        ? bookingCodeMap.get(req.booking_id) || null
        : null,
    };
  });

  const stats = {
    total: allRows.length,
    completed: allRows.filter((r) => r.progress.overallStatus === "Completed")
      .length,
    partial: allRows.filter((r) => r.progress.overallStatus === "Partial")
      .length,
    pending: allRows.filter((r) => r.progress.overallStatus === "Pending")
      .length,
    activeLinks: allRows.filter((r) => r.effectiveStatus === "Active").length,
  };

  let filtered = allRows;
  const search = filters?.search?.trim().toLowerCase();
  if (search) {
    filtered = filtered.filter(
      (r) =>
        r.request.customer_name.toLowerCase().includes(search) ||
        r.request.customer_mobile.includes(search) ||
        (r.request.customer_email || "").toLowerCase().includes(search) ||
        (r.request.required_loan_amount || "").toLowerCase().includes(search) ||
        (r.linkedBookingCode || "").toLowerCase().includes(search)
    );
  }

  const subFilter = filters?.submissionStatus;
  if (subFilter && subFilter !== "All") {
    if (subFilter === "Expired" || subFilter === "Closed") {
      filtered = filtered.filter((r) => r.effectiveStatus === subFilter);
    } else {
      filtered = filtered.filter((r) => r.progress.overallStatus === subFilter);
    }
  }

  return { rows: filtered, stats };
}

export function getDocCollectionDetails(
  db: Database.Database,
  idOrToken: string,
  now = new Date()
) {
  const req = db
    .prepare("SELECT * FROM doc_collection_requests WHERE id = ? OR token = ?")
    .get(idOrToken, idOrToken) as DocCollectionRequest | undefined;
  if (!req) return null;

  const requiredDocs = parseRequestDocs(req);
  const allDocs = db
    .prepare(
      "SELECT * FROM customer_documents WHERE request_id = ? ORDER BY uploaded_at DESC"
    )
    .all(req.id) as CustomerDocumentRecord[];

  const currentDocs = allDocs.filter((d) => d.is_current === 1);
  const { slots, progress } = buildSlotsAndProgress(requiredDocs, currentDocs);

  const linkedBooking = req.booking_id
    ? ((db
        .prepare(
          `SELECT b.*, p.name as poc_name
           FROM bookings b
           LEFT JOIN pocs p ON p.id = b.poc_id
           WHERE b.id = ?`
        )
        .get(req.booking_id) as
        | (BookingRecord & { poc_name: string | null })
        | undefined) || null)
    : null;

  const otpLogs = db
    .prepare(
      `SELECT id, mobile, expires_at, attempts, verified_at, created_at
       FROM doc_otp_challenges
       WHERE request_id = ?
       ORDER BY created_at DESC
       LIMIT 10`
    )
    .all(req.id) as Omit<DocOtpChallenge, "otp_hash" | "request_id">[];

  return {
    request: req,
    effectiveStatus: getEffectiveRequestStatus(req, now),
    requiredDocs,
    slots,
    progress,
    historyDocs: allDocs.map(stripStoredPath),
    linkedBooking,
    otpLogs,
  };
}

function hashOtp(requestId: string, otp: string): string {
  return crypto
    .createHash("sha256")
    .update(`${requestId}:${otp}`)
    .digest("hex");
}

export function requestMobileOtp(
  db: Database.Database,
  token: string,
  mobileInput: string,
  now = new Date()
):
  | {
      ok: true;
      challengeId: string;
      expiresAt: string;
      demoOtp: string;
      maskedMobile: string;
    }
  | { ok: false; code: string; message: string } {
  const req = db
    .prepare("SELECT * FROM doc_collection_requests WHERE token = ?")
    .get(token) as DocCollectionRequest | undefined;
  if (!req) {
    return {
      ok: false,
      code: "NOT_FOUND",
      message: "Document upload link is invalid.",
    };
  }

  const effectiveStatus = getEffectiveRequestStatus(req, now);
  if (effectiveStatus !== "Active") {
    return {
      ok: false,
      code: "LINK_INACTIVE",
      message:
        effectiveStatus === "Closed"
          ? "This document collection request has been closed."
          : "This document upload link has expired.",
    };
  }

  const input10 = normalizeMobileLast10(mobileInput);
  const expected10 = normalizeMobileLast10(req.customer_mobile);
  if (!input10 || !expected10 || input10 !== expected10) {
    return {
      ok: false,
      code: "MOBILE_MISMATCH",
      message:
        "The mobile number entered does not match the registered customer for this upload link.",
    };
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const challengeId = `otp-${crypto.randomUUID().slice(0, 8)}`;
  const expiresAt = new Date(now.getTime() + 5 * 60_000).toISOString();

  db.prepare(
    `INSERT INTO doc_otp_challenges (
      id, request_id, mobile, otp_hash, expires_at, attempts, verified_at, created_at
    ) VALUES (?, ?, ?, ?, ?, 0, NULL, ?)`
  ).run(
    challengeId,
    req.id,
    expected10,
    hashOtp(req.id, otp),
    expiresAt,
    now.toISOString()
  );

  return {
    ok: true,
    challengeId,
    expiresAt,
    demoOtp: otp,
    maskedMobile: maskMobile(expected10),
  };
}

export function verifyMobileOtp(
  db: Database.Database,
  token: string,
  mobileInput: string,
  otpCode: string,
  now = new Date()
):
  | { ok: true; sessionCookie: string; requestId: string }
  | { ok: false; code: string; message: string } {
  const req = db
    .prepare("SELECT * FROM doc_collection_requests WHERE token = ?")
    .get(token) as DocCollectionRequest | undefined;
  if (!req) {
    return {
      ok: false,
      code: "NOT_FOUND",
      message: "Document upload link is invalid.",
    };
  }

  const effectiveStatus = getEffectiveRequestStatus(req, now);
  if (effectiveStatus !== "Active") {
    return {
      ok: false,
      code: "LINK_INACTIVE",
      message: "This document upload link is no longer active.",
    };
  }

  const input10 = normalizeMobileLast10(mobileInput);
  const expected10 = normalizeMobileLast10(req.customer_mobile);
  if (!input10 || !expected10 || input10 !== expected10) {
    return {
      ok: false,
      code: "MOBILE_MISMATCH",
      message: "Mobile number does not match our records.",
    };
  }

  const challenge = db
    .prepare(
      `SELECT * FROM doc_otp_challenges
       WHERE request_id = ? AND mobile = ? AND verified_at IS NULL
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(req.id, expected10) as DocOtpChallenge | undefined;

  if (!challenge) {
    return {
      ok: false,
      code: "NO_CHALLENGE",
      message: "Please request a new OTP first.",
    };
  }

  if (new Date(challenge.expires_at).getTime() <= now.getTime()) {
    return {
      ok: false,
      code: "OTP_EXPIRED",
      message: "OTP has expired. Please request a new OTP.",
    };
  }

  if (challenge.attempts >= 5) {
    return {
      ok: false,
      code: "TOO_MANY_ATTEMPTS",
      message: "Too many failed OTP attempts. Please request a new OTP.",
    };
  }

  const cleanOtp = otpCode.trim();
  const submittedHash = hashOtp(req.id, cleanOtp);
  if (submittedHash !== challenge.otp_hash) {
    db.prepare(
      "UPDATE doc_otp_challenges SET attempts = attempts + 1 WHERE id = ?"
    ).run(challenge.id);
    return {
      ok: false,
      code: "INVALID_OTP",
      message: "Incorrect OTP. Please try again.",
    };
  }

  db.prepare(
    "UPDATE doc_otp_challenges SET verified_at = ? WHERE id = ?"
  ).run(now.toISOString(), challenge.id);

  // Session lasts up to 24 hours or until link expiry
  const linkExpMs = new Date(req.expires_at).getTime();
  const sessionExpMs = Math.min(linkExpMs, now.getTime() + 24 * 60 * 60_000);
  const sessionCookie = signDocSession(db, {
    requestId: req.id,
    mobile: expected10,
    exp: sessionExpMs,
  });

  return { ok: true, sessionCookie, requestId: req.id };
}

export function saveCustomerDocument(
  db: Database.Database,
  params: {
    requestId: string;
    docType: string;
    originalFilename: string;
    declaredMimeType: string;
    buffer: Buffer;
    uploadRootDir?: string;
    now?: Date;
  }
):
  | { ok: true; document: Omit<CustomerDocumentRecord, "stored_path"> }
  | { ok: false; code: string; message: string } {
  const now = params.now || new Date();
  const uploadRoot = params.uploadRootDir || getDefaultUploadRootDir();

  const req = db
    .prepare("SELECT * FROM doc_collection_requests WHERE id = ?")
    .get(params.requestId) as DocCollectionRequest | undefined;
  if (!req) {
    return { ok: false, code: "NOT_FOUND", message: "Collection request not found." };
  }

  const effectiveStatus = getEffectiveRequestStatus(req, now);
  if (effectiveStatus !== "Active") {
    return {
      ok: false,
      code: "LINK_INACTIVE",
      message: "Upload link is closed or expired.",
    };
  }

  const requiredDocs = parseRequestDocs(req);
  const docDef = getDocTypeDefinition(params.docType, requiredDocs);
  if (!docDef) {
    return {
      ok: false,
      code: "INVALID_DOC_TYPE",
      message: "Unsupported document type for this request.",
    };
  }

  const fileCheck = validateUploadedFile({
    buffer: params.buffer,
    originalName: params.originalFilename,
    declaredMimeType: params.declaredMimeType,
  });
  if (!fileCheck.ok) {
    return { ok: false, code: "INVALID_FILE", message: fileCheck.message };
  }

  const docId = `doc-${crypto.randomUUID().slice(0, 10)}`;
  const reqUploadDir = path.join(uploadRoot, req.id);
  fs.mkdirSync(reqUploadDir, { recursive: true });
  const storedFileName = `${docId}${fileCheck.extension}`;
  const storedRelativePath = path.join(req.id, storedFileName);
  const fullDestPath = path.join(uploadRoot, storedRelativePath);

  fs.writeFileSync(fullDestPath, params.buffer);

  const nowIso = now.toISOString();

  try {
    const tx = db.transaction(() => {
      const versionRow = db
        .prepare(
          `SELECT COALESCE(MAX(version), 0) as maxVer
           FROM customer_documents
           WHERE request_id = ? AND doc_type = ?`
        )
        .get(req.id, docDef.key) as { maxVer: number };
      const nextVersion = (versionRow?.maxVer || 0) + 1;

      if (!docDef.allowMultiple) {
        db.prepare(
          `UPDATE customer_documents
           SET is_current = 0
           WHERE request_id = ? AND doc_type = ? AND is_current = 1`
        ).run(req.id, docDef.key);
      }

      db.prepare(
        `INSERT INTO customer_documents (
          id, request_id, doc_type, doc_label, original_filename, stored_path,
          mime_type, file_size, status, rejection_reason, version, is_current,
          uploaded_at, reviewed_at, reviewed_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Uploaded', NULL, ?, 1, ?, NULL, NULL)`
      ).run(
        docId,
        req.id,
        docDef.key,
        docDef.label,
        fileCheck.safeFilename,
        storedRelativePath,
        fileCheck.mimeType,
        params.buffer.length,
        nextVersion,
        nowIso
      );

      db.prepare(
        "UPDATE doc_collection_requests SET updated_at = ? WHERE id = ?"
      ).run(nowIso, req.id);
    });

    tx();
  } catch (err) {
    if (fs.existsSync(fullDestPath)) {
      fs.unlinkSync(fullDestPath);
    }
    throw err;
  }

  const saved = db
    .prepare("SELECT * FROM customer_documents WHERE id = ?")
    .get(docId) as CustomerDocumentRecord;

  return { ok: true, document: stripStoredPath(saved) };
}

export function reviewCustomerDocument(
  db: Database.Database,
  fileId: string,
  input: {
    status: "Uploaded" | "Under Review" | "Rejected";
    rejectionReason?: string | null;
    reviewedBy?: string;
    now?: Date;
  }
):
  | { ok: true; document: Omit<CustomerDocumentRecord, "stored_path"> }
  | { ok: false; message: string } {
  const nowIso = (input.now || new Date()).toISOString();
  const existing = db
    .prepare("SELECT * FROM customer_documents WHERE id = ?")
    .get(fileId) as CustomerDocumentRecord | undefined;
  if (!existing) {
    return { ok: false, message: "Document record not found." };
  }

  if (
    input.status !== "Uploaded" &&
    input.status !== "Under Review" &&
    input.status !== "Rejected"
  ) {
    return { ok: false, message: "Invalid document review status." };
  }

  const reason = input.rejectionReason?.trim() || null;
  if (input.status === "Rejected" && !reason) {
    return {
      ok: false,
      message: "Please provide a rejection reason so the customer knows what to re-upload.",
    };
  }

  db.prepare(
    `UPDATE customer_documents
     SET status = ?,
         rejection_reason = ?,
         reviewed_at = ?,
         reviewed_by = ?
     WHERE id = ?`
  ).run(
    input.status,
    input.status === "Rejected" ? reason : null,
    nowIso,
    input.reviewedBy?.trim() || "Admin",
    fileId
  );

  db.prepare(
    "UPDATE doc_collection_requests SET updated_at = ? WHERE id = ?"
  ).run(nowIso, existing.request_id);

  const updated = db
    .prepare("SELECT * FROM customer_documents WHERE id = ?")
    .get(fileId) as CustomerDocumentRecord;
  return { ok: true, document: stripStoredPath(updated) };
}

export function removeCustomerDocument(
  db: Database.Database,
  requestId: string,
  fileId: string,
  now = new Date()
): { ok: true } | { ok: false; message: string } {
  const existing = db
    .prepare(
      "SELECT * FROM customer_documents WHERE id = ? AND request_id = ? AND is_current = 1"
    )
    .get(fileId, requestId) as CustomerDocumentRecord | undefined;
  if (!existing) {
    return { ok: false, message: "Document not found." };
  }
  if (existing.doc_type !== "other_documents") {
    return {
      ok: false,
      message: "Primary documents can only be replaced by re-uploading.",
    };
  }
  db.prepare("UPDATE customer_documents SET is_current = 0 WHERE id = ?").run(
    fileId
  );
  db.prepare(
    "UPDATE doc_collection_requests SET updated_at = ? WHERE id = ?"
  ).run(now.toISOString(), requestId);
  return { ok: true };
}

export function resolveStoredFile(
  db: Database.Database,
  fileId: string,
  uploadRootDir = getDefaultUploadRootDir()
):
  | {
      ok: true;
      record: CustomerDocumentRecord;
      buffer: Buffer;
    }
  | { ok: false; code: string; message: string } {
  const record = db
    .prepare("SELECT * FROM customer_documents WHERE id = ?")
    .get(fileId) as CustomerDocumentRecord | undefined;
  if (!record) {
    return { ok: false, code: "NOT_FOUND", message: "Document not found." };
  }

  const rootResolved = path.resolve(uploadRootDir);
  const fullPath = path.resolve(rootResolved, record.stored_path);
  if (!fullPath.startsWith(rootResolved + path.sep)) {
    return { ok: false, code: "FORBIDDEN", message: "Invalid file path." };
  }
  if (!fs.existsSync(fullPath)) {
    return {
      ok: false,
      code: "FILE_MISSING",
      message: "Stored document file could not be located on disk.",
    };
  }

  const buffer = fs.readFileSync(fullPath);
  return { ok: true, record, buffer };
}
