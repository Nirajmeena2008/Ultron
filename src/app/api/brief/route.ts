import { NextRequest, NextResponse } from "next/server";
import { callGemini } from "@/lib/gemini";
import { fetchTodayMeetings, fetchYouTubeSummary, getValidGoogleSession } from "@/lib/google";
import { searchWeb } from "@/lib/web";
import type { CalendarEventItem, MemoryItem, YouTubeSummary } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const { watchlist = [], timeZone = "Asia/Kolkata", memories = [] } = (await req.json()) as {
      watchlist?: string[];
      timeZone?: string;
      memories?: MemoryItem[];
    };

    const session = await getValidGoogleSession();
    let meetings: CalendarEventItem[] = [];
    let youtube: YouTubeSummary | null = null;

    if (session) {
      const [calRes, ytRes] = await Promise.allSettled([
        fetchTodayMeetings(session.access_token, timeZone),
        fetchYouTubeSummary(session.access_token),
      ]);
      if (calRes.status === "fulfilled") meetings = calRes.value;
      if (ytRes.status === "fulfilled") youtube = ytRes.value;
    }

    const tickers = watchlist.length > 0 ? watchlist.join(", ") : "NIFTY 50, RELIANCE, TCS, NVDA";
    const marketSearch = await searchWeb(`${tickers} stock market news today`);
    const marketContext =
      marketSearch.length > 0
        ? marketSearch.map((r) => `- ${r.title} (${r.snippet})`).join("\n")
        : "No live headlines fetched.";

    const calendarContext = session
      ? meetings.length > 0
        ? meetings.map((m) => `- ${m.summary} (${m.start})`).join("\n")
        : "No meetings scheduled today."
      : "Google not connected.";
    const ytContext = youtube
      ? `${youtube.channelTitle}: ${youtube.subscribers} subs, ${youtube.totalViews} total views, latest video "${youtube.latestVideos[0]?.title ?? "N/A"}" (${youtube.latestVideos[0]?.views ?? 0} views).`
      : "YouTube not connected.";

    const prompt = `You are ULTRON delivering Boss's Morning Brief before market open.

Today's Calendar:
${calendarContext}

YouTube Pulse:
${ytContext}

Live Watchlist News (${tickers}):
${marketContext}

Relevant Boss Memories:
${memories.slice(0, 8).map((m) => `- ${m.content}`).join("\n") || "None"}

Write a crisp, high-signal Morning Brief in 3 short sections:
1. Schedule & Priorities
2. YouTube Numbers
3. Market & Watchlist Pulse (${tickers})

Keep it concise, confident, addressing Boss. End with the exact line:
General info, not investment advice.`;

    const { text } = await callGemini({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      temperature: 0.5,
    });
    const groundingSources = marketSearch.map((r) => ({ title: r.title, uri: r.url }));

    const briefText = text.includes("General info, not investment advice")
      ? text
      : `${text}\n\nGeneral info, not investment advice.`;

    return NextResponse.json({
      brief: briefText,
      disclaimer: "General info, not investment advice",
      meetings,
      youtubeConnected: Boolean(youtube),
      groundingSources,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Morning brief error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
