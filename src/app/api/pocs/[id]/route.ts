import { NextRequest, NextResponse } from "next/server";
import { getReadyDb } from "@/lib/bootstrap";
import { cancelPocLeave, markPocLeave, validateMobile } from "@/lib/engine";
import type { LeaveKind } from "@/lib/types";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const db = getReadyDb();
  const body = await req.json();

  const existing = db.prepare("SELECT * FROM pocs WHERE id = ?").get(id);
  if (!existing) {
    return NextResponse.json(
      { ok: false, message: "POC not found." },
      { status: 404 }
    );
  }

  if (body.action === "mark_leave") {
    const res = markPocLeave(db, id, {
      startDate: String(body.startDate || ""),
      endDate: body.endDate ? String(body.endDate) : undefined,
      kind: (body.kind || "full") as LeaveKind,
      reason: body.reason ? String(body.reason) : "Sick Leave",
      actor: body.actor ? String(body.actor) : undefined,
    });
    if (!res.ok) return NextResponse.json(res, { status: 400 });
    return NextResponse.json(res);
  }

  if (body.action === "cancel_leave") {
    const res = cancelPocLeave(db, id, String(body.leaveId || ""));
    if (!res.ok) return NextResponse.json(res, { status: 404 });
    return NextResponse.json(res);
  }

  const updates: string[] = [];
  const vals: unknown[] = [];

  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (!name) {
      return NextResponse.json(
        { ok: false, message: "Name cannot be empty." },
        { status: 400 }
      );
    }
    updates.push("name = ?");
    vals.push(name);
  }

  if (body.mobile !== undefined) {
    const clean = validateMobile(String(body.mobile));
    if (!clean) {
      return NextResponse.json(
        { ok: false, message: "Invalid mobile number." },
        { status: 400 }
      );
    }
    updates.push("mobile = ?");
    vals.push(clean);
  }

  if (body.email !== undefined) {
    updates.push("email = ?");
    vals.push(body.email ? String(body.email).trim() : null);
  }

  if (body.username !== undefined) {
    const username = String(body.username).trim().toLowerCase();
    if (!username) {
      return NextResponse.json(
        { ok: false, message: "Username cannot be empty." },
        { status: 400 }
      );
    }
    updates.push("username = ?");
    vals.push(username);
  }

  if (body.password !== undefined && String(body.password).trim()) {
    updates.push("password = ?");
    vals.push(String(body.password).trim());
  }

  if (body.status !== undefined) {
    if (!["Active", "Inactive"].includes(body.status)) {
      return NextResponse.json(
        { ok: false, message: "Status must be Active or Inactive." },
        { status: 400 }
      );
    }
    updates.push("status = ?");
    vals.push(body.status);
  }

  if (updates.length > 0) {
    vals.push(id);
    db.prepare(`UPDATE pocs SET ${updates.join(", ")} WHERE id = ?`).run(...vals);
  }

  return NextResponse.json({ ok: true });
}
