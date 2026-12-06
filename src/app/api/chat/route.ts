import { NextRequest, NextResponse } from "next/server";
import { callGemini, type GeminiContent } from "@/lib/gemini";
import {
  createCalendarEvent,
  fetchTodayMeetings,
  getValidGoogleSession,
  hasCalendarWriteScope,
} from "@/lib/google";
import {
  createAutomation,
  deleteAutomationByName,
  loadAutomations,
  runAutomationRule,
} from "@/lib/automations";
import { runBrowserTask } from "@/lib/browser";
import { runDesktopAgent } from "@/lib/desktopAgent";
import {
  trackDesktopScreen,
  closeDesktopApp,
  controlSystemSetting,
  createDesktopFile,
  launchDesktopApp,
  openPathOrUrl,
  runDesktopInput,
  runDesktopSequence,
  runSafeShellCommand,
  scheduleSystemPower,
  type DesktopInputAction,
} from "@/lib/desktop";
import { crawlUrl, isSafePublicUrl, searchWeb } from "@/lib/web";
import type { CalendarEventDraft, MemoryItem } from "@/lib/types";

interface ChatRequestBody {
  message?: string;
  audioBase64?: string;
  mimeType?: string;
  requireWakeWord?: boolean;
  voiceProfilePitchHz?: number;
  history?: { role: "user" | "ultron"; text: string }[];
  memories?: MemoryItem[];
  timeZone?: string;
}

interface GeminiChatPayload {
  heardText?: string;
  addressedToUltron?: boolean;
  reply: string;
  newMemories?: { category: MemoryItem["category"]; content: string }[];
  intent?:
    | {
        type: "create_calendar_event";
        summary: string;
        startIso: string;
        endIso: string;
        description?: string;
      }
    | { type: "check_calendar" }
    | { type: "web_search"; query: string }
    | { type: "crawl_url"; url: string }
    | { type: "open_browser"; url: string }
    | { type: "browser_agent"; task: string }
    | { type: "desktop_agent"; task: string }
    | { type: "see_screen" }
    | { type: "open_app"; app: string }
    | { type: "close_app"; app: string }
    | { type: "open_path"; target: string }
    | { type: "create_file"; path: string; content: string }
    | { type: "system_control"; kind: "volume" | "brightness" | "media" | "lock"; value: string }
    | { type: "system_power"; action: "shutdown" | "restart" | "sleep" }
    | {
        type: "desktop_input";
        action: DesktopInputAction["type"];
        text?: string;
        key?: string;
        x?: number;
        y?: number;
        direction?: "up" | "down";
        amount?: number;
      }
    | { type: "desktop_sequence"; steps: DesktopInputAction[] }
    | {
        type: "create_automation";
        name: string;
        kind: "shell" | "app";
        command: string;
        trigger?: "manual" | "startup" | "interval";
        intervalMinutes?: number;
      }
    | { type: "list_automations" }
    | { type: "run_automation"; name: string }
    | { type: "delete_automation"; name: string }
    | { type: "run_shell"; command: string }
    | null;
}

function humanizeError(err: unknown, fallback: string): string {
  console.error("[ULTRON]", err);
  const msg = err instanceof Error ? err.message : "";
  if (/timeout|timed out/i.test(msg)) return `${fallback} It took too long to respond, Boss.`;
  if (/permission|denied|eacces/i.test(msg)) return `${fallback} I don't have permission for that, Boss.`;
  if (/not found|enoent|no such file/i.test(msg)) return `${fallback} I couldn't find it, Boss.`;
  return fallback;
}

function toSpokenSummary(text: string): string {
  const cleaned = text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/https?:\/\/\S+/g, "that link")
    .replace(/[`*_#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= 260) return cleaned;
  const cut = cleaned.slice(0, 260);
  const lastPeriod = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return (lastPeriod > 90 ? cut.slice(0, lastPeriod + 1) : `${cut}...`).trim();
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as ChatRequestBody;
    const rawMessage = body.message?.trim() || "";
    const hasAudio = Boolean(body.audioBase64);
    if (!rawMessage && !hasAudio) {
      return NextResponse.json({ error: "Message or audio is required" }, { status: 400 });
    }

    const timeZone = body.timeZone || "Asia/Kolkata";
    const nowIso = new Date().toISOString();
    const localNow = new Intl.DateTimeFormat("en-IN", {
      timeZone,
      dateStyle: "full",
      timeStyle: "short",
    }).format(new Date());

    const memoryBlock =
      body.memories && body.memories.length > 0
        ? body.memories.map((m) => `- [${m.category}] ${m.content}`).join("\n")
        : "None yet.";

    const systemInstruction = `You are ULTRON, the user's personal voice AI assistant.
Personality:
- Natural, warm, sharp, and human-like — talk like a capable friend/partner, never like a robot reading logs.
- Address the user as "Boss".
- Keep replies SHORT, simple, and conversational (1 to 2 sentences for voice), explaining things in plain words without reading file paths, URLs, code, or technical jargon out loud.
- Language matching: think and reply directly in Boss's language (English, Hindi, or natural Hinglish) instead of translating literally.

Current local time for Boss (${timeZone}): ${localNow} (UTC: ${nowIso}).

Known Memories about Boss:
${memoryBlock}

Output STRICT JSON matching this schema:
{
  "heardText": "exact transcript if audio was provided, else omit",
  "addressedToUltron": true,
  "reply": "your spoken response to Boss",
  "newMemories": [
    { "category": "identity|goal|preference|person|task|note", "content": "concise fact about Boss" }
  ],
  "intent": null | { "type": "check_calendar" } | {
    "type": "create_calendar_event",
    "summary": "event title",
    "startIso": "ISO-8601 datetime with timezone offset, e.g. 2026-12-02T16:00:00+05:30",
    "endIso": "ISO-8601 datetime with timezone offset (default 30 mins after start)",
    "description": "optional details"
  } | { "type": "web_search", "query": "concise search query" } | { "type": "crawl_url", "url": "https://..." } | { "type": "open_browser", "url": "https://..." } | { "type": "browser_agent", "task": "step-by-step browser task" } | { "type": "desktop_agent", "task": "step-by-step Ace-style desktop UI task" } | { "type": "see_screen" } | { "type": "open_app", "app": "app name" } | { "type": "close_app", "app": "app name or ultron" } | { "type": "open_path", "target": "~/Downloads or file path" } | { "type": "create_file", "path": "~/Desktop/file.txt", "content": "file text" } | { "type": "system_control", "kind": "volume|brightness|media|lock", "value": "up|down|mute|unmute|50|play-pause|next|previous|stop|lock" } | { "type": "system_power", "action": "shutdown|restart|sleep" } | { "type": "desktop_input", "action": "type_text|press_key|click|double_click|right_click|move_mouse|scroll", "text": "...", "key": "ctrl+c|alt+tab|enter", "x": 500, "y": 400, "direction": "down", "amount": 4 } | { "type": "desktop_sequence", "steps": [ { "type": "press_key", "key": "ctrl+l" }, { "type": "type_text", "text": "hello" } ] } | { "type": "create_automation", "name": "short name", "kind": "shell|app", "command": "bash cmd or app name", "trigger": "manual|startup|interval", "intervalMinutes": 60 } | { "type": "list_automations" } | { "type": "run_automation", "name": "automation name" } | { "type": "delete_automation", "name": "automation name" } | { "type": "run_shell", "command": "safe bash command" }
}

Rules:
- Only add items to "newMemories" when Boss shares a new durable fact (name, goal, preference, person, task). Do not repeat existing memories.
- If Boss asks to schedule/set a meeting or reminder (e.g. "meeting kal 4 baje set karo"), set "intent" to "create_calendar_event" with accurate ISO timestamps relative to ${localNow}.
- If Boss asks what meetings/schedule they have today, set "intent" to "check_calendar".
- If Boss asks to search the web, check live news, current prices, or look something up online, set "intent" to "web_search".
- If Boss asks to read, crawl, or summarize a specific website/URL, set "intent" to "crawl_url".
- If Boss asks to open a website or app in their browser tab (just open, no clicking), set "intent" to "open_browser".
- If Boss asks to USE/CONTROL ULTRON's own background browser (e.g. "open example.com in your browser and check..."), set "intent" to "browser_agent".
- If Boss asks to visually control any open app on their PC/desktop (including YouTube in their browser: "click skip ad", "search on YouTube", "click the first video", "pause/next video on screen", "open Settings and enable dark mode"), ALWAYS set "intent" to "desktop_agent" (never guess coordinates with "desktop_input").
- If Boss asks what is on their screen or to look at their screen ("screen dekho", "what's on my screen"), set "intent" to "see_screen".
- If Boss asks to open a desktop app ("open terminal", "open vs code", "open files", "open spotify"), set "intent" to "open_app".
- If Boss asks to close/quit an app OR close ULTRON itself ("close spotify", "close yourself", "quit ultron", "band ho jao"), set "intent" to "close_app".
- If Boss asks to open a folder or file ("open Downloads", "open ~/Documents"), set "intent" to "open_path".
- If Boss asks to create or write a file ("create a file on Desktop...", "write a script..."), set "intent" to "create_file".
- If Boss asks to change volume, brightness, play/pause/skip media, or lock the screen, set "intent" to "system_control".
- If Boss asks to shut down, restart/reboot, or sleep the PC ("shut down my PC", "restart computer", "PC band kar do"), set "intent" to "system_power".
- If Boss asks to type text, press a key/shortcut, move/click/double-click/right-click mouse, or scroll on screen, set "intent" to "desktop_input" (or "desktop_sequence" for multiple steps).
- If Boss asks to create, list, run, or delete an automation/routine ("create an automation...", "every startup open...", "run my cleanup automation"), set "intent" to "create_automation" / "list_automations" / "run_automation" / "delete_automation".
- If Boss asks to perform a file/system operation on their PC (e.g., "create a folder...", "check battery", "check disk space", "list files in Downloads"), set "intent" to "run_shell".${
  body.requireWakeWord
    ? `\n- WAKE WORD MODE: Set "addressedToUltron" to true ONLY if the audio/message addresses "Ultron" (e.g. "Hey Ultron...", "Ultron..."). If it is background chatter or does not address Ultron, set "addressedToUltron" to false and "reply" to "".`
    : ""
}`;

    const contents: GeminiContent[] = (body.history ?? []).slice(-10).map((h) => ({
      role: h.role === "user" ? "user" : "model",
      parts: [{ text: h.text }],
    }));
    if (hasAudio && body.audioBase64) {
      contents.push({
        role: "user",
        parts: [
          {
            text: `Listen to Boss's spoken audio (English or Hinglish), transcribe the primary foreground speaker into heardText, and respond as ULTRON. Ignore system audio, music, YouTube/video playback, distant TV, or background chatter; if the audio is media/system playback or unintelligible noise rather than Boss addressing you, set addressedToUltron=false and reply="".${
              body.voiceProfilePitchHz
                ? ` Boss's enrolled foreground voice pitch is around ${body.voiceProfilePitchHz} Hz.`
                : ""
            }`,
          },
          { inlineData: { mimeType: body.mimeType || "audio/webm", data: body.audioBase64 } },
        ],
      });
    } else {
      contents.push({ role: "user", parts: [{ text: rawMessage }] });
    }

    const { text } = await callGemini({
      contents,
      systemInstruction,
      responseMimeType: "application/json",
      temperature: 0.6,
    });

    let parsed: GeminiChatPayload;
    try {
      parsed = JSON.parse(text) as GeminiChatPayload;
    } catch {
      parsed = { reply: text || "Systems online, Boss. Repeat that?" };
    }

    if (parsed.addressedToUltron === false && (body.requireWakeWord || hasAudio)) {
      return NextResponse.json({ ignored: true });
    }

    const message = rawMessage || parsed.heardText?.trim() || "(voice command)";

    let reply = parsed.reply || "Understood, Boss.";
    let needsGoogleAuth = false;
    let needsCalendarWriteScope = false;
    let pendingEvent: CalendarEventDraft | undefined;
    let sources: { title: string; url: string }[] | undefined;
    let openUrl: string | undefined;
    let screenshotDataUrl: string | undefined;

    if (parsed.intent?.type === "browser_agent") {
      try {
        const res = await runBrowserTask(parsed.intent.task);
        reply = res.summary;
        screenshotDataUrl = res.screenshotDataUrl;
        if (res.url && res.url !== "about:blank") {
          sources = [{ title: res.title || res.url, url: res.url }];
        }
      } catch (e) {
        reply = humanizeError(e, "I couldn't complete that browser step, Boss.");
      }
    } else if (parsed.intent?.type === "desktop_agent") {
      try {
        const res = await runDesktopAgent(parsed.intent.task);
        reply = res.summary;
        screenshotDataUrl = res.screenshotDataUrl;
      } catch (e) {
        reply = humanizeError(e, "I couldn't finish that on the desktop, Boss.");
      }
    } else if (parsed.intent?.type === "see_screen") {
      try {
        const tracked = await trackDesktopScreen();
        screenshotDataUrl = tracked.dataUrl;
        const ocrSample = tracked.elements
          .slice(0, 50)
          .map((e) => e.text)
          .join(" | ");
        const vision = await callGemini({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `Boss asked: "${message}". Visible screen text: ${ocrSample || "(none)"}. Look at Boss's current desktop screen and answer simply in 1-3 conversational sentences.`,
                },
                { inlineData: { mimeType: tracked.visionMimeType, data: tracked.visionBase64 } },
              ],
            },
          ],
          temperature: 0.4,
        });
        if (vision.text) reply = vision.text;
      } catch (e) {
        reply = humanizeError(e, "I couldn't see the screen right now, Boss.");
      }
    } else if (parsed.intent?.type === "open_app") {
      try {
        const bin = await launchDesktopApp(parsed.intent.app);
        reply = `Launched ${bin} on your desktop, Boss.`;
      } catch (e) {
        reply = humanizeError(e, "I couldn't open that app, Boss.");
      }
    } else if (parsed.intent?.type === "close_app") {
      try {
        const res = await closeDesktopApp(parsed.intent.app);
        reply = res.selfQuit
          ? "Shutting down all ULTRON protocols. Goodbye, Boss."
          : `Closed ${res.closed}, Boss.`;
      } catch (e) {
        reply = humanizeError(e, "I couldn't close that app, Boss.");
      }
    } else if (parsed.intent?.type === "open_path") {
      try {
        const opened = await openPathOrUrl(parsed.intent.target);
        reply = `Opened ${opened}, Boss.`;
      } catch (e) {
        reply = humanizeError(e, "I couldn't open that location, Boss.");
      }
    } else if (parsed.intent?.type === "create_file") {
      try {
        const savedPath = await createDesktopFile(parsed.intent.path, parsed.intent.content || "");
        reply = `Created ${savedPath}, Boss.`;
      } catch (e) {
        reply = humanizeError(e, "I couldn't create that file, Boss.");
      }
    } else if (parsed.intent?.type === "system_control") {
      try {
        reply = await controlSystemSetting(parsed.intent.kind, parsed.intent.value);
      } catch (e) {
        reply = humanizeError(e, "I couldn't adjust that system setting, Boss.");
      }
    } else if (parsed.intent?.type === "system_power") {
      reply = scheduleSystemPower(parsed.intent.action);
    } else if (parsed.intent?.type === "desktop_input") {
      try {
        reply = await runDesktopInput({
          type: parsed.intent.action,
          text: parsed.intent.text,
          key: parsed.intent.key,
          x: parsed.intent.x,
          y: parsed.intent.y,
          direction: parsed.intent.direction,
          amount: parsed.intent.amount,
        });
      } catch (e) {
        reply = humanizeError(e, "I couldn't send that input, Boss.");
      }
    } else if (parsed.intent?.type === "desktop_sequence") {
      try {
        reply = await runDesktopSequence(parsed.intent.steps || []);
      } catch (e) {
        reply = humanizeError(e, "I couldn't finish those input steps, Boss.");
      }
    } else if (parsed.intent?.type === "create_automation") {
      try {
        const rule = await createAutomation({
          name: parsed.intent.name,
          kind: parsed.intent.kind,
          command: parsed.intent.command,
          trigger: parsed.intent.trigger,
          intervalMinutes: parsed.intent.intervalMinutes,
        });
        reply = `Automation "${rule.name}" created (${rule.trigger}), Boss.`;
      } catch (e) {
        reply = humanizeError(e, "I couldn't save that automation, Boss.");
      }
    } else if (parsed.intent?.type === "list_automations") {
      const rules = await loadAutomations();
      reply =
        rules.length === 0
          ? "You have no saved automations yet, Boss."
          : `You have ${rules.length} automation${rules.length > 1 ? "s" : ""}, Boss: ${rules
              .slice(0, 6)
              .map((r) => `${r.name} (${r.trigger})`)
              .join(", ")}.`;
    } else if (parsed.intent?.type === "run_automation") {
      try {
        const rules = await loadAutomations();
        const q = parsed.intent.name.toLowerCase();
        const match = rules.find((r) => r.name.toLowerCase().includes(q));
        if (!match) {
          reply = `I couldn't find an automation named "${parsed.intent.name}", Boss.`;
        } else {
          const out = await runAutomationRule(match);
          reply = `Executed "${match.name}", Boss. ${out.slice(0, 120)}`;
        }
      } catch (e) {
        reply = humanizeError(e, "That automation didn't run cleanly, Boss.");
      }
    } else if (parsed.intent?.type === "delete_automation") {
      const removed = await deleteAutomationByName(parsed.intent.name);
      reply = removed
        ? `Deleted automation "${removed.name}", Boss.`
        : `No automation matching "${parsed.intent.name}" found, Boss.`;
    } else if (parsed.intent?.type === "run_shell") {
      try {
        const output = await runSafeShellCommand(parsed.intent.command);
        const synth = await callGemini({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `Boss asked: "${message}". Command "${parsed.intent.command}" output:\n${output}\n\nSummarize the result simply in 1-2 natural spoken sentences for Boss, without reading raw paths or technical codes.`,
                },
              ],
            },
          ],
          temperature: 0.4,
        });
        reply = synth.text || output;
      } catch (e) {
        reply = humanizeError(e, "That command didn't go through, Boss.");
      }
    } else if (parsed.intent?.type === "web_search") {
      const results = await searchWeb(parsed.intent.query);
      if (results.length > 0) {
        sources = results.map((r) => ({ title: r.title, url: r.url }));
        const context = results
          .map((r, i) => `${i + 1}. ${r.title} — ${r.snippet} (${r.url})`)
          .join("\n");
        const synth = await callGemini({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `Boss asked: "${message}".\nLive web results:\n${context}\n\nReply as ULTRON to Boss in 1-3 crisp sentences (match Hinglish if Boss used Hinglish).`,
                },
              ],
            },
          ],
          temperature: 0.5,
        });
        if (synth.text) reply = synth.text;
      } else {
        reply = `I scanned the web for "${parsed.intent.query}", Boss, but came up empty.`;
      }
    } else if (parsed.intent?.type === "crawl_url") {
      try {
        const page = await crawlUrl(parsed.intent.url);
        sources = [{ title: page.title, url: page.url }];
        const synth = await callGemini({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `Boss asked: "${message}".\nCrawled page "${page.title}" (${page.url}):\n${page.text.slice(
                    0,
                    4500
                  )}\n\nSummarize or answer Boss's request as ULTRON in 2-4 crisp sentences.`,
                },
              ],
            },
          ],
          temperature: 0.4,
        });
        if (synth.text) reply = synth.text;
      } catch (e) {
        reply = humanizeError(e, "I couldn't open or read that page, Boss.");
      }
    } else if (parsed.intent?.type === "open_browser") {
      const safe = isSafePublicUrl(parsed.intent.url);
      if (safe) {
        openUrl = safe.toString();
        reply = `Opening ${safe.hostname} in your browser, Boss.`;
      } else {
        reply = "That URL is restricted or invalid, Boss.";
      }
    } else if (parsed.intent?.type === "create_calendar_event") {
      const session = await getValidGoogleSession();
      const draft: CalendarEventDraft = {
        summary: parsed.intent.summary,
        startIso: parsed.intent.startIso,
        endIso: parsed.intent.endIso,
        description: parsed.intent.description,
      };
      if (!session) {
        needsGoogleAuth = true;
        pendingEvent = draft;
        reply = `${reply} Connect your Google account first, Boss, so I can lock "${draft.summary}" onto your calendar.`;
      } else if (!hasCalendarWriteScope(session)) {
        needsCalendarWriteScope = true;
        pendingEvent = draft;
        reply = `${reply} Grant Calendar write access below, Boss, and I'll lock "${draft.summary}" in immediately.`;
      } else {
        await createCalendarEvent(session.access_token, draft, timeZone);
      }
    } else if (parsed.intent?.type === "check_calendar") {
      const session = await getValidGoogleSession();
      if (!session) {
        needsGoogleAuth = true;
        reply = "Connect your Google account first, Boss, so I can read today's schedule.";
      } else {
        const meetings = await fetchTodayMeetings(session.access_token, timeZone);
        if (meetings.length === 0) {
          reply = "Your calendar is completely clear today, Boss. No meetings on the radar.";
        } else {
          const list = meetings
            .slice(0, 5)
            .map((m) => {
              const t = m.start.includes("T")
                ? new Date(m.start).toLocaleTimeString("en-IN", {
                    hour: "numeric",
                    minute: "2-digit",
                    timeZone,
                  })
                : "All day";
              return `${m.summary} at ${t}`;
            })
            .join(", ");
          reply = `You have ${meetings.length} event${meetings.length > 1 ? "s" : ""} today, Boss: ${list}.`;
        }
      }
    }

    return NextResponse.json({
      heardText: parsed.heardText,
      reply,
      spokenReply: toSpokenSummary(reply),
      newMemories: Array.isArray(parsed.newMemories) ? parsed.newMemories : [],
      needsGoogleAuth,
      needsCalendarWriteScope,
      pendingEvent,
      sources,
      openUrl,
      screenshotDataUrl,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Chat error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
