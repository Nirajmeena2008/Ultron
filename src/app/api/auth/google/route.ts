import { NextRequest, NextResponse } from "next/server";
import { buildGoogleAuthUrl } from "@/lib/google";

export async function GET(req: NextRequest) {
  try {
    const includeWrite = req.nextUrl.searchParams.get("write") === "1";
    const url = buildGoogleAuthUrl(req.nextUrl.origin, includeWrite);
    return NextResponse.redirect(url);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Google OAuth setup error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
