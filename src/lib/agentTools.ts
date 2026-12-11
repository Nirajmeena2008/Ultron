import { setAutostartEnabled } from "@/lib/autostart";
import {
  createAutomation,
  deleteAutomationByName,
  loadAutomations,
  runAutomationRule,
} from "@/lib/automations";
import { runBrowserTask } from "@/lib/browser";
import {
  closeDesktopApp,
  controlSystemSetting,
  createDesktopFile,
  launchDesktopApp,
  openPathOrUrl,
  runDesktopInput,
  runDesktopSequence,
  runSafeShellCommand,
  scheduleSystemPower,
  trackDesktopScreen,
  type DesktopInputAction,
} from "@/lib/desktop";
import { runDesktopAgent } from "@/lib/desktopAgent";
import { callGemini, type GeminiFunctionDeclaration } from "@/lib/gemini";
import {
  createCalendarEvent,
  fetchTodayMeetings,
  getValidGoogleSession,
  hasCalendarWriteScope,
} from "@/lib/google";
import type { AgentStep, CalendarEventDraft, MemoryItem } from "@/lib/types";
import { crawlUrl, isSafePublicUrl, searchWeb } from "@/lib/web";
import {
  editWorkspaceFile,
  grepWorkspace,
  listWorkspaceDir,
  readWorkspaceFile,
  resolveWorkspacePath,
} from "@/lib/workspace";

export interface AgentContext {
  timeZone: string;
  workspacePath?: string;
  newMemories: { category: MemoryItem["category"]; content: string }[];
  sources: { title: string; url: string }[];
  openUrl?: string;
  screenshotDataUrl?: string;
  needsGoogleAuth: boolean;
  needsCalendarWriteScope: boolean;
  pendingEvent?: CalendarEventDraft;
  steps: AgentStep[];
  focus?: string;
  onSteps?: (steps: AgentStep[]) => void;
  onFocus?: (focus: string) => void;
}

export const TOOL_FOCUS_LABELS: Record<string, string> = {
  update_plan: "Updating execution plan",
  save_memory: "Saving to memory",
  list_dir: "Listing directory",
  read_file: "Reading file",
  edit_file: "Editing file",
  create_file: "Writing file",
  grep_search: "Searching codebase",
  run_shell: "Running shell command",
  web_search: "Searching the web",
  crawl_url: "Reading web page",
  open_browser: "Opening browser tab",
  browser_agent: "Running browser agent",
  desktop_agent: "Controlling desktop UI",
  see_screen: "Inspecting screen",
  open_app: "Launching app",
  close_app: "Closing app",
  set_autostart: "Updating start on boot",
  open_path: "Opening path",
  system_control: "Adjusting system setting",
  system_power: "Scheduling power action",
  desktop_input: "Sending desktop input",
  desktop_sequence: "Running input sequence",
  create_automation: "Creating automation",
  list_automations: "Checking automations",
  run_automation: "Running automation",
  delete_automation: "Deleting automation",
  check_calendar: "Checking calendar",
  create_calendar_event: "Scheduling calendar event",
};

export const AGENT_TOOLS: GeminiFunctionDeclaration[] = [
  {
    name: "update_plan",
    description:
      "Update the live step checklist and focus indicator in the HUD for multi-step tasks (2+ steps). Call when starting or advancing through steps.",
    parameters: {
      type: "OBJECT",
      properties: {
        focus: { type: "STRING", description: "Short 3-6 word present-participle status." },
        steps: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              title: { type: "STRING" },
              status: { type: "STRING", enum: ["pending", "in_progress", "done", "failed"] },
            },
            required: ["title", "status"],
          },
        },
      },
      required: ["steps"],
    },
  },
  {
    name: "save_memory",
    description: "Save a durable personal fact, preference, person, goal, or task for Boss.",
    parameters: {
      type: "OBJECT",
      properties: {
        category: {
          type: "STRING",
          enum: ["identity", "goal", "preference", "person", "task", "meeting", "note"],
        },
        content: { type: "STRING" },
      },
      required: ["category", "content"],
    },
  },
  {
    name: "list_dir",
    description: "List files and subdirectories in a directory (defaults to active workspace or home).",
    parameters: {
      type: "OBJECT",
      properties: { path: { type: "STRING", description: "Directory path (relative to workspace, ~/..., or absolute)." } },
    },
  },
  {
    name: "read_file",
    description: "Read lines from a file in the workspace or filesystem.",
    parameters: {
      type: "OBJECT",
      properties: {
        path: { type: "STRING" },
        startLine: { type: "INTEGER" },
        endLine: { type: "INTEGER" },
      },
      required: ["path"],
    },
  },
  {
    name: "edit_file",
    description: "Edit an existing file by replacing an exact target snippet with replacement text.",
    parameters: {
      type: "OBJECT",
      properties: {
        path: { type: "STRING" },
        target: { type: "STRING", description: "Exact existing text to replace (must match uniquely)." },
        replacement: { type: "STRING" },
      },
      required: ["path", "target", "replacement"],
    },
  },
  {
    name: "create_file",
    description: "Create or overwrite a file with the given content.",
    parameters: {
      type: "OBJECT",
      properties: {
        path: { type: "STRING" },
        content: { type: "STRING" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "grep_search",
    description: "Search for text or regex across files in a workspace or directory.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING" },
        path: { type: "STRING", description: "Optional directory to search (defaults to workspace)." },
      },
      required: ["query"],
    },
  },
  {
    name: "run_shell",
    description: "Run a bash command in the active workspace (or home) for git, tests, builds, or system checks.",
    parameters: {
      type: "OBJECT",
      properties: { command: { type: "STRING" } },
      required: ["command"],
    },
  },
  {
    name: "web_search",
    description: "Search the live web for current info, docs, news, or answers.",
    parameters: {
      type: "OBJECT",
      properties: { query: { type: "STRING" } },
      required: ["query"],
    },
  },
  {
    name: "crawl_url",
    description: "Fetch and read the text content of a specific public URL.",
    parameters: {
      type: "OBJECT",
      properties: { url: { type: "STRING" } },
      required: ["url"],
    },
  },
  {
    name: "open_browser",
    description: "Open a URL in Boss's visible web browser tab.",
    parameters: {
      type: "OBJECT",
      properties: { url: { type: "STRING" } },
      required: ["url"],
    },
  },
  {
    name: "browser_agent",
    description: "Run ULTRON's background Playwright browser agent to navigate, click, or extract data on a site.",
    parameters: {
      type: "OBJECT",
      properties: { task: { type: "STRING" } },
      required: ["task"],
    },
  },
  {
    name: "desktop_agent",
    description: "Visually inspect and control any open desktop app on Boss's screen (YouTube, Settings, etc.).",
    parameters: {
      type: "OBJECT",
      properties: { task: { type: "STRING" } },
      required: ["task"],
    },
  },
  {
    name: "see_screen",
    description: "Capture Boss's current desktop screen and OCR text to answer what is visible.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "open_app",
    description: "Launch a Linux desktop application (e.g. firefox, vscode, terminal, spotify, files).",
    parameters: {
      type: "OBJECT",
      properties: { app: { type: "STRING" } },
      required: ["app"],
    },
  },
  {
    name: "close_app",
    description: "Close a running desktop app, or shut down / quit ULTRON itself (pass app: 'ultron') when Boss asks to close, quit, or shut down ULTRON.",
    parameters: {
      type: "OBJECT",
      properties: { app: { type: "STRING" } },
      required: ["app"],
    },
  },
  {
    name: "open_path",
    description: "Open a local folder or file in the desktop file manager.",
    parameters: {
      type: "OBJECT",
      properties: { target: { type: "STRING" } },
      required: ["target"],
    },
  },
  {
    name: "system_control",
    description: "Control volume, brightness, media playback, or lock screen.",
    parameters: {
      type: "OBJECT",
      properties: {
        kind: { type: "STRING", enum: ["volume", "brightness", "media", "lock"] },
        value: { type: "STRING" },
      },
      required: ["kind", "value"],
    },
  },
  {
    name: "set_autostart",
    description: "Enable or disable starting ULTRON automatically on PC boot.",
    parameters: {
      type: "OBJECT",
      properties: { enabled: { type: "BOOLEAN" } },
      required: ["enabled"],
    },
  },
  {
    name: "system_power",
    description: "Schedule system shutdown, restart, or sleep.",
    parameters: {
      type: "OBJECT",
      properties: { action: { type: "STRING", enum: ["shutdown", "restart", "sleep"] } },
      required: ["action"],
    },
  },
  {
    name: "desktop_input",
    description: "Send a single mouse or keyboard input action.",
    parameters: {
      type: "OBJECT",
      properties: {
        action: { type: "STRING", enum: ["type_text", "press_key", "move_mouse", "click", "double_click", "right_click", "scroll"] },
        text: { type: "STRING" },
        key: { type: "STRING" },
        x: { type: "NUMBER" },
        y: { type: "NUMBER" },
        direction: { type: "STRING", enum: ["up", "down"] },
        amount: { type: "NUMBER" },
      },
      required: ["action"],
    },
  },
  {
    name: "desktop_sequence",
    description: "Run a sequence of keyboard/mouse input steps.",
    parameters: {
      type: "OBJECT",
      properties: {
        steps: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              type: { type: "STRING", enum: ["type_text", "press_key", "move_mouse", "click", "double_click", "right_click", "scroll"] },
              text: { type: "STRING" },
              key: { type: "STRING" },
              x: { type: "NUMBER" },
              y: { type: "NUMBER" },
              direction: { type: "STRING", enum: ["up", "down"] },
              amount: { type: "NUMBER" },
            },
            required: ["type"],
          },
        },
      },
      required: ["steps"],
    },
  },
  {
    name: "create_automation",
    description: "Save a reusable shell or app automation routine.",
    parameters: {
      type: "OBJECT",
      properties: {
        name: { type: "STRING" },
        kind: { type: "STRING", enum: ["shell", "app"] },
        command: { type: "STRING" },
        trigger: { type: "STRING", enum: ["manual", "startup", "interval"] },
        intervalMinutes: { type: "INTEGER" },
      },
      required: ["name", "kind", "command"],
    },
  },
  {
    name: "list_automations",
    description: "List saved automations.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "run_automation",
    description: "Run a saved automation by name.",
    parameters: {
      type: "OBJECT",
      properties: { name: { type: "STRING" } },
      required: ["name"],
    },
  },
  {
    name: "delete_automation",
    description: "Delete a saved automation by name.",
    parameters: {
      type: "OBJECT",
      properties: { name: { type: "STRING" } },
      required: ["name"],
    },
  },
  {
    name: "check_calendar",
    description: "Check Boss's Google Calendar events for today.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "create_calendar_event",
    description: "Create a Google Calendar event for Boss.",
    parameters: {
      type: "OBJECT",
      properties: {
        summary: { type: "STRING" },
        startIso: { type: "STRING" },
        endIso: { type: "STRING" },
        description: { type: "STRING" },
      },
      required: ["summary", "startIso", "endIso"],
    },
  },
];

export async function executeAgentTool(
  name: string,
  args: Record<string, unknown>,
  ctx: AgentContext
): Promise<Record<string, unknown>> {
  try {
    switch (name) {
      case "update_plan": {
        const steps = Array.isArray(args.steps) ? (args.steps as AgentStep[]) : [];
        ctx.steps = steps;
        ctx.onSteps?.(steps);
        if (typeof args.focus === "string" && args.focus.trim()) {
          ctx.focus = args.focus.trim();
          ctx.onFocus?.(ctx.focus);
        }
        return { ok: true, count: steps.length };
      }

      case "save_memory": {
        const category = args.category as MemoryItem["category"];
        const content = String(args.content || "").trim();
        if (!content) return { error: "Memory content is empty" };
        ctx.newMemories.push({ category, content });
        return { ok: true, saved: `[${category}] ${content}` };
      }

      case "list_dir": {
        const out = await listWorkspaceDir(String(args.path || "."), ctx.workspacePath);
        return { output: out };
      }

      case "read_file": {
        const out = await readWorkspaceFile(
          String(args.path || ""),
          typeof args.startLine === "number" ? args.startLine : 1,
          typeof args.endLine === "number" ? args.endLine : undefined,
          ctx.workspacePath
        );
        return { output: out };
      }

      case "edit_file": {
        const out = await editWorkspaceFile(
          String(args.path || ""),
          String(args.target || ""),
          String(args.replacement ?? ""),
          ctx.workspacePath
        );
        return { ok: true, output: out };
      }

      case "create_file": {
        const resolved = resolveWorkspacePath(String(args.path || ""), ctx.workspacePath);
        const saved = await createDesktopFile(resolved, String(args.content ?? ""));
        return { ok: true, path: saved };
      }

      case "grep_search": {
        const out = await grepWorkspace(
          String(args.query || ""),
          typeof args.path === "string" ? args.path : ".",
          ctx.workspacePath
        );
        return { output: out };
      }

      case "run_shell": {
        const out = await runSafeShellCommand(String(args.command || ""), ctx.workspacePath);
        return { output: out };
      }

      case "web_search": {
        const results = await searchWeb(String(args.query || ""));
        for (const r of results) {
          if (!ctx.sources.some((s) => s.url === r.url)) {
            ctx.sources.push({ title: r.title, url: r.url });
          }
        }
        return { results };
      }

      case "crawl_url": {
        const page = await crawlUrl(String(args.url || ""));
        if (!ctx.sources.some((s) => s.url === page.url)) {
          ctx.sources.push({ title: page.title, url: page.url });
        }
        return { title: page.title, url: page.url, text: page.text.slice(0, 4500) };
      }

      case "open_browser": {
        const safe = isSafePublicUrl(String(args.url || ""));
        if (!safe) return { error: "URL is restricted or invalid" };
        ctx.openUrl = safe.toString();
        return { ok: true, opened: safe.toString() };
      }

      case "browser_agent": {
        const res = await runBrowserTask(String(args.task || ""));
        if (res.screenshotDataUrl) ctx.screenshotDataUrl = res.screenshotDataUrl;
        if (res.url && res.url !== "about:blank") {
          ctx.sources.push({ title: res.title || res.url, url: res.url });
        }
        return { summary: res.summary, url: res.url, title: res.title };
      }

      case "desktop_agent": {
        const res = await runDesktopAgent(String(args.task || ""));
        if (res.screenshotDataUrl) ctx.screenshotDataUrl = res.screenshotDataUrl;
        return { summary: res.summary };
      }

      case "see_screen": {
        const tracked = await trackDesktopScreen();
        ctx.screenshotDataUrl = tracked.dataUrl;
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
                  text: `Describe what is currently visible on Boss's desktop screen in 1-3 clear sentences. Visible OCR text: ${ocrSample || "(none)"}.`,
                },
                { inlineData: { mimeType: tracked.visionMimeType, data: tracked.visionBase64 } },
              ],
            },
          ],
          temperature: 0.3,
          maxOutputTokens: 200,
        });
        return {
          width: tracked.width,
          height: tracked.height,
          description: vision.text || "Screen captured.",
          ocrText: ocrSample || "(none)",
        };
      }

      case "open_app": {
        const bin = await launchDesktopApp(String(args.app || ""));
        return { ok: true, launched: bin };
      }

      case "close_app": {
        const res = await closeDesktopApp(String(args.app || ""));
        return { ok: true, ...res };
      }

      case "open_path": {
        const opened = await openPathOrUrl(String(args.target || ""));
        return { ok: true, opened };
      }

      case "system_control": {
        const msg = await controlSystemSetting(
          args.kind as "volume" | "brightness" | "media" | "lock",
          String(args.value || "")
        );
        return { ok: true, message: msg };
      }

      case "set_autostart": {
        const enabled = await setAutostartEnabled(Boolean(args.enabled));
        return { ok: true, enabled };
      }

      case "system_power": {
        const msg = scheduleSystemPower(args.action as "shutdown" | "restart" | "sleep");
        return { ok: true, message: msg };
      }

      case "desktop_input": {
        const msg = await runDesktopInput({
          type: args.action as DesktopInputAction["type"],
          text: typeof args.text === "string" ? args.text : undefined,
          key: typeof args.key === "string" ? args.key : undefined,
          x: typeof args.x === "number" ? args.x : undefined,
          y: typeof args.y === "number" ? args.y : undefined,
          direction: args.direction as "up" | "down" | undefined,
          amount: typeof args.amount === "number" ? args.amount : undefined,
        });
        return { ok: true, message: msg };
      }

      case "desktop_sequence": {
        const steps = Array.isArray(args.steps) ? (args.steps as DesktopInputAction[]) : [];
        const msg = await runDesktopSequence(steps);
        return { ok: true, message: msg };
      }

      case "create_automation": {
        const rule = await createAutomation({
          name: String(args.name || ""),
          kind: (args.kind as "shell" | "app") || "shell",
          command: String(args.command || ""),
          trigger: (args.trigger as "manual" | "startup" | "interval") || "manual",
          intervalMinutes: typeof args.intervalMinutes === "number" ? args.intervalMinutes : undefined,
        });
        return { ok: true, rule };
      }

      case "list_automations": {
        const rules = await loadAutomations();
        return { rules };
      }

      case "run_automation": {
        const rules = await loadAutomations();
        const q = String(args.name || "").toLowerCase();
        const match = rules.find((r) => r.name.toLowerCase().includes(q));
        if (!match) return { error: `No automation matching "${args.name}"` };
        const out = await runAutomationRule(match);
        return { ok: true, name: match.name, output: out };
      }

      case "delete_automation": {
        const removed = await deleteAutomationByName(String(args.name || ""));
        return removed ? { ok: true, removed: removed.name } : { error: "Automation not found" };
      }

      case "check_calendar": {
        const session = await getValidGoogleSession();
        if (!session) {
          ctx.needsGoogleAuth = true;
          return { error: "Google account not connected yet." };
        }
        const meetings = await fetchTodayMeetings(session.access_token, ctx.timeZone);
        return { meetings };
      }

      case "create_calendar_event": {
        const session = await getValidGoogleSession();
        const draft: CalendarEventDraft = {
          summary: String(args.summary || ""),
          startIso: String(args.startIso || ""),
          endIso: String(args.endIso || ""),
          description: typeof args.description === "string" ? args.description : undefined,
        };
        if (!session) {
          ctx.needsGoogleAuth = true;
          ctx.pendingEvent = draft;
          return { error: "Google account not connected yet." };
        }
        if (!hasCalendarWriteScope(session)) {
          ctx.needsCalendarWriteScope = true;
          ctx.pendingEvent = draft;
          return { error: "Calendar write scope not granted yet." };
        }
        await createCalendarEvent(session.access_token, draft, ctx.timeZone);
        return { ok: true, event: draft };
      }

      default:
        return { error: `Unknown tool: ${name}` };
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Tool execution failed" };
  }
}
