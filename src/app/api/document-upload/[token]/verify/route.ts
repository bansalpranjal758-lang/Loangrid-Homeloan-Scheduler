import { NextRequest, NextResponse } from "next/server";
import { getReadyDb } from "@/lib/bootstrap";
import {
  DOC_SESSION_COOKIE,
  requestMobileOtp,
  verifyMobileOtp,
} from "@/lib/doc-collection";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const db = getReadyDb();
  const body = await req.json();

  if (body.action === "logout") {
    const res = NextResponse.json({ ok: true });
    res.cookies.delete(DOC_SESSION_COOKIE);
    return res;
  }

  if (body.action === "request_otp") {
    const result = requestMobileOtp(db, token, String(body.mobile || ""));
    if (!result.ok) {
      const status =
        result.code === "NOT_FOUND"
          ? 404
          : result.code === "LINK_INACTIVE"
            ? 410
            : 403;
      return NextResponse.json(result, { status });
    }
    return NextResponse.json(result);
  }

  if (body.action === "verify_otp") {
    const result = verifyMobileOtp(
      db,
      token,
      String(body.mobile || ""),
      String(body.otp || "")
    );
    if (!result.ok) {
      const status =
        result.code === "NOT_FOUND"
          ? 404
          : result.code === "LINK_INACTIVE"
            ? 410
            : 400;
      return NextResponse.json(result, { status });
    }

    const res = NextResponse.json({ ok: true, verified: true });
    res.cookies.set(DOC_SESSION_COOKIE, result.sessionCookie, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 24 * 60 * 60,
    });
    return res;
  }

  return NextResponse.json(
    { ok: false, message: "Unsupported verification action." },
    { status: 400 }
  );
}
