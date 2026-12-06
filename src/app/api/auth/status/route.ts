import { NextResponse } from "next/server";
import { getValidGoogleSession, hasCalendarWriteScope } from "@/lib/google";

export async function GET() {
  const session = await getValidGoogleSession();
  return NextResponse.json({
    connected: Boolean(session),
    hasCalendarWrite: hasCalendarWriteScope(session),
    scopes: session?.scope ? session.scope.split(" ") : [],
  });
}
