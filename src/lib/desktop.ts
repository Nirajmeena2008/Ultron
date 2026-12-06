import { execFile, spawn } from "child_process";
import fsSync from "fs";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

const APP_ALIASES: Record<string, string> = {
  firefox: "firefox",
  browser: "firefox",
  terminal: "konsole",
  konsole: "konsole",
  files: "dolphin",
  dolphin: "dolphin",
  vscode: "code",
  "vs code": "code",
  code: "code",
  editor: "kate",
  kate: "kate",
  spotify: "spotify",
  discord: "discord",
  vlc: "vlc",
  obsidian: "obsidian",
  settings: "systemsettings",
  calculator: "kcalc",
};

function desktopEnv(): NodeJS.ProcessEnv {
  const uid = typeof process.getuid === "function" ? process.getuid() : 1000;
  let wayland = process.env.WAYLAND_DISPLAY || "";
  if (!wayland) {
    for (const sock of ["wayland-1", "wayland-0"]) {
      if (fsSync.existsSync(`/run/user/${uid}/${sock}`)) {
        wayland = sock;
        break;
      }
    }
  }
  let display = process.env.DISPLAY || "";
  if (!display) {
    for (const x of ["1", "0"]) {
      if (fsSync.existsSync(`/tmp/.X11-unix/X${x}`)) {
        display = `:${x}`;
        break;
      }
    }
  }
  return {
    ...process.env,
    DISPLAY: display || ":0",
    WAYLAND_DISPLAY: wayland || "wayland-1",
    XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR || `/run/user/${uid}`,
  };
}

export async function createDesktopFile(filePath: string, content: string): Promise<string> {
  const expanded = filePath.startsWith("~/")
    ? path.join(os.homedir(), filePath.slice(2))
    : path.isAbsolute(filePath)
      ? filePath
      : path.join(os.homedir(), filePath);
  await fs.mkdir(path.dirname(expanded), { recursive: true });
  await fs.writeFile(expanded, content, "utf8");
  return expanded;
}

export async function captureDesktopScreenWithSize(): Promise<{
  dataUrl: string;
  base64: string;
  width: number;
  height: number;
}> {
  const outPath = "/tmp/ultron-screen.png";
  await execFileAsync("spectacle", ["-b", "-n", "-o", outPath], {
    timeout: 8_000,
    env: desktopEnv(),
  });
  const buf = await fs.readFile(outPath);
  const width = buf.length >= 24 ? buf.readUInt32BE(16) : 1920;
  const height = buf.length >= 24 ? buf.readUInt32BE(20) : 1080;
  const base64 = buf.toString("base64");
  return { dataUrl: `data:image/png;base64,${base64}`, base64, width, height };
}

export interface TrackedScreenElement {
  id: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export async function trackDesktopScreen(): Promise<{
  dataUrl: string;
  base64: string;
  visionBase64: string;
  visionMimeType: "image/jpeg" | "image/png";
  width: number;
  height: number;
  elements: TrackedScreenElement[];
}> {
  const shot = await captureDesktopScreenWithSize();
  const elements: TrackedScreenElement[] = [];
  let visionBase64 = shot.base64;
  let visionMimeType: "image/jpeg" | "image/png" = "image/png";

  const ocrPromise = execFileAsync(
    "tesseract",
    ["/tmp/ultron-screen.png", "stdout", "--psm", "11", "tsv"],
    { timeout: 6_000, env: desktopEnv(), maxBuffer: 4 * 1024 * 1024 }
  ).catch(() => null);

  const jpegPromise = execFileAsync(
    "python3",
    [
      "-c",
      "from PIL import Image; im=Image.open('/tmp/ultron-screen.png').convert('RGB'); im.thumbnail((1280,720)); im.save('/tmp/ultron-vision.jpg','JPEG',quality=72)",
    ],
    { timeout: 3_000, env: desktopEnv() }
  )
    .then(() => fs.readFile("/tmp/ultron-vision.jpg"))
    .catch(() => null);

  const [ocrRes, jpegBuf] = await Promise.all([ocrPromise, jpegPromise]);

  if (jpegBuf && jpegBuf.length > 0) {
    visionBase64 = jpegBuf.toString("base64");
    visionMimeType = "image/jpeg";
  }

  if (ocrRes?.stdout) {
    const lines = ocrRes.stdout.split(/\r?\n/).slice(1);
    const groups = new Map<
      string,
      { words: string[]; left: number; top: number; right: number; bottom: number }
    >();

    for (const line of lines) {
      const cols = line.split("\t");
      if (cols.length < 12) continue;
      const level = Number(cols[0]);
      const conf = Number(cols[10]);
      const word = cols[11]?.trim();
      if (level !== 5 || !word || conf < 25) continue;

      const left = Number(cols[6]);
      const top = Number(cols[7]);
      const w = Number(cols[8]);
      const h = Number(cols[9]);
      if (!Number.isFinite(left) || !Number.isFinite(top) || w <= 0 || h <= 0) continue;

      const key = `${cols[2]}:${cols[3]}:${cols[4]}`;
      const existing = groups.get(key);
      if (!existing) {
        groups.set(key, { words: [word], left, top, right: left + w, bottom: top + h });
      } else {
        existing.words.push(word);
        existing.left = Math.min(existing.left, left);
        existing.top = Math.min(existing.top, top);
        existing.right = Math.max(existing.right, left + w);
        existing.bottom = Math.max(existing.bottom, top + h);
      }
    }

    for (const g of groups.values()) {
      const text = g.words.join(" ").trim();
      if (text.length < 2) continue;
      const width = g.right - g.left;
      const height = g.bottom - g.top;
      elements.push({
        id: elements.length,
        text: text.slice(0, 60),
        x: Math.round(g.left + width / 2),
        y: Math.round(g.top + height / 2),
        width,
        height,
      });
      if (elements.length >= 90) break;
    }
  }

  return { ...shot, visionBase64, visionMimeType, elements };
}

export async function captureDesktopScreen(): Promise<string> {
  return (await captureDesktopScreenWithSize()).dataUrl;
}

export async function launchDesktopApp(appQuery: string): Promise<string> {
  const key = appQuery.trim().toLowerCase();
  const candidate = APP_ALIASES[key] || key.replace(/[^a-z0-9._-]/g, "");
  if (!candidate) throw new Error(`Invalid app name: ${appQuery}`);

  const child = spawn(/*turbopackIgnore: true*/ candidate, [], {
    detached: true,
    stdio: "ignore",
    env: desktopEnv(),
  });
  child.unref();
  return candidate;
}

export async function closeDesktopApp(appQuery: string): Promise<{ closed: string; selfQuit: boolean }> {
  const key = appQuery.trim().toLowerCase();
  if (key === "ultron" || key === "yourself" || key === "self" || key === "this app") {
    // Allow HTTP response + goodbye TTS to flush before terminating Electron parent + server
    setTimeout(() => {
      try {
        process.kill(process.ppid, "SIGTERM");
      } catch {}
      process.exit(0);
    }, 1800);
    return { closed: "ULTRON", selfQuit: true };
  }

  const candidate = APP_ALIASES[key] || key.replace(/[^a-z0-9._-]/g, "");
  if (!candidate) throw new Error(`Invalid app name: ${appQuery}`);

  try {
    await execFileAsync("pkill", ["-i", "-x", candidate], { env: desktopEnv() });
  } catch {
    await execFileAsync("pkill", ["-i", "-f", candidate], { env: desktopEnv() });
  }
  return { closed: candidate, selfQuit: false };
}

export async function openPathOrUrl(target: string): Promise<string> {
  const expanded = target.startsWith("~/")
    ? path.join(os.homedir(), target.slice(2))
    : target;
  const child = spawn("xdg-open", [expanded], {
    detached: true,
    stdio: "ignore",
    env: desktopEnv(),
  });
  child.unref();
  return expanded;
}

export async function controlSystemSetting(
  kind: "volume" | "brightness" | "media" | "lock",
  value: string
): Promise<string> {
  const env = desktopEnv();
  const v = value.trim().toLowerCase();

  if (kind === "volume") {
    if (v === "mute") {
      await execFileAsync("pactl", ["set-sink-mute", "@DEFAULT_SINK@", "1"], { env });
      return "Audio muted, Boss.";
    }
    if (v === "unmute") {
      await execFileAsync("pactl", ["set-sink-mute", "@DEFAULT_SINK@", "0"], { env });
      return "Audio unmuted, Boss.";
    }
    if (v === "up") {
      await execFileAsync("pactl", ["set-sink-volume", "@DEFAULT_SINK@", "+10%"], { env });
      return "Volume increased by 10%, Boss.";
    }
    if (v === "down") {
      await execFileAsync("pactl", ["set-sink-volume", "@DEFAULT_SINK@", "-10%"], { env });
      return "Volume decreased by 10%, Boss.";
    }
    const pct = Math.max(0, Math.min(100, parseInt(v, 10) || 50));
    await execFileAsync("pactl", ["set-sink-volume", "@DEFAULT_SINK@", `${pct}%`], { env });
    return `Volume set to ${pct}%, Boss.`;
  }

  if (kind === "brightness") {
    if (v === "up") {
      await execFileAsync("brightnessctl", ["set", "+10%"], { env });
      return "Brightness increased by 10%, Boss.";
    }
    if (v === "down") {
      await execFileAsync("brightnessctl", ["set", "10%-"], { env });
      return "Brightness decreased by 10%, Boss.";
    }
    const pct = Math.max(5, Math.min(100, parseInt(v, 10) || 60));
    await execFileAsync("brightnessctl", ["set", `${pct}%`], { env });
    return `Brightness set to ${pct}%, Boss.`;
  }

  if (kind === "media") {
    const method =
      v === "next"
        ? "Next"
        : v === "previous" || v === "prev"
          ? "Previous"
          : v === "stop"
            ? "Stop"
            : "PlayPause";
    const { stdout } = await execFileAsync("qdbus6", [], { env }).catch(() => ({ stdout: "" }));
    const players = stdout
      .split("\n")
      .map((s) => s.trim())
      .filter((s) => s.startsWith("org.mpris.MediaPlayer2."));
    if (players.length === 0) {
      return "No active media player found, Boss.";
    }
    for (const p of players) {
      await execFileAsync(
        "qdbus6",
        [p, "/org/mpris/MediaPlayer2", `org.mpris.MediaPlayer2.Player.${method}`],
        { env }
      ).catch(() => {});
    }
    return `Media ${method} executed, Boss.`;
  }

  if (kind === "lock") {
    await execFileAsync("loginctl", ["lock-session"], { env });
    return "Screen locked, Boss.";
  }

  return "System command executed, Boss.";
}

export function scheduleSystemPower(action: "shutdown" | "restart" | "sleep"): string {
  const env = desktopEnv();
  const cmd =
    action === "restart" ? "reboot" : action === "sleep" ? "suspend" : "poweroff";

  setTimeout(() => {
    execFileAsync("systemctl", [cmd], { env }).catch(() => {
      if (action === "shutdown") {
        execFileAsync("qdbus6", ["org.kde.Shutdown", "/Shutdown", "logoutAndShutdown"], { env }).catch(() => {});
      } else if (action === "restart") {
        execFileAsync("qdbus6", ["org.kde.Shutdown", "/Shutdown", "logoutAndReboot"], { env }).catch(() => {});
      }
    });
  }, 2500);

  if (action === "restart") return "Restarting your PC in 3 seconds, Boss.";
  if (action === "sleep") return "Putting your PC to sleep in 3 seconds, Boss.";
  return "Shutting down your PC in 3 seconds, Boss.";
}

export interface DesktopInputAction {
  type: "type_text" | "press_key" | "click" | "double_click" | "right_click" | "move_mouse" | "scroll";
  text?: string;
  key?: string;
  x?: number;
  y?: number;
  direction?: "up" | "down";
  amount?: number;
}

const gInput = globalThis as unknown as {
  __ultronInputProc?: ReturnType<typeof spawn>;
  __ultronInputQueue?: Promise<void>;
};

function getUinputDaemon() {
  if (gInput.__ultronInputProc && !gInput.__ultronInputProc.killed && gInput.__ultronInputProc.exitCode === null) {
    return gInput.__ultronInputProc;
  }
  const scriptPath = path.join(process.cwd(), "scripts", "uinput_ctl.py");
  const proc = spawn("python3", [scriptPath, "--daemon"], {
    env: desktopEnv(),
    stdio: ["pipe", "pipe", "pipe"],
  });
  proc.on("exit", () => {
    if (gInput.__ultronInputProc === proc) gInput.__ultronInputProc = undefined;
  });
  gInput.__ultronInputProc = proc;
  return proc;
}

function runUinput(payload: Record<string, unknown>): Promise<void> {
  const execOne = () =>
    new Promise<void>((resolve, reject) => {
      const proc = getUinputDaemon();
      const onData = (chunk: Buffer) => {
        const msg = chunk.toString().trim();
        if (!msg) return;
        cleanup();
        if (msg.startsWith("ERR:")) reject(new Error(msg.slice(4)));
        else resolve();
      };
      const onErr = (err: Error) => {
        cleanup();
        reject(err);
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("Desktop input timed out"));
      }, 6000);
      const cleanup = () => {
        clearTimeout(timer);
        proc.stdout?.off("data", onData);
        proc.off("error", onErr);
      };
      proc.stdout?.on("data", onData);
      proc.on("error", onErr);
      proc.stdin?.write(`${JSON.stringify(payload)}\n`);
    });

  const next = (gInput.__ultronInputQueue ?? Promise.resolve()).then(execOne, execOne);
  gInput.__ultronInputQueue = next.catch(() => {});
  return next;
}

export async function runDesktopInput(
  action: DesktopInputAction,
  screenSize?: { width: number; height: number }
): Promise<string> {
  const sizeFields = screenSize
    ? { screenWidth: screenSize.width, screenHeight: screenSize.height }
    : {};
  if (action.type === "type_text" && action.text) {
    await runUinput({ type: "type_text", text: action.text });
    return `Typed "${action.text.slice(0, 40)}", Boss.`;
  }
  if (action.type === "press_key" && action.key) {
    await runUinput({ type: "press_key", key: action.key });
    return `Pressed ${action.key}, Boss.`;
  }
  if (action.type === "move_mouse" && typeof action.x === "number" && typeof action.y === "number") {
    await runUinput({ type: "move_mouse", x: action.x, y: action.y, ...sizeFields });
    return `Moved mouse to (${Math.round(action.x)}, ${Math.round(action.y)}), Boss.`;
  }
  if (action.type === "click" && typeof action.x === "number" && typeof action.y === "number") {
    await runUinput({ type: "click", x: action.x, y: action.y, ...sizeFields });
    return `Clicked at (${Math.round(action.x)}, ${Math.round(action.y)}), Boss.`;
  }
  if (action.type === "double_click" && typeof action.x === "number" && typeof action.y === "number") {
    await runUinput({ type: "double_click", x: action.x, y: action.y, ...sizeFields });
    return `Double-clicked at (${Math.round(action.x)}, ${Math.round(action.y)}), Boss.`;
  }
  if (action.type === "right_click" && typeof action.x === "number" && typeof action.y === "number") {
    await runUinput({ type: "right_click", x: action.x, y: action.y, ...sizeFields });
    return `Right-clicked at (${Math.round(action.x)}, ${Math.round(action.y)}), Boss.`;
  }
  if (action.type === "scroll") {
    await runUinput({
      type: "scroll",
      direction: action.direction || "down",
      amount: action.amount ?? 4,
    });
    return `Scrolled ${action.direction || "down"}, Boss.`;
  }
  throw new Error("Invalid desktop input parameters.");
}

export async function runDesktopSequence(steps: DesktopInputAction[]): Promise<string> {
  const results: string[] = [];
  for (const step of steps.slice(0, 10)) {
    results.push(await runDesktopInput(step));
    await new Promise((r) => setTimeout(r, 120));
  }
  return `Executed ${results.length} input step${results.length === 1 ? "" : "s"}, Boss.`;
}

export async function runSafeShellCommand(command: string): Promise<string> {
  const trimmed = command.trim();
  const blocked = /\b(rm\s+-rf\s+\/|mkfs|dd\s+if=|:\(\)\{|shutdown|reboot|poweroff)\b/i;
  if (!trimmed || blocked.test(trimmed)) {
    throw new Error("Command blocked for safety.");
  }
  const { stdout, stderr } = await execFileAsync("bash", ["-lc", trimmed], {
    timeout: 10_000,
    cwd: os.homedir(),
    env: desktopEnv(),
    maxBuffer: 256 * 1024,
  });
  return (stdout || stderr || "(completed with no output)").trim().slice(0, 2500);
}
