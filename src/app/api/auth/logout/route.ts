import { NextResponse } from "next/server";
import { clearGoogleSessionCookie } from "@/lib/google";

export async function POST() {
  await clearGoogleSessionCookie();
  return NextResponse.json({ ok: true });
}
