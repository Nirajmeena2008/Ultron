import { callGemini } from "./gemini";
import {
  captureDesktopScreen,
  launchDesktopApp,
  runDesktopInput,
  trackDesktopScreen,
} from "./desktop";

interface DesktopAgentAction {
  action:
    | "click_element"
    | "double_click_element"
    | "right_click_element"
    | "click"
    | "double_click"
    | "right_click"
    | "move_mouse"
    | "type_text"
    | "press_key"
    | "scroll"
    | "open_app"
    | "wait"
    | "done";
  elementId?: number;
  nx?: number; // normalized 0..1000 horizontal coordinate
  ny?: number; // normalized 0..1000 vertical coordinate
  text?: string;
  key?: string;
  app?: string;
  direction?: "up" | "down";
  amount?: number;
  finishAfterAction?: boolean;
  summary?: string;
}

/**
 * Ace-style Perceive -> Think -> Act -> Verify desktop Computer-Use Agent loop
 * backed by an OCR bounding-box screen tracker for exact button/text coordinates.
 */
export async function runDesktopAgent(task: string): Promise<{
  summary: string;
  screenshotDataUrl: string;
  steps: string[];
}> {
  const history: string[] = [];
  let lastShot = await trackDesktopScreen();

  for (let step = 0; step < 12; step++) {
    const trackerList =
      lastShot.elements.length > 0
        ? lastShot.elements
            .map((el) => `[${el.id}] "${el.text}" @(${el.x},${el.y})`)
            .join("\n")
        : "(no OCR text detected; use normalized nx,ny coordinates)";

    const prompt = `You are ULTRON's Ace-style Computer-Use Agent operating Boss's Linux KDE desktop (${lastShot.width}x${lastShot.height}).
Task: "${task}"
Previous steps: ${history.length > 0 ? history.join(" -> ") : "none"}

Tracked UI text & buttons on screen (exact pixel centers):
${trackerList}

Inspect BOTH the attached screenshot and the tracked UI element list above.
- If the target button/text appears in the tracked list (e.g. "Skip", "Skip Ad", "Search", "Close", a video title), prefer "click_element" with its exact "elementId" for pixel-accurate clicking.
- If the target is an icon without text, use "click" with normalized screen coordinates (nx: 0..1000, ny: 0..1000).
- In YouTube / browsers / media apps, you can also use fast keyboard shortcuts when appropriate ("/" focuses YouTube search, "ctrl+l" focuses browser address bar, "space" or "k" toggles play/pause, "f" fullscreen, "m" mute, "shift+n" next video, "alt+left" back).
- If this single action completes the user's entire request (e.g. clicking Skip Ad, pausing, scrolling), set "finishAfterAction": true and a short "summary".
Return STRICT JSON:
{ "action": "click_element"|"double_click_element"|"right_click_element"|"click"|"double_click"|"right_click"|"move_mouse"|"type_text"|"press_key"|"scroll"|"open_app"|"wait"|"done", "elementId": 0, "nx": 0-1000, "ny": 0-1000, "text": "...", "key": "ctrl+l|enter|alt+tab|shift+n", "app": "firefox|terminal|files|settings", "direction": "up|down", "amount": 4, "finishAfterAction": true|false, "summary": "short natural summary for Boss when done" }`;

    const { text } = await callGemini({
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt },
            { inlineData: { mimeType: lastShot.visionMimeType, data: lastShot.visionBase64 } },
          ],
        },
      ],
      responseMimeType: "application/json",
      temperature: 0.15,
    });

    let act: DesktopAgentAction;
    try {
      act = JSON.parse(text) as DesktopAgentAction;
    } catch {
      act = { action: "done", summary: text || "Done, Boss." };
    }

    if (act.action === "done") {
      return {
        summary: act.summary || "Done on your screen, Boss.",
        screenshotDataUrl: lastShot.dataUrl,
        steps: history,
      };
    }

    const trackedEl =
      typeof act.elementId === "number"
        ? lastShot.elements.find((e) => e.id === act.elementId)
        : undefined;

    if (
      trackedEl &&
      (act.action === "click_element" ||
        act.action === "double_click_element" ||
        act.action === "right_click_element")
    ) {
      const mouseType =
        act.action === "double_click_element"
          ? "double_click"
          : act.action === "right_click_element"
            ? "right_click"
            : "click";
      await runDesktopInput(
        { type: mouseType, x: trackedEl.x, y: trackedEl.y },
        { width: lastShot.width, height: lastShot.height }
      );
      history.push(`${mouseType}("${trackedEl.text}"@${trackedEl.x},${trackedEl.y})`);
    } else if (act.action === "open_app" && act.app) {
      const launched = await launchDesktopApp(act.app);
      history.push(`open_app(${launched})`);
      await new Promise((r) => setTimeout(r, 900));
    } else if (act.action === "wait") {
      history.push("wait");
      await new Promise((r) => setTimeout(r, 700));
    } else if (
      (act.action === "click" ||
        act.action === "double_click" ||
        act.action === "right_click" ||
        act.action === "move_mouse") &&
      typeof act.nx === "number" &&
      typeof act.ny === "number"
    ) {
      const px = Math.round((Math.max(0, Math.min(1000, act.nx)) / 1000) * lastShot.width);
      const py = Math.round((Math.max(0, Math.min(1000, act.ny)) / 1000) * lastShot.height);
      await runDesktopInput(
        { type: act.action, x: px, y: py },
        { width: lastShot.width, height: lastShot.height }
      );
      history.push(`${act.action}(${px},${py})`);
    } else if (act.action === "type_text" && act.text) {
      await runDesktopInput({ type: "type_text", text: act.text });
      history.push(`type_text(${act.text.slice(0, 24)})`);
    } else if (act.action === "press_key" && act.key) {
      await runDesktopInput({ type: "press_key", key: act.key });
      history.push(`press_key(${act.key})`);
    } else if (act.action === "scroll") {
      await runDesktopInput({
        type: "scroll",
        direction: act.direction || "down",
        amount: act.amount ?? 4,
      });
      history.push(`scroll(${act.direction || "down"})`);
    } else {
      break;
    }

    if (act.finishAfterAction) {
      await new Promise((r) => setTimeout(r, 250));
      const finalDataUrl = await captureDesktopScreen().catch(() => lastShot.dataUrl);
      return {
        summary: act.summary || "Done, Boss.",
        screenshotDataUrl: finalDataUrl,
        steps: history,
      };
    }

    await new Promise((r) => setTimeout(r, act.action === "press_key" ? 450 : 250));
    lastShot = await trackDesktopScreen();
  }

  return {
    summary:
      history.length > 0
        ? `Done, Boss — I handled that on your screen.`
        : "I couldn't find that target on your screen, Boss.",
    screenshotDataUrl: lastShot.dataUrl,
    steps: history,
  };
}
