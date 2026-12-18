import { NextRequest, NextResponse } from "next/server";
import { getReadyDb } from "@/lib/bootstrap";
import {
  createDocCollectionRequest,
  getDocRequirementsConfig,
  getQuickAddDocsConfig,
  listDocCollectionMatrix,
  listExistingCustomersForCollection,
  saveDocRequirementsConfig,
  saveQuickAddDocsConfig,
} from "@/lib/doc-collection";

export async function GET(req: NextRequest) {
  const db = getReadyDb();
  const { searchParams } = new URL(req.url);
  const search = searchParams.get("search") || "";
  const submissionStatus = searchParams.get("submissionStatus") || "All";

  const matrix = listDocCollectionMatrix(db, { search, submissionStatus });
  const existingCustomers = listExistingCustomersForCollection(db);
  const defaultDocsConfig = getDocRequirementsConfig(db);
  const quickAddDocsConfig = getQuickAddDocsConfig(db);

  return NextResponse.json({
    ok: true,
    rows: matrix.rows,
    stats: matrix.stats,
    existingCustomers,
    defaultDocsConfig,
    quickAddDocsConfig,
  });
}

export async function POST(req: NextRequest) {
  const db = getReadyDb();
  const body = await req.json();

  if (body.action === "save_default_docs") {
    if (!Array.isArray(body.requiredDocs)) {
      return NextResponse.json(
        { ok: false, message: "requiredDocs array is required." },
        { status: 400 }
      );
    }
    const saved = saveDocRequirementsConfig(db, body.requiredDocs);
    const savedQuickAdds = Array.isArray(body.quickAddDocs)
      ? saveQuickAddDocsConfig(db, body.quickAddDocs)
      : getQuickAddDocsConfig(db);
    return NextResponse.json({
      ok: true,
      defaultDocsConfig: saved,
      quickAddDocsConfig: savedQuickAdds,
    });
  }

  if (body.action === "save_quick_add_docs") {
    if (!Array.isArray(body.quickAddDocs)) {
      return NextResponse.json(
        { ok: false, message: "quickAddDocs array is required." },
        { status: 400 }
      );
    }
    const savedQuickAdds = saveQuickAddDocsConfig(db, body.quickAddDocs);
    return NextResponse.json({
      ok: true,
      quickAddDocsConfig: savedQuickAdds,
    });
  }

  const res = createDocCollectionRequest(db, {
    customerName: String(body.customerName || ""),
    customerMobile: String(body.customerMobile || ""),
    customerEmail: body.customerEmail ? String(body.customerEmail) : null,
    loanRequirement: body.loanRequirement ? String(body.loanRequirement) : null,
    requiredLoanAmount: body.requiredLoanAmount
      ? String(body.requiredLoanAmount)
      : null,
    monthlyIncome: body.monthlyIncome ? String(body.monthlyIncome) : null,
    employmentType: body.employmentType ? String(body.employmentType) : null,
    bookingId: body.bookingId ? String(body.bookingId) : null,
    expiresInDays: body.expiresInDays ? Number(body.expiresInDays) : undefined,
    requiredDocs: Array.isArray(body.requiredDocs)
      ? body.requiredDocs
      : undefined,
  });

  if (!res.ok) {
    const status = res.code === "DUPLICATE_ACTIVE_REQUEST" ? 409 : 400;
    return NextResponse.json(res, { status });
  }

  return NextResponse.json(res, { status: 201 });
}
