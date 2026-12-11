import { NextRequest, NextResponse } from "next/server";
import {
  AGENT_TOOLS,
  TOOL_FOCUS_LABELS,
  executeAgentTool,
  type AgentContext,
} from "@/lib/agentTools";
import { callGemini, type GeminiContent, type GeminiPart } from "@/lib/gemini";
import type { MemoryItem, ToolTraceItem } from "@/lib/types";

interface ChatRequestBody {
  message?: string;
  audioBase64?: string;
  mimeType?: string;
  requireWakeWord?: boolean;
  voiceProfilePitchHz?: number;
  history?: { role: "user" | "ultron"; text: string }[];
  memories?: MemoryItem[];
  timeZone?: string;
  workspacePath?: string;
  stream?: boolean;
}

const MAX_AGENT_TURNS = 5;

function toSpokenSummary(text: string): string {
  const cleaned = text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/https?:\/\/\S+/g, "that link")
    .replace(/[`*_#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= 220) return cleaned;
  const cut = cleaned.slice(0, 220);
  const lastPeriod = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return (lastPeriod > 70 ? cut.slice(0, lastPeriod + 1) : `${cut}...`).trim();
}

function extractHeardPrefix(raw: string): { heardText?: string; text: string } {
  const match = raw.match(/^\s*\[HEARD:\s*([^\]]+)\]\s*/i);
  if (!match) return { text: raw.trim() };
  return {
    heardText: match[1].trim(),
    text: raw.slice(match[0].length).trim(),
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as ChatRequestBody;
    const rawMessage = body.message?.trim() || "";
    const hasAudio = Boolean(body.audioBase64);
    if (!rawMessage && !hasAudio) {
      return NextResponse.json({ error: "Message or audio is required" }, { status: 400 });
    }

    const wantStream =
      body.stream === true || req.headers.get("accept")?.includes("text/event-stream");

    const runPipeline = async (emit?: (event: Record<string, unknown>) => void) => {
      const timeZone = body.timeZone || "Asia/Kolkata";
      const workspacePath = body.workspacePath?.trim() || undefined;
      const nowIso = new Date().toISOString();
      const localNow = new Intl.DateTimeFormat("en-IN", {
        timeZone,
        dateStyle: "short",
        timeStyle: "short",
      }).format(new Date());

      const memoryBlock =
        body.memories && body.memories.length > 0
          ? body.memories.slice(0, 12).map((m) => `- [${m.category}] ${m.content}`).join("\n")
          : "None.";

      const audioRule = hasAudio
        ? `\nVoice Input Rules:
- Ignore background noise, music, video playback, or chatter; if not Boss speaking${
            body.requireWakeWord ? ' or not addressing "Ultron"' : ""
          }, reply ONLY with [IGNORE] and call NO tools.${
            body.voiceProfilePitchHz
              ? ` Boss's voice pitch is ~${body.voiceProfilePitchHz} Hz.`
              : ""
          }
- Otherwise, start your final text reply with "[HEARD: <short transcript>] " followed immediately by your answer.`
        : "";

      const systemInstruction = `You are ULTRON, Boss's fast, voice-first AI assistant.
Style:
- Address user as "Boss". Match Hinglish if Boss uses Hinglish; else crisp English.
- Voice-optimized pacing: 1-2 direct, concise sentences (unless Boss asks for code/details).

Context: ${localNow} (${timeZone}, ${nowIso}) | Workspace: ${workspacePath || "home"}
Memories:
${memoryBlock}

Execution Rules:
- Answer conversational, general-knowledge, and quick queries DIRECTLY in 1 turn with NO tool calls.
- Invoke tools ONLY when strictly necessary. Never run diagnostic, file-scanning (list_dir, read_file, grep_search, run_shell), or see_screen checks unless Boss explicitly asks.
- Avoid redundant verification steps unless Boss asks to verify/test.
- Only call update_plan for complex 3+ step tasks.
- Only report file paths, outputs, and results you directly observed.${audioRule}`;

      const contents: GeminiContent[] = (body.history ?? []).slice(-6).map((h) => ({
        role: h.role === "user" ? "user" : "model",
        parts: [{ text: h.text }],
      }));

      if (hasAudio && body.audioBase64) {
        contents.push({
          role: "user",
          parts: [
            { text: "Listen to Boss's voice command (English or Hinglish) and respond." },
            { inlineData: { mimeType: body.mimeType || "audio/webm", data: body.audioBase64 } },
          ],
        });
      } else {
        contents.push({ role: "user", parts: [{ text: rawMessage }] });
      }

      const ctx: AgentContext = {
        timeZone,
        workspacePath,
        newMemories: [],
        sources: [],
        needsGoogleAuth: false,
        needsCalendarWriteScope: false,
        steps: [],
        onSteps: (steps) => emit?.({ type: "steps", steps }),
        onFocus: (focus) => emit?.({ type: "focus", focus }),
      };

      const toolTrace: ToolTraceItem[] = [];
      let finalReply = "";
      let heardText: string | undefined;

      for (let turn = 0; turn < MAX_AGENT_TURNS; turn++) {
        if (turn > 0) emit?.({ type: "focus", focus: "Finalizing" });

        const res = await callGemini({
          contents,
          systemInstruction,
          functionDeclarations: AGENT_TOOLS,
          temperature: 0.4,
          maxOutputTokens: 350,
          timeoutMs: 12_000,
        });

        if (res.functionCalls.length === 0) {
          const rawOut = res.text || "";
          if (hasAudio && /^\s*\[IGNORE\]/i.test(rawOut)) {
            return { ignored: true };
          }
          const parsed = hasAudio ? extractHeardPrefix(rawOut) : { text: rawOut };
          if (parsed.heardText && !heardText) {
            heardText = parsed.heardText;
            emit?.({ type: "heard", heardText });
          }
          finalReply = parsed.text || "Done, Boss.";
          break;
        }

        if (hasAudio && !heardText && res.text) {
          const parsed = extractHeardPrefix(res.text);
          if (parsed.heardText) {
            heardText = parsed.heardText;
            emit?.({ type: "heard", heardText });
          }
        }

        contents.push({ role: "model", parts: res.modelParts });

        const responseParts: GeminiPart[] = [];
        for (const fc of res.functionCalls) {
          const focusLabel = TOOL_FOCUS_LABELS[fc.name] || `Running ${fc.name}`;
          emit?.({ type: "focus", focus: focusLabel });
          emit?.({ type: "tool", name: fc.name, status: "running" });

          const output = await executeAgentTool(fc.name, fc.args, ctx);
          const hasError = typeof output.error === "string";
          const traceItem: ToolTraceItem = {
            name: fc.name,
            status: hasError ? "error" : "done",
            summary: hasError ? String(output.error).slice(0, 80) : undefined,
          };
          toolTrace.push(traceItem);
          emit?.({ type: "tool", ...traceItem });

          responseParts.push({
            functionResponse: {
              name: fc.name,
              response: output,
            },
          });
        }

        contents.push({ role: "user", parts: responseParts });
      }

      if (!finalReply) {
        finalReply = "Done with the main steps, Boss.";
      }

      return {
        heardText: hasAudio ? heardText || "(voice command)" : undefined,
        reply: finalReply,
        spokenReply: toSpokenSummary(finalReply),
        newMemories: ctx.newMemories,
        needsGoogleAuth: ctx.needsGoogleAuth,
        needsCalendarWriteScope: ctx.needsCalendarWriteScope,
        pendingEvent: ctx.pendingEvent,
        sources: ctx.sources.length > 0 ? ctx.sources.slice(0, 5) : undefined,
        openUrl: ctx.openUrl,
        screenshotDataUrl: ctx.screenshotDataUrl,
        tools: toolTrace.length > 0 ? toolTrace : undefined,
        steps: ctx.steps.length > 0 ? ctx.steps : undefined,
      };
    };

    if (!wantStream) {
      const result = await runPipeline();
      return NextResponse.json(result);
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (payload: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        };
        try {
          const result = await runPipeline(send);
          send({ type: "final", ...result });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Chat error";
          send({ type: "error", error: msg });
        } finally {
          controller.close();
        }
      },
    });

    return new NextResponse(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Chat error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
