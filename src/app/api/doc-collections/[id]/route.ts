import { NextRequest, NextResponse } from "next/server";
import { getReadyDb } from "@/lib/bootstrap";
import {
  getDocCollectionDetails,
  reviewCustomerDocument,
  updateDocCollectionRequest,
} from "@/lib/doc-collection";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const db = getReadyDb();
  const details = getDocCollectionDetails(db, id);
  if (!details) {
    return NextResponse.json(
      { ok: false, message: "Document collection request not found." },
      { status: 404 }
    );
  }
  return NextResponse.json({ ok: true, ...details });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const db = getReadyDb();
  const body = await req.json();

  if (body.action === "review_document") {
    const fileId = String(body.fileId || "");
    if (!fileId) {
      return NextResponse.json(
        { ok: false, message: "fileId is required." },
        { status: 400 }
      );
    }
    const res = reviewCustomerDocument(db, fileId, {
      status: body.status,
      rejectionReason: body.rejectionReason
        ? String(body.rejectionReason)
        : null,
      reviewedBy: body.reviewedBy ? String(body.reviewedBy) : "Admin",
    });
    if (!res.ok) {
      return NextResponse.json(res, { status: 400 });
    }
    return NextResponse.json(res);
  }

  const res = updateDocCollectionRequest(db, id, {
    customerName:
      body.customerName !== undefined ? String(body.customerName) : undefined,
    customerMobile:
      body.customerMobile !== undefined
        ? String(body.customerMobile)
        : undefined,
    customerEmail:
      body.customerEmail !== undefined
        ? body.customerEmail
          ? String(body.customerEmail)
          : null
        : undefined,
    loanRequirement:
      body.loanRequirement !== undefined
        ? body.loanRequirement
          ? String(body.loanRequirement)
          : null
        : undefined,
    requiredLoanAmount:
      body.requiredLoanAmount !== undefined
        ? body.requiredLoanAmount
          ? String(body.requiredLoanAmount)
          : null
        : undefined,
    monthlyIncome:
      body.monthlyIncome !== undefined
        ? body.monthlyIncome
          ? String(body.monthlyIncome)
          : null
        : undefined,
    employmentType:
      body.employmentType !== undefined
        ? body.employmentType
          ? String(body.employmentType)
          : null
        : undefined,
    status: body.status,
    extendDays: body.extendDays ? Number(body.extendDays) : undefined,
    requiredDocs: Array.isArray(body.requiredDocs)
      ? body.requiredDocs
      : undefined,
  });

  if (!res.ok) {
    return NextResponse.json(res, { status: 400 });
  }
  return NextResponse.json(res);
}
