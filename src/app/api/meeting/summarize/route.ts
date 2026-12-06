import { NextRequest, NextResponse } from "next/server";
import { callGemini } from "@/lib/gemini";

export async function POST(req: NextRequest) {
  try {
    const { transcript } = (await req.json()) as { transcript?: string };
    if (!transcript?.trim()) {
      return NextResponse.json({ error: "Transcript is empty" }, { status: 400 });
    }

    const prompt = `You are ULTRON. Boss just finished a meeting/call. Analyze this raw transcript (English/Hinglish) and produce a crisp summary with action items.

Transcript:
${transcript.slice(0, 18000)}

Return STRICT JSON:
{
  "title": "short 3-6 word meeting title",
  "summary": "2-4 sentence executive summary",
  "actionItems": ["clear owner + task + deadline if mentioned"],
  "memoryEntry": "1-2 sentence compact record of key decisions & action items to store in Boss's long-term memory"
}`;

    const { text } = await callGemini({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      responseMimeType: "application/json",
      temperature: 0.4,
    });

    const parsed = JSON.parse(text) as {
      title: string;
      summary: string;
      actionItems: string[];
      memoryEntry: string;
    };

    return NextResponse.json(parsed);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Meeting summarize error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
