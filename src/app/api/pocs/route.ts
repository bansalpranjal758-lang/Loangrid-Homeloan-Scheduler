import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { getReadyDb } from "@/lib/bootstrap";
import { getAllPocs, validateMobile } from "@/lib/engine";

export async function GET() {
  const db = getReadyDb();
  const pocs = getAllPocs(db);

  const countRows = db
    .prepare(
      `SELECT poc_id,
              COUNT(*) as total_assigned,
              SUM(CASE WHEN status IN ('Scheduled', 'Pending', 'Follow-up Required') THEN 1 ELSE 0 END) as pending_count,
              SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) as completed_count
       FROM bookings
       WHERE poc_id IS NOT NULL
       GROUP BY poc_id`
    )
    .all() as {
    poc_id: string;
    total_assigned: number;
    pending_count: number;
    completed_count: number;
  }[];

  const countMap = new Map(countRows.map((r) => [r.poc_id, r]));
  const leaves = db
    .prepare("SELECT * FROM poc_leaves ORDER BY start_date ASC, created_at DESC")
    .all();

  return NextResponse.json({
    pocs: pocs.map((p) => ({
      id: p.id,
      name: p.name,
      mobile: p.mobile,
      email: p.email,
      username: p.username,
      status: p.status,
      created_at: p.created_at,
      stats: countMap.get(p.id) || {
        total_assigned: 0,
        pending_count: 0,
        completed_count: 0,
      },
    })),
    leaves,
  });
}

export async function POST(req: NextRequest) {
  const db = getReadyDb();
  const body = await req.json();

  const name = String(body.name || "").trim();
  const cleanMobile = validateMobile(String(body.mobile || ""));
  const username = String(body.username || "").trim().toLowerCase();
  const password = String(body.password || "").trim();
  const status = body.status === "Inactive" ? "Inactive" : "Active";

  if (!name) {
    return NextResponse.json(
      { ok: false, message: "POC Name is mandatory." },
      { status: 400 }
    );
  }
  if (!cleanMobile) {
    return NextResponse.json(
      { ok: false, message: "Valid Mobile Number is mandatory." },
      { status: 400 }
    );
  }
  if (!username || !password) {
    return NextResponse.json(
      { ok: false, message: "Login username and password are required." },
      { status: 400 }
    );
  }

  const existingUser = db
    .prepare("SELECT id FROM pocs WHERE username = ?")
    .get(username);
  if (existingUser) {
    return NextResponse.json(
      { ok: false, message: "Login username already exists." },
      { status: 409 }
    );
  }

  const id = `poc-${crypto.randomBytes(4).toString("hex")}`;
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO pocs (id, name, mobile, email, username, password, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    name,
    cleanMobile,
    body.email ? String(body.email).trim() : null,
    username,
    password,
    status,
    nowIso
  );

  return NextResponse.json({ ok: true, id }, { status: 201 });
}
