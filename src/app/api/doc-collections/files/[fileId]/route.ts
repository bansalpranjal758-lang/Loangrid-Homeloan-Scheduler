import { NextRequest, NextResponse } from "next/server";
import { getReadyDb } from "@/lib/bootstrap";
import { resolveStoredFile } from "@/lib/doc-collection";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ fileId: string }> }
) {
  const { fileId } = await context.params;
  const db = getReadyDb();
  const download = new URL(req.url).searchParams.get("download") === "1";

  const resolved = resolveStoredFile(db, fileId);
  if (!resolved.ok) {
    const status = resolved.code === "FORBIDDEN" ? 403 : 404;
    return NextResponse.json(
      { ok: false, message: resolved.message },
      { status }
    );
  }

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
