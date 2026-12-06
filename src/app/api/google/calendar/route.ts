import { NextRequest, NextResponse } from "next/server";
import {
  createCalendarEvent,
  fetchTodayMeetings,
  getValidGoogleSession,
  hasCalendarWriteScope,
} from "@/lib/google";
import type { CalendarEventDraft } from "@/lib/types";

export async function GET(req: NextRequest) {
  try {
    const session = await getValidGoogleSession();
    if (!session) {
      return NextResponse.json({ error: "Not connected to Google" }, { status: 401 });
    }
    const timeZone = req.nextUrl.searchParams.get("tz") || "Asia/Kolkata";
    const meetings = await fetchTodayMeetings(session.access_token, timeZone);
    return NextResponse.json({ meetings });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Calendar fetch error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getValidGoogleSession();
    if (!session) {
      return NextResponse.json({ error: "Not connected to Google", needsGoogleAuth: true }, { status: 401 });
    }
    if (!hasCalendarWriteScope(session)) {
      return NextResponse.json(
        { error: "Calendar write scope required", needsCalendarWriteScope: true },
        { status: 403 }
      );
    }

    const body = (await req.json()) as CalendarEventDraft & { timeZone?: string };
    if (!body.summary || !body.startIso || !body.endIso) {
      return NextResponse.json({ error: "summary, startIso, and endIso are required" }, { status: 400 });
    }

    const created = await createCalendarEvent(session.access_token, body, body.timeZone || "Asia/Kolkata");
    return NextResponse.json({ event: created });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Calendar create error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
