import { NextRequest, NextResponse } from "next/server";
import { getReadyDb } from "@/lib/bootstrap";
import type { Poc } from "@/lib/types";

export async function POST(req: NextRequest) {
  const db = getReadyDb();
  const body = await req.json();
  const username = String(body.username || "").trim().toLowerCase();
  const password = String(body.password || "").trim();

  const poc = db
    .prepare("SELECT * FROM pocs WHERE username = ? AND password = ?")
    .get(username, password) as Poc | undefined;

  if (!poc) {
    return NextResponse.json(
      { ok: false, message: "Invalid username or password." },
      { status: 401 }
    );
  }

  return NextResponse.json({
    ok: true,
    poc: {
      id: poc.id,
      name: poc.name,
      mobile: poc.mobile,
      email: poc.email,
      username: poc.username,
      status: poc.status,
    },
  });
}
