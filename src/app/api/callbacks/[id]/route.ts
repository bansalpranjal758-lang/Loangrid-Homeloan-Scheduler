import { NextRequest, NextResponse } from "next/server";
import { getReadyDb } from "@/lib/bootstrap";
import {
  cancelBooking,
  getBookingDetails,
  reassignBooking,
  rescheduleBooking,
  updateBookingStatus,
} from "@/lib/engine";
import { CALL_STATUSES, type CallStatus } from "@/lib/types";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const db = getReadyDb();
  const details = getBookingDetails(db, id);
  if (!details) {
    return NextResponse.json({ ok: false, message: "Not found" }, { status: 404 });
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

  if (body.action === "update_status") {
    const status = String(body.status || "") as CallStatus;
    if (!CALL_STATUSES.includes(status)) {
      return NextResponse.json(
        { ok: false, message: "Invalid status." },
        { status: 400 }
      );
    }
    const res = updateBookingStatus(db, id, {
      status,
      note: body.note ? String(body.note) : undefined,
      followupDate: body.followupDate ? String(body.followupDate) : undefined,
      followupTime: body.followupTime ? String(body.followupTime) : undefined,
      changedBy: String(body.changedBy || "POC"),
    });
    if (!res.ok) return NextResponse.json(res, { status: 404 });
    return NextResponse.json(res);
  }

  if (body.action === "reassign") {
    const targetPocId = String(body.pocId || "");
    if (!targetPocId) {
      return NextResponse.json(
        { ok: false, message: "Target POC is required." },
        { status: 400 }
      );
    }
    const res = reassignBooking(
      db,
      id,
      targetPocId,
      String(body.assignedBy || "Admin"),
      String(body.reason || "Admin Manual Reassignment")
    );
    if (!res.ok) return NextResponse.json(res, { status: 400 });
    return NextResponse.json(res);
  }

  if (body.action === "reschedule") {
    const res = rescheduleBooking(
      db,
      id,
      String(body.slotDate || ""),
      String(body.slotTime || ""),
      { sessionKey: body.sessionKey ? String(body.sessionKey) : undefined }
    );
    if (!res.ok) return NextResponse.json(res, { status: 400 });
    return NextResponse.json(res);
  }

  if (body.action === "cancel") {
    const res = cancelBooking(
      db,
      id,
      String(body.changedBy || "Customer"),
      String(body.note || "Cancelled by customer")
    );
    if (!res.ok) return NextResponse.json(res, { status: 404 });
    return NextResponse.json(res);
  }

  return NextResponse.json(
    { ok: false, message: "Unknown action" },
    { status: 400 }
  );
}
