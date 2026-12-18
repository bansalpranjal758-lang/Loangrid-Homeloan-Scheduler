import { NextRequest, NextResponse } from "next/server";
import { getReadyDb } from "@/lib/bootstrap";
import {
  DOC_SESSION_COOKIE,
  getDocCollectionDetails,
  verifyDocSession,
} from "@/lib/doc-collection";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const db = getReadyDb();
  const details = getDocCollectionDetails(db, token);

  if (!details || details.request.token !== token) {
    return NextResponse.json(
      {
        ok: false,
        code: "NOT_FOUND",
        message: "This document upload link is invalid or does not exist.",
      },
      { status: 404 }
    );
  }

  if (details.effectiveStatus !== "Active") {
    return NextResponse.json({
      ok: true,
      verified: false,
      linkStatus: details.effectiveStatus,
      message:
        details.effectiveStatus === "Closed"
          ? "This document collection request has been closed by LoanGrid."
          : "This document upload link has expired. Please request a fresh link from LoanGrid.",
    });
  }

  const sessionCookie = req.cookies.get(DOC_SESSION_COOKIE)?.value;
  const session = verifyDocSession(db, sessionCookie, details.request.id);

  if (!session.valid) {
    // Strictly avoid exposing customer details or documents before mobile verification
    return NextResponse.json({
      ok: true,
      verified: false,
      linkStatus: "Active",
    });
  }

  return NextResponse.json({
    ok: true,
    verified: true,
    linkStatus: "Active",
    customer: {
      name: details.request.customer_name,
      requiredLoanAmount: details.request.required_loan_amount,
      loanRequirement: details.request.loan_requirement,
      expiresAt: details.request.expires_at,
    },
    requiredDocs: details.requiredDocs,
    slots: details.slots,
    progress: details.progress,
  });
}
