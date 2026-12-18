import { NextRequest, NextResponse } from "next/server";
import { getReadyDb } from "@/lib/bootstrap";
import { getAvailableSlots, getSchedulingConfig, holdSlot } from "@/lib/engine";

export async function GET(req: NextRequest) {
  const db = getReadyDb();
  const { searchParams } = new URL(req.url);
  const sessionKey = searchParams.get("sessionKey") || undefined;
  const excludeBookingId = searchParams.get("excludeBookingId") || undefined;

  const slots = getAvailableSlots(db, { sessionKey, excludeBookingId });
  const config = getSchedulingConfig(db);

  return NextResponse.json({ slots, config });
}

export async function POST(req: NextRequest) {
  const db = getReadyDb();
  const body = await req.json();
  const slotStartUtc = String(body.slotStartUtc || "");
  const sessionKey = String(body.sessionKey || "");
  if (!slotStartUtc || !sessionKey) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const res = holdSlot(db, slotStartUtc, sessionKey);
  return NextResponse.json(res);
}
