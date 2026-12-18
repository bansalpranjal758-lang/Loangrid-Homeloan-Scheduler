import path from "path";

export type DocTypeKey = string;

export interface DocRequirementConfig {
  key: DocTypeKey;
  label: string;
  description: string;
  mandatory: boolean;
  allowMultiple: boolean;
}

export const COMMON_EXTRA_DOC_SUGGESTIONS: {
  label: string;
  description: string;
  mandatory: boolean;
}[] = [
  {
    label: "ITR (Last 3 Years)",
    description: "Income Tax Returns with computation of income",
    mandatory: true,
  },
  {
    label: "GST / Business Proof",
    description: "GST registration certificate or Shop Act license",
    mandatory: true,
  },
  {
    label: "Form 16",
    description: "Latest Form 16 Part A & B",
    mandatory: true,
  },
  {
    label: "Property Papers",
    description: "Sale agreement, allotment letter, or chain documents",
    mandatory: true,
  },
  {
    label: "Co-Applicant KYC",
    description: "Co-applicant Aadhaar and PAN card",
    mandatory: true,
  },
  {
    label: "Passport & Visa",
    description: "Valid passport & visa/OCI copy (for NRI applicants)",
    mandatory: true,
  },
];

export const DEFAULT_QUICK_ADD_DOCS: DocRequirementConfig[] = [
  {
    key: "custom_itr_last_3_years",
    label: "ITR (Last 3 Years)",
    description: "Income Tax Returns with computation of income",
    mandatory: true,
    allowMultiple: false,
  },
  {
    key: "custom_gst_business_proof",
    label: "GST / Business Proof",
    description: "GST registration certificate or Shop Act license",
    mandatory: true,
    allowMultiple: false,
  },
  {
    key: "custom_form_16",
    label: "Form 16",
    description: "Latest Form 16 Part A & B",
    mandatory: true,
    allowMultiple: false,
  },
  {
    key: "custom_property_papers",
    label: "Property Papers",
    description: "Sale agreement, allotment letter, or chain documents",
    mandatory: true,
    allowMultiple: false,
  },
  {
    key: "custom_co_applicant_kyc",
    label: "Co-Applicant KYC",
    description: "Co-applicant Aadhaar and PAN card",
    mandatory: true,
    allowMultiple: false,
  },
  {
    key: "custom_passport_visa",
    label: "Passport & Visa",
    description: "Valid passport & visa/OCI copy (for NRI applicants)",
    mandatory: true,
    allowMultiple: false,
  },
];

export function makeCustomDocKey(label: string, existingKeys: string[] = []): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  const base = slug ? `custom_${slug}` : "custom_doc";
  const taken = new Set(existingKeys);
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}_${i}`)) i += 1;
  return `${base}_${i}`;
}

export function sanitizeRequiredDocs(
  items: Partial<DocRequirementConfig>[]
): DocRequirementConfig[] {
  const seen = new Set<string>();
  const result: DocRequirementConfig[] = [];

  for (const item of items) {
    const label = String(item.label || "").trim();
    if (!label) continue;
    const rawKey = String(item.key || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, "_");
    const key = rawKey && !seen.has(rawKey)
      ? rawKey
      : makeCustomDocKey(label, Array.from(seen));
    seen.add(key);

    const defBase = DEFAULT_DOCUMENT_TYPES.find((d) => d.key === key);
    result.push({
      key,
      label,
      description: String(item.description || defBase?.description || "").trim(),
      mandatory: Boolean(item.mandatory),
      allowMultiple:
        item.allowMultiple !== undefined
          ? Boolean(item.allowMultiple)
          : Boolean(defBase?.allowMultiple),
    });
  }

  return result;
}

export const DEFAULT_DOCUMENT_TYPES: DocRequirementConfig[] = [
  {
    key: "aadhaar_card",
    label: "Aadhaar Card",
    description: "Front & back copy (masked or full)",
    mandatory: true,
    allowMultiple: false,
  },
  {
    key: "pan_card",
    label: "PAN Card",
    description: "Clear copy of Permanent Account Number card",
    mandatory: true,
    allowMultiple: false,
  },
  {
    key: "bank_statement",
    label: "Bank Statement",
    description: "Last 6 months salary/primary bank statement",
    mandatory: true,
    allowMultiple: false,
  },
  {
    key: "salary_slip",
    label: "Salary Slip",
    description: "Latest 3 months salary slips (or ITR for self-employed)",
    mandatory: true,
    allowMultiple: false,
  },
  {
    key: "other_documents",
    label: "Other Documents",
    description: "Supporting property papers, Form 16, co-applicant KYC, etc.",
    mandatory: false,
    allowMultiple: true,
  },
];

export const MAX_DOC_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_DOC_MIME_TO_EXT: Record<string, string> = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
};

export const ALLOWED_DOC_EXTENSIONS = new Set([".pdf", ".jpg", ".jpeg", ".png"]);

export function getDocTypeDefinition(
  key: string,
  customList: DocRequirementConfig[] = DEFAULT_DOCUMENT_TYPES
): DocRequirementConfig | undefined {
  return customList.find((d) => d.key === key);
}

export function normalizeExtension(filename: string, mimeType: string): string | null {
  const rawExt = path.extname(filename || "").toLowerCase();
  if (rawExt && ALLOWED_DOC_EXTENSIONS.has(rawExt)) {
    return rawExt === ".jpeg" ? ".jpg" : rawExt;
  }
  const byMime = ALLOWED_DOC_MIME_TO_EXT[mimeType.toLowerCase()];
  return byMime || null;
}

export function detectBufferMimeType(buffer: Buffer): string | null {
  if (buffer.length < 4) return null;
  // %PDF-
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46
  ) {
    return "application/pdf";
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  // PNG: 89 50 4E 47
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return "image/png";
  }
  return null;
}

export function validateUploadedFile(params: {
  buffer: Buffer;
  originalName: string;
  declaredMimeType: string;
}):
  | { ok: true; mimeType: string; extension: string; safeFilename: string }
  | { ok: false; message: string } {
  const { buffer, originalName, declaredMimeType } = params;

  if (!buffer || buffer.length === 0) {
    return { ok: false, message: "Uploaded file is empty." };
  }
  if (buffer.length > MAX_DOC_FILE_SIZE_BYTES) {
    return {
      ok: false,
      message: "File exceeds maximum allowed size of 10 MB.",
    };
  }

  const ext = normalizeExtension(originalName, declaredMimeType);
  if (!ext) {
    return {
      ok: false,
      message: "Unsupported file format. Allowed: PDF, JPG, JPEG, PNG.",
    };
  }

  const detectedMime = detectBufferMimeType(buffer);
  const normalizedDeclared = declaredMimeType.toLowerCase();
  const expectedMimeForExt =
    ext === ".pdf"
      ? "application/pdf"
      : ext === ".png"
        ? "image/png"
        : "image/jpeg";

  if (!detectedMime) {
    return {
      ok: false,
      message:
        "Invalid or corrupted file content. Please upload a valid PDF, JPG, or PNG file.",
    };
  }

  if (detectedMime !== expectedMimeForExt) {
    return {
      ok: false,
      message: `File contents (${detectedMime}) do not match extension (${ext}).`,
    };
  }

  if (
    normalizedDeclared &&
    normalizedDeclared !== "application/octet-stream" &&
    !(
      (detectedMime === "image/jpeg" &&
        (normalizedDeclared === "image/jpeg" ||
          normalizedDeclared === "image/jpg")) ||
      detectedMime === normalizedDeclared
    )
  ) {
    return {
      ok: false,
      message: "File MIME type mismatch.",
    };
  }

  const baseName = path
    .basename(originalName || "document")
    .replace(/[^\w.\- ]+/g, "_")
    .slice(0, 120);

  return {
    ok: true,
    mimeType: detectedMime,
    extension: ext,
    safeFilename: baseName || `document${ext}`,
  };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
