import { NextRequest, NextResponse } from "next/server";
import { getReadyDb } from "@/lib/bootstrap";
import {
  DOC_SESSION_COOKIE,
  getDocCollectionDetails,
  resolveStoredFile,
  verifyDocSession,
} from "@/lib/doc-collection";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string; fileId: string }> }
) {
  const { token, fileId } = await context.params;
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
      { ok: false, message: "Mobile verification is required." },
      { status: 401 }
    );
  }

  const resolved = resolveStoredFile(db, fileId);
  if (!resolved.ok) {
    return NextResponse.json(
      { ok: false, message: resolved.message },
      { status: 404 }
    );
  }

  // Strictly block access if file belongs to another customer's collection request
  if (resolved.record.request_id !== details.request.id) {
    return NextResponse.json(
      { ok: false, message: "Forbidden: document does not belong to this customer." },
      { status: 403 }
    );
  }

  const download = new URL(req.url).searchParams.get("download") === "1";
  const safeName = resolved.record.original_filename.replace(/["\r\n]/g, "_");

  return new NextResponse(new Uint8Array(resolved.buffer), {
    status: 200,
    headers: {
      "Content-Type": resolved.record.mime_type,
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
