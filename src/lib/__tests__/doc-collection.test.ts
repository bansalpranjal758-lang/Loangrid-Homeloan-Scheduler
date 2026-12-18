import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import {
  createDocCollectionRequest,
  getDocCollectionDetails,
  getDocRequirementsConfig,
  getQuickAddDocsConfig,
  listDocCollectionMatrix,
  listExistingCustomersForCollection,
  removeCustomerDocument,
  requestMobileOtp,
  resolveStoredFile,
  reviewCustomerDocument,
  saveCustomerDocument,
  saveDocRequirementsConfig,
  saveQuickAddDocsConfig,
  updateDocCollectionRequest,
  verifyDocSession,
  verifyMobileOtp,
} from "../doc-collection";
import { seedIfEmpty } from "../seed";

const tempDirs: string[] = [];

function makeTempUploadDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loangrid-docs-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

function setupTestDb(now = new Date("2026-11-27T04:00:00.000Z")) {
  const db = getDb(":memory:");
  seedIfEmpty(db, now);
  return { db, now };
}

const VALID_PDF_BYTES = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n", "utf8");
const VALID_JPG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const VALID_PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe("LoanGrid Customer Document Collection", () => {
  it("lists existing customers, generates unique links, and prevents duplicate active requests", () => {
    const { db, now } = setupTestDb();
    const customers = listExistingCustomersForCollection(db, now);
    expect(customers.length).toBeGreaterThanOrEqual(3);

    const firstCust = customers[0];
    const created = createDocCollectionRequest(
      db,
      {
        customerName: firstCust.name,
        customerMobile: firstCust.mobile,
        customerEmail: firstCust.email,
        requiredLoanAmount: "₹75 Lakhs",
        monthlyIncome: "₹1,40,000",
        employmentType: "Salaried",
        bookingId: firstCust.bookingId,
      },
      now
    );

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.request.token.length).toBeGreaterThanOrEqual(24);
    expect(created.request.required_loan_amount).toBe("₹75 Lakhs");

    const dup = createDocCollectionRequest(
      db,
      {
        customerName: firstCust.name,
        customerMobile: `+91 ${firstCust.mobile}`,
      },
      now
    );
    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(dup.code).toBe("DUPLICATE_ACTIVE_REQUEST");
      expect(dup.existingRequest?.id).toBe(created.request.id);
    }
  });

  it("enforces mobile OTP verification strictly and binds session cookie to requestId", () => {
    const { db, now } = setupTestDb();
    const created = createDocCollectionRequest(
      db,
      {
        customerName: "Rohan Verma",
        customerMobile: "9876543210",
        requiredLoanAmount: "₹50 Lakhs",
      },
      now
    );
    if (!created.ok) throw new Error("Setup failed");
    const token = created.request.token;

    const wrongMobile = requestMobileOtp(db, token, "9999999999", now);
    expect(wrongMobile.ok).toBe(false);
    if (!wrongMobile.ok) expect(wrongMobile.code).toBe("MOBILE_MISMATCH");

    const otpReq = requestMobileOtp(db, token, "+91 98765 43210", now);
    expect(otpReq.ok).toBe(true);
    if (!otpReq.ok) return;

    const badOtp = verifyMobileOtp(db, token, "9876543210", "000000", now);
    expect(badOtp.ok).toBe(false);

    const goodOtp = verifyMobileOtp(
      db,
      token,
      "9876543210",
      otpReq.demoOtp,
      now
    );
    expect(goodOtp.ok).toBe(true);
    if (!goodOtp.ok) return;

    expect(
      verifyDocSession(db, goodOtp.sessionCookie, created.request.id, now).valid
    ).toBe(true);
    // Cookie for customer A must NOT validate against another customer requestId
    expect(
      verifyDocSession(db, goodOtp.sessionCookie, "dcr-other-id", now).valid
    ).toBe(false);
  });

  it("validates file magic bytes/sizes, tracks progress, supports re-upload & multiple Other Docs, and syncs Admin matrix", () => {
    const { db, now } = setupTestDb();
    const uploadRoot = makeTempUploadDir();

    const created = createDocCollectionRequest(
      db,
      {
        customerName: "Ananya Nair",
        customerMobile: "9812345678",
        requiredLoanAmount: "₹85 Lakhs",
      },
      now
    );
    if (!created.ok) throw new Error("Setup failed");
    const reqId = created.request.id;

    // Reject spoofed file bytes (.pdf extension with plain text payload)
    const spoofed = saveCustomerDocument(db, {
      requestId: reqId,
      docType: "aadhaar_card",
      originalFilename: "fake.pdf",
      declaredMimeType: "application/pdf",
      buffer: Buffer.from("not-really-a-pdf", "utf8"),
      uploadRootDir: uploadRoot,
      now,
    });
    expect(spoofed.ok).toBe(false);

    // Upload 3 of 4 mandatory docs
    const u1 = saveCustomerDocument(db, {
      requestId: reqId,
      docType: "aadhaar_card",
      originalFilename: "aadhaar.jpg",
      declaredMimeType: "image/jpeg",
      buffer: VALID_JPG_BYTES,
      uploadRootDir: uploadRoot,
      now,
    });
    const u2 = saveCustomerDocument(db, {
      requestId: reqId,
      docType: "pan_card",
      originalFilename: "pan.png",
      declaredMimeType: "image/png",
      buffer: VALID_PNG_BYTES,
      uploadRootDir: uploadRoot,
      now,
    });
    const u3 = saveCustomerDocument(db, {
      requestId: reqId,
      docType: "bank_statement",
      originalFilename: "statement.pdf",
      declaredMimeType: "application/pdf",
      buffer: VALID_PDF_BYTES,
      uploadRootDir: uploadRoot,
      now,
    });
    expect(u1.ok && u2.ok && u3.ok).toBe(true);
    if (!u1.ok || !u2.ok || !u3.ok) return;

    let matrix = listDocCollectionMatrix(db, {}, now);
    expect(matrix.rows[0].progress.mandatoryUploaded).toBe(3);
    expect(matrix.rows[0].progress.mandatoryTotal).toBe(4);
    expect(matrix.rows[0].progress.progressPercent).toBe(75);
    expect(matrix.rows[0].progress.overallStatus).toBe("Partial");

    // Admin rejects Aadhaar without reason -> blocked
    const badReject = reviewCustomerDocument(db, u1.document.id, {
      status: "Rejected",
      rejectionReason: "",
      now,
    });
    expect(badReject.ok).toBe(false);

    // Admin rejects Aadhaar with reason -> drops mandatoryUploaded from 3 to 2
    const goodReject = reviewCustomerDocument(db, u1.document.id, {
      status: "Rejected",
      rejectionReason: "Corner cropped",
      now,
    });
    expect(goodReject.ok).toBe(true);
    matrix = listDocCollectionMatrix(db, {}, now);
    expect(matrix.rows[0].progress.mandatoryUploaded).toBe(2);
    expect(matrix.rows[0].slots.aadhaar_card.status).toBe("Rejected");

    // Customer re-uploads Aadhaar -> increments version, preserves history, restores status
    const reupload = saveCustomerDocument(db, {
      requestId: reqId,
      docType: "aadhaar_card",
      originalFilename: "aadhaar-clear.pdf",
      declaredMimeType: "application/pdf",
      buffer: VALID_PDF_BYTES,
      uploadRootDir: uploadRoot,
      now: new Date(now.getTime() + 60_000),
    });
    expect(reupload.ok).toBe(true);
    if (!reupload.ok) return;
    expect(reupload.document.version).toBe(2);

    // Upload Salary Slip + 2 Other Documents
    const u4 = saveCustomerDocument(db, {
      requestId: reqId,
      docType: "salary_slip",
      originalFilename: "payslip.pdf",
      declaredMimeType: "application/pdf",
      buffer: VALID_PDF_BYTES,
      uploadRootDir: uploadRoot,
      now,
    });
    const o1 = saveCustomerDocument(db, {
      requestId: reqId,
      docType: "other_documents",
      originalFilename: "form16.pdf",
      declaredMimeType: "application/pdf",
      buffer: VALID_PDF_BYTES,
      uploadRootDir: uploadRoot,
      now,
    });
    const o2 = saveCustomerDocument(db, {
      requestId: reqId,
      docType: "other_documents",
      originalFilename: "sale-deed.pdf",
      declaredMimeType: "application/pdf",
      buffer: VALID_PDF_BYTES,
      uploadRootDir: uploadRoot,
      now,
    });
    expect(u4.ok && o1.ok && o2.ok).toBe(true);
    if (!o1.ok) return;

    const details = getDocCollectionDetails(db, reqId, now);
    expect(details?.progress.allMandatoryUploaded).toBe(true);
    expect(details?.progress.progressPercent).toBe(100);
    expect(details?.slots.other_documents.files.length).toBe(2);
    expect(details?.historyDocs.length).toBe(7); // includes replaced v1 aadhaar

    // Remove one optional supporting doc
    const removed = removeCustomerDocument(db, reqId, o1.document.id, now);
    expect(removed.ok).toBe(true);
    expect(
      getDocCollectionDetails(db, reqId, now)?.slots.other_documents.files.length
    ).toBe(1);

    // File resolves cleanly from disk inside uploadRoot
    const fileRes = resolveStoredFile(db, reupload.document.id, uploadRoot);
    expect(fileRes.ok).toBe(true);
    if (fileRes.ok) {
      expect(fileRes.buffer.equals(VALID_PDF_BYTES)).toBe(true);
    }
  });

  it("blocks OTP requests and uploads when a collection link is closed or expired", () => {
    const { db, now } = setupTestDb();
    const uploadRoot = makeTempUploadDir();

    const created = createDocCollectionRequest(
      db,
      {
        customerName: "Vikram Sethi",
        customerMobile: "9845001122",
        expiresInDays: 7,
      },
      now
    );
    if (!created.ok) throw new Error("Setup failed");

    // Advance past 7-day expiry
    const afterExpiry = new Date(now.getTime() + 8 * 24 * 60 * 60_000);
    const expiredOtp = requestMobileOtp(
      db,
      created.request.token,
      "9845001122",
      afterExpiry
    );
    expect(expiredOtp.ok).toBe(false);
    if (!expiredOtp.ok) expect(expiredOtp.code).toBe("LINK_INACTIVE");

    // Reopen / extend +7 days from afterExpiry -> works again
    const reopened = updateDocCollectionRequest(
      db,
      created.request.id,
      { status: "Active", extendDays: 7 },
      afterExpiry
    );
    expect(reopened.ok).toBe(true);

    const validUpload = saveCustomerDocument(db, {
      requestId: created.request.id,
      docType: "pan_card",
      originalFilename: "pan.pdf",
      declaredMimeType: "application/pdf",
      buffer: VALID_PDF_BYTES,
      uploadRootDir: uploadRoot,
      now: afterExpiry,
    });
    expect(validUpload.ok).toBe(true);

    // Admin closes request -> blocks new uploads
    updateDocCollectionRequest(
      db,
      created.request.id,
      { status: "Closed" },
      afterExpiry
    );
    const blockedUpload = saveCustomerDocument(db, {
      requestId: created.request.id,
      docType: "salary_slip",
      originalFilename: "slip.pdf",
      declaredMimeType: "application/pdf",
      buffer: VALID_PDF_BYTES,
      uploadRootDir: uploadRoot,
      now: afterExpiry,
    });
    expect(blockedUpload.ok).toBe(false);
    if (!blockedUpload.ok) expect(blockedUpload.code).toBe("LINK_INACTIVE");
  });

  it("supports variable per-customer document requirements including custom documents and checklist updates", () => {
    const { db, now } = setupTestDb();
    const uploadRoot = makeTempUploadDir();

    // Business Owner customer: exclude salary_slip, include custom ITR (Mandatory) & Property Papers (Optional)
    const created = createDocCollectionRequest(
      db,
      {
        customerName: "Rajesh Agarwal",
        customerMobile: "9820012345",
        employmentType: "Business Owner",
        requiredDocs: [
          { key: "aadhaar_card", label: "Aadhaar Card", description: "", mandatory: true, allowMultiple: false },
          { key: "pan_card", label: "PAN Card", description: "", mandatory: true, allowMultiple: false },
          { key: "bank_statement", label: "Bank Statement", description: "", mandatory: true, allowMultiple: false },
          { key: "custom_itr_last_3_years", label: "ITR (Last 3 Years)", description: "", mandatory: true, allowMultiple: false },
          { key: "custom_property_papers", label: "Property Papers", description: "", mandatory: false, allowMultiple: false },
        ],
      },
      now
    );

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const reqId = created.request.id;

    // Uploading salary_slip is rejected because it is not in this customer's checklist
    const rejectedType = saveCustomerDocument(db, {
      requestId: reqId,
      docType: "salary_slip",
      originalFilename: "slip.pdf",
      declaredMimeType: "application/pdf",
      buffer: VALID_PDF_BYTES,
      uploadRootDir: uploadRoot,
      now,
    });
    expect(rejectedType.ok).toBe(false);
    if (!rejectedType.ok) expect(rejectedType.code).toBe("INVALID_DOC_TYPE");

    // Upload custom ITR document -> progress counts against this customer's 4 mandatory docs
    const itrUpload = saveCustomerDocument(db, {
      requestId: reqId,
      docType: "custom_itr_last_3_years",
      originalFilename: "itr-3yrs.pdf",
      declaredMimeType: "application/pdf",
      buffer: VALID_PDF_BYTES,
      uploadRootDir: uploadRoot,
      now,
    });
    expect(itrUpload.ok).toBe(true);

    let details = getDocCollectionDetails(db, reqId, now);
    expect(details?.progress.mandatoryTotal).toBe(4);
    expect(details?.progress.mandatoryUploaded).toBe(1);
    expect(details?.slots.salary_slip).toBeUndefined();
    expect(details?.slots.custom_itr_last_3_years?.status).toBe("Uploaded");

    // Admin adds another mandatory custom doc to this customer's checklist mid-flight
    const updated = updateDocCollectionRequest(
      db,
      reqId,
      {
        requiredDocs: [
          ...details!.requiredDocs,
          { key: "custom_gst_certificate", label: "GST Certificate", description: "", mandatory: true, allowMultiple: false },
        ],
      },
      now
    );
    expect(updated.ok).toBe(true);

    details = getDocCollectionDetails(db, reqId, now);
    expect(details?.progress.mandatoryTotal).toBe(5);
    expect(details?.progress.mandatoryUploaded).toBe(1);
    expect(details?.slots.custom_gst_certificate?.status).toBe("Pending");
  });

  it("persists configurable Quick Add options independently of default checklist", () => {
    const { db, now } = setupTestDb();
    expect(getQuickAddDocsConfig(db).length).toBeGreaterThan(0);

    const savedQuick = saveQuickAddDocsConfig(
      db,
      [
        { label: "Rent Agreement", mandatory: false },
        { label: "NOC Letter", mandatory: true },
      ],
      now
    );
    expect(savedQuick.map((d) => d.label)).toEqual([
      "Rent Agreement",
      "NOC Letter",
    ]);
    expect(getQuickAddDocsConfig(db).map((d) => d.label)).toEqual([
      "Rent Agreement",
      "NOC Letter",
    ]);
    // Default checklist remains intact
    expect(getDocRequirementsConfig(db).length).toBe(5);

    // Updating defaults preserves custom quick adds
    saveDocRequirementsConfig(db, getDocRequirementsConfig(db).slice(0, 4), now);
    expect(getDocRequirementsConfig(db).length).toBe(4);
    expect(getQuickAddDocsConfig(db).map((d) => d.label)).toEqual([
      "Rent Agreement",
      "NOC Letter",
    ]);
  });
});
