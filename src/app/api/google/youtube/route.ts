import { NextRequest, NextResponse } from "next/server";
import { callGemini } from "@/lib/gemini";
import { fetchYouTubeSummary, getValidGoogleSession } from "@/lib/google";

export async function GET(req: NextRequest) {
  try {
    const session = await getValidGoogleSession();
    if (!session) {
      return NextResponse.json({ error: "Not connected to Google", needsGoogleAuth: true }, { status: 401 });
    }

    const summary = await fetchYouTubeSummary(session.access_token);
    const includeIdeas = req.nextUrl.searchParams.get("ideas") === "1";

    if (includeIdeas && process.env.GEMINI_API_KEY) {
      const prompt = `You are ULTRON advising Boss on their YouTube channel "${summary.channelTitle}" (${summary.subscribers} subscribers).
Latest videos:
${summary.latestVideos.map((v) => `- ${v.title} (${v.views} views, ${v.likes} likes)`).join("\n")}

Top comments:
${summary.topComments.map((c) => `- [${c.id}] ${c.author} on "${c.videoTitle}": ${c.text}`).join("\n")}

Return STRICT JSON:
{
  "videoIdeas": [
    { "title": "punchy clickable title", "hook": "1-sentence opening hook" }
  ],
  "draftReplies": [
    { "commentId": "exact id from list", "author": "author", "original": "short snippet", "draftReply": "smart, friendly reply in Boss's voice (match Hinglish if comment is Hinglish)" }
  ]
}
Provide 3 videoIdeas and up to 4 draftReplies.`;

      const { text } = await callGemini({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        responseMimeType: "application/json",
        temperature: 0.7,
      });

      try {
        summary.aiSuggestions = JSON.parse(text);
      } catch {
        // Ignore parse failure; stats still return cleanly
      }
    }

    return NextResponse.json(summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : "YouTube fetch error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
