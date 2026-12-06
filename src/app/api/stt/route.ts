import { NextRequest, NextResponse } from "next/server";
import { callGemini } from "@/lib/gemini";

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const file = form.get("audio");
    if (!file || !(file instanceof Blob)) {
      return NextResponse.json({ error: "Audio file is required" }, { status: 400 });
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const mimeType = file.type || "audio/webm";

    const { text } = await callGemini({
      contents: [
        {
          role: "user",
          parts: [
            {
              text: "Transcribe this spoken audio accurately. The speaker may use English or Hinglish (Hindi+English). Output ONLY the plain transcript text, nothing else.",
            },
            {
              inlineData: {
                mimeType,
                data: buf.toString("base64"),
              },
            },
          ],
        },
      ],
      temperature: 0.1,
    });

    return NextResponse.json({ transcript: text.trim() });
  } catch (err) {
    const message = err instanceof Error ? err.message : "STT error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
