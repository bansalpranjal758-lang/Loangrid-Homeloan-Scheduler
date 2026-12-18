import { NextRequest, NextResponse } from "next/server";
import { getReadyDb } from "@/lib/bootstrap";
import { getSchedulingConfig, saveSchedulingConfig } from "@/lib/engine";

export async function GET() {
  const db = getReadyDb();
  return NextResponse.json({ config: getSchedulingConfig(db) });
}

export async function PUT(req: NextRequest) {
  const db = getReadyDb();
  const body = await req.json();
  const current = getSchedulingConfig(db);

  const updated = saveSchedulingConfig(db, {
    businessDays: Array.isArray(body.businessDays)
      ? body.businessDays.map(Number)
      : current.businessDays,
    startTime: body.startTime || current.startTime,
    endTime: body.endTime || current.endTime,
    slotDurationMin: [15, 30, 60].includes(Number(body.slotDurationMin))
      ? (Number(body.slotDurationMin) as 15 | 30 | 60)
      : current.slotDurationMin,
    bookingWindowDays: Math.max(
      1,
      Number(body.bookingWindowDays || current.bookingWindowDays)
    ),
    holidays: Array.isArray(body.holidays) ? body.holidays : current.holidays,
  });

  return NextResponse.json({ ok: true, config: updated });
}
