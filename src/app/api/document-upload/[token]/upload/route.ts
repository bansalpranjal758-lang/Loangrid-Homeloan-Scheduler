import { NextRequest, NextResponse } from "next/server";
import { getReadyDb } from "@/lib/bootstrap";
import {
  DOC_SESSION_COOKIE,
  getDocCollectionDetails,
  removeCustomerDocument,
  saveCustomerDocument,
  verifyDocSession,
} from "@/lib/doc-collection";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const db = getReadyDb();
  const details = getDocCollectionDetails(db, token);

  if (!details || details.request.token !== token) {
    return NextResponse.json(
      { ok: false, message: "Invalid document upload link." },
      { status: 404 }
    );
  }

  const sessionCookie = req.cookies.get(DOC_SESSION_COOKIE)?.value;
  const session = verifyDocSession(db, sessionCookie, details.request.id);
  if (!session.valid) {
    return NextResponse.json(
      {
        ok: false,
        code: "UNVERIFIED",
        message: "Mobile verification is required before uploading documents.",
      },
      { status: 401 }
    );
  }

  const formData = await req.formData();
  const docType = String(formData.get("docType") || "").trim();
  const file = formData.get("file");

  if (!docType || !(file instanceof File)) {
    return NextResponse.json(
      { ok: false, message: "Document type and file are required." },
      { status: 400 }
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const saved = saveCustomerDocument(db, {
    requestId: details.request.id,
    docType,
    originalFilename: file.name || "document",
    declaredMimeType: file.type || "",
    buffer,
  });

  if (!saved.ok) {
    const status = saved.code === "LINK_INACTIVE" ? 410 : 400;
    return NextResponse.json(saved, { status });
  }

  const refreshed = getDocCollectionDetails(db, details.request.id);
  return NextResponse.json({
    ok: true,
    document: saved.document,
    slots: refreshed?.slots,
    progress: refreshed?.progress,
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const db = getReadyDb();
  const details = getDocCollectionDetails(db, token);

  if (!details || details.request.token !== token) {
    return NextResponse.json(
      { ok: false, message: "Invalid document upload link." },
      { status: 404 }
    );
  }

  if (details.effectiveStatus !== "Active") {
    return NextResponse.json(
      { ok: false, message: "This document upload link is closed or expired." },
      { status: 410 }
    );
  }

  const sessionCookie = req.cookies.get(DOC_SESSION_COOKIE)?.value;
  const session = verifyDocSession(db, sessionCookie, details.request.id);
  if (!session.valid) {
    return NextResponse.json(
      { ok: false, message: "Mobile verification required." },
      { status: 401 }
    );
  }

  const { searchParams } = new URL(req.url);
  const fileId = searchParams.get("fileId") || "";
  if (!fileId) {
    return NextResponse.json(
      { ok: false, message: "fileId is required." },
      { status: 400 }
    );
  }

  const res = removeCustomerDocument(db, details.request.id, fileId);
  if (!res.ok) {
    return NextResponse.json(res, { status: 400 });
  }

  const refreshed = getDocCollectionDetails(db, details.request.id);
  return NextResponse.json({
    ok: true,
    slots: refreshed?.slots,
    progress: refreshed?.progress,
  });
}
