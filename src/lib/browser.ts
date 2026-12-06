import os from "os";
import path from "path";
import type { BrowserContext, Page } from "playwright";
import { callGemini } from "./gemini";

const g = globalThis as unknown as {
  __ultronContext?: BrowserContext;
  __ultronPage?: Page;
};

async function getPage(): Promise<Page> {
  if (g.__ultronPage && !g.__ultronPage.isClosed()) {
    return g.__ultronPage;
  }
  const { firefox } = await import("playwright");
  const hasDisplay = Boolean(process.env.WAYLAND_DISPLAY || process.env.DISPLAY);

  if (!g.__ultronContext) {
    const profileDir = path.join(os.homedir(), ".config", "ultron-firefox-profile");
    g.__ultronContext = await firefox.launchPersistentContext(profileDir, {
      headless: !hasDisplay,
      viewport: { width: 1280, height: 800 },
    });
    g.__ultronContext.on("close", () => {
      g.__ultronContext = undefined;
      g.__ultronPage = undefined;
    });
  }

  const pages = g.__ultronContext.pages();
  g.__ultronPage = pages.length > 0 ? pages[pages.length - 1] : await g.__ultronContext.newPage();

  // Follow newly opened tabs automatically (like target="_blank")
  g.__ultronContext.on("page", (newPage) => {
    g.__ultronPage = newPage;
  });

  return g.__ultronPage;
}

interface InteractiveEl {
  index: number;
  tag: string;
  label: string;
}

async function getPageSnapshot(page: Page): Promise<{
  elements: InteractiveEl[];
  pageText: string;
}> {
  return page.evaluate(() => {
    document.querySelectorAll("[data-ultron-idx]").forEach((el) => {
      el.removeAttribute("data-ultron-idx");
    });

    const nodes = Array.from(
      document.querySelectorAll(
        'a[href], button, input, textarea, select, [role="button"], [role="link"], [role="textbox"], [contenteditable="true"]'
      )
    );
    const elements: { index: number; tag: string; label: string }[] = [];
    let idx = 0;
    for (const el of nodes) {
      const rect = el.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) continue;
      if (rect.bottom < 0 || rect.top > window.innerHeight + 180) continue;
      el.setAttribute("data-ultron-idx", String(idx));
      const text =
        (el as HTMLElement).innerText ||
        el.getAttribute("aria-label") ||
        el.getAttribute("placeholder") ||
        el.getAttribute("title") ||
        (el as HTMLInputElement).value ||
        "";
      elements.push({
        index: idx,
        tag: el.tagName.toLowerCase(),
        label: text.replace(/\s+/g, " ").trim().slice(0, 75) || "(unlabeled)",
      });
      idx++;
      if (elements.length >= 50) break;
    }

    const pageText = (document.body?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 2000);
    return { elements, pageText };
  });
}

interface BrowserAction {
  action: "goto" | "click" | "click_text" | "type" | "press_key" | "scroll" | "back" | "done";
  url?: string;
  index?: number;
  text?: string;
  key?: string;
  pressEnter?: boolean;
  direction?: "up" | "down";
  summary?: string;
}

export async function runBrowserTask(task: string): Promise<{
  summary: string;
  url: string;
  title: string;
  screenshotDataUrl?: string;
}> {
  const page = await getPage();
  await page.bringToFront().catch(() => {});
  const history: string[] = [];

  for (let step = 0; step < 8; step++) {
    const activePage = g.__ultronPage && !g.__ultronPage.isClosed() ? g.__ultronPage : page;
    const currentUrl = activePage.url();
    const title = await activePage.title().catch(() => "");
    const { elements, pageText } =
      currentUrl === "about:blank"
        ? { elements: [], pageText: "" }
        : await getPageSnapshot(activePage).catch(() => ({ elements: [], pageText: "" }));
    const shotBuf = await activePage.screenshot({ type: "jpeg", quality: 65 }).catch(() => null);

    const elList =
      elements.length > 0
        ? elements.map((e) => `[${e.index}] <${e.tag}> ${e.label}`).join("\n")
        : "(empty page)";

    const prompt = `You are ULTRON's browser agent acting like a real human user.
Boss's goal: "${task}"
Current URL: ${currentUrl}
Current Title: ${title}
Previous steps: ${history.join(" -> ") || "None"}

Visible Page Text:
${pageText || "(none)"}

Visible Interactive Elements:
${elList}

Return STRICT JSON for ONE next action:
- { "action": "goto", "url": "https://..." }
- { "action": "click", "index": 0 }
- { "action": "click_text", "text": "visible button or link text" }
- { "action": "type", "index": 0, "text": "search query", "pressEnter": true }
- { "action": "press_key", "key": "Enter|Escape|Tab" }
- { "action": "scroll", "direction": "down|up" }
- { "action": "back" }
- { "action": "done", "summary": "crisp 1-3 sentence report to Boss" }`;

    const parts: ({ text: string } | { inlineData: { mimeType: string; data: string } })[] = [
      { text: prompt },
    ];
    if (shotBuf) {
      parts.push({ inlineData: { mimeType: "image/jpeg", data: shotBuf.toString("base64") } });
    }

    const { text } = await callGemini({
      contents: [{ role: "user", parts }],
      responseMimeType: "application/json",
      temperature: 0.2,
    });

    let act: BrowserAction;
    try {
      act = JSON.parse(text) as BrowserAction;
    } catch {
      act = { action: "done", summary: text || "Completed browser action, Boss." };
    }

    if (act.action === "done") {
      return {
        summary: act.summary || `Done on ${title || currentUrl}, Boss.`,
        url: activePage.url(),
        title: await activePage.title().catch(() => ""),
        screenshotDataUrl: shotBuf ? `data:image/jpeg;base64,${shotBuf.toString("base64")}` : undefined,
      };
    }

    try {
      if (act.action === "goto" && act.url) {
        const target = act.url.startsWith("http") ? act.url : `https://${act.url}`;
        await activePage.goto(target, { waitUntil: "domcontentloaded", timeout: 15_000 });
        history.push(`goto(${target})`);
      } else if (act.action === "click" && typeof act.index === "number") {
        const loc = activePage.locator(`[data-ultron-idx="${act.index}"]`).first();
        await loc.scrollIntoViewIfNeeded({ timeout: 3_000 }).catch(() => {});
        await loc.click({ timeout: 5_000 }).catch(() => loc.click({ force: true, timeout: 3_000 }));
        await activePage.waitForLoadState("domcontentloaded", { timeout: 5_000 }).catch(() => {});
        history.push(`click(${act.index})`);
      } else if (act.action === "click_text" && act.text) {
        const loc = activePage.getByText(act.text, { exact: false }).first();
        await loc.scrollIntoViewIfNeeded({ timeout: 3_000 }).catch(() => {});
        await loc.click({ timeout: 5_000 }).catch(() => loc.click({ force: true, timeout: 3_000 }));
        await activePage.waitForLoadState("domcontentloaded", { timeout: 5_000 }).catch(() => {});
        history.push(`click_text("${act.text}")`);
      } else if (act.action === "type" && typeof act.index === "number" && act.text !== undefined) {
        const loc = activePage.locator(`[data-ultron-idx="${act.index}"]`).first();
        await loc.scrollIntoViewIfNeeded({ timeout: 3_000 }).catch(() => {});
        await loc.click({ timeout: 3_000 }).catch(() => {});
        await loc.fill(act.text, { timeout: 5_000 }).catch(async () => {
          await activePage.keyboard.type(act.text!, { delay: 20 });
        });
        if (act.pressEnter) {
          await loc.press("Enter").catch(() => activePage.keyboard.press("Enter"));
          await activePage.waitForLoadState("domcontentloaded", { timeout: 5_000 }).catch(() => {});
        }
        history.push(`type(${act.index}, "${act.text}")`);
      } else if (act.action === "press_key" && act.key) {
        await activePage.keyboard.press(act.key);
        await activePage.waitForLoadState("domcontentloaded", { timeout: 4_000 }).catch(() => {});
        history.push(`press_key(${act.key})`);
      } else if (act.action === "scroll") {
        await activePage.mouse.wheel(0, act.direction === "up" ? -600 : 600);
        history.push(`scroll(${act.direction || "down"})`);
      } else if (act.action === "back") {
        await activePage.goBack({ waitUntil: "domcontentloaded", timeout: 5_000 }).catch(() => {});
        history.push("back");
      }
      await activePage.waitForTimeout(800);
    } catch (e) {
      history.push(`error(${e instanceof Error ? e.message.slice(0, 60) : "action failed"})`);
    }
  }

  const finalPage = g.__ultronPage && !g.__ultronPage.isClosed() ? g.__ultronPage : page;
  const finalShot = await finalPage.screenshot({ type: "jpeg", quality: 65 }).catch(() => null);
  return {
    summary: `Executed browser steps (${history.join(", ")}), Boss.`,
    url: finalPage.url(),
    title: await finalPage.title().catch(() => ""),
    screenshotDataUrl: finalShot ? `data:image/jpeg;base64,${finalShot.toString("base64")}` : undefined,
  };
}
