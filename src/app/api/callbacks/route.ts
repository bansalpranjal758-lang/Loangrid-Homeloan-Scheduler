import { NextRequest, NextResponse } from "next/server";
import { getReadyDb } from "@/lib/bootstrap";
import { createBooking, getAllPocs } from "@/lib/engine";
import type { BookingRecord } from "@/lib/types";

export async function GET(req: NextRequest) {
  const db = getReadyDb();
  const { searchParams } = new URL(req.url);
  const pocId = searchParams.get("pocId");
  const status = searchParams.get("status");
  const date = searchParams.get("date"); // YYYY-MM-DD
  const mobile = searchParams.get("mobile");
  const bookingCode = searchParams.get("bookingCode");
  const search = searchParams.get("search")?.trim().toLowerCase();

  const pocs = getAllPocs(db);
  const pocMap = new Map(pocs.map((p) => [p.id, p]));

  let query = "SELECT * FROM bookings WHERE 1=1";
  const params: string[] = [];

  if (pocId && pocId !== "All") {
    query += " AND poc_id = ?";
    params.push(pocId);
  }
  if (status && status !== "All") {
    query += " AND status = ?";
    params.push(status);
  }
  if (date) {
    query += " AND slot_date = ?";
    params.push(date);
  }
  if (mobile) {
    query += " AND customer_mobile = ?";
    params.push(mobile.replace(/\D/g, ""));
  }
  if (bookingCode) {
    query += " AND UPPER(booking_code) = ?";
    params.push(bookingCode.trim().toUpperCase());
  }

  query += " ORDER BY slot_start_utc ASC";
  let rows = db.prepare(query).all(...params) as BookingRecord[];

  if (search) {
    rows = rows.filter(
      (r) =>
        r.customer_name.toLowerCase().includes(search) ||
        r.customer_mobile.includes(search) ||
        r.booking_code.toLowerCase().includes(search)
    );
  }

  const latestReassignRows = db
    .prepare(
      `SELECT ah.booking_id, ah.reason, ah.from_poc_name, ah.to_poc_name, ah.assigned_at
       FROM assignment_history ah
       INNER JOIN (
         SELECT booking_id, MAX(assigned_at) as max_at
         FROM assignment_history
         GROUP BY booking_id
       ) latest ON latest.booking_id = ah.booking_id AND latest.max_at = ah.assigned_at`
    )
    .all() as {
    booking_id: string;
    reason: string;
    from_poc_name: string | null;
    to_poc_name: string | null;
    assigned_at: string;
  }[];
  const latestAssignMap = new Map(
    latestReassignRows.map((a) => [a.booking_id, a])
  );

  const enriched = rows.map((r) => {
    const poc = r.poc_id ? pocMap.get(r.poc_id) || null : null;
    const latestAssign = latestAssignMap.get(r.id);
    const autoReassignedFrom =
      latestAssign && latestAssign.reason.startsWith("Auto Leave Reassignment")
        ? latestAssign.from_poc_name
        : null;
    const needsReassignment =
      !poc ||
      (poc.status === "Inactive" &&
        ["Scheduled", "Pending", "Follow-up Required"].includes(r.status));
    return {
      ...r,
      poc_name: poc ? poc.name : null,
      poc_status: poc ? poc.status : null,
      needs_reassignment: needsReassignment,
      auto_reassigned_from: autoReassignedFrom,
      auto_reassign_reason: autoReassignedFrom ? latestAssign?.reason : null,
    };
  });

  return NextResponse.json({ bookings: enriched });
}

export async function POST(req: NextRequest) {
  const db = getReadyDb();
  const body = await req.json();

  const res = createBooking(db, {
    customerName: String(body.customerName || ""),
    customerMobile: String(body.customerMobile || ""),
    customerEmail: body.customerEmail ? String(body.customerEmail) : undefined,
    loanRequirement: body.loanRequirement
      ? String(body.loanRequirement)
      : undefined,
    slotDate: String(body.slotDate || ""),
    slotTime: String(body.slotTime || ""),
    sessionKey: body.sessionKey ? String(body.sessionKey) : undefined,
  });

  if (!res.ok) {
    const status = res.code === "SLOT_UNAVAILABLE" ? 409 : 400;
    return NextResponse.json(res, { status });
  }

  return NextResponse.json(
    {
      ok: true,
      booking: res.booking,
      assignedPoc: res.assignedPoc
        ? { id: res.assignedPoc.id, name: res.assignedPoc.name }
        : null,
    },
    { status: 201 }
  );
}
