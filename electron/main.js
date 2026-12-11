/* eslint-disable @typescript-eslint/no-require-imports */
const { app, BrowserWindow, Menu, Tray, globalShortcut, nativeImage, session, shell } = require("electron");
const { spawn, execSync } = require("child_process");
const http = require("http");
const net = require("net");
const path = require("path");

// Allow spoken startup greeting without requiring a user click first
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

const isDev = process.env.ULTRON_DEV === "1";
const isStartup = process.argv.includes("--startup");
const ROOT = path.resolve(__dirname, "..");

let serverProc = null;
let mainWin = null;
let tray = null;
let isQuitting = false;

function findFreePort(preferred = 3005) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", () => {
      const s2 = net.createServer();
      s2.listen(0, "127.0.0.1", () => {
        const { port } = s2.address();
        s2.close(() => resolve(port));
      });
    });
    srv.listen(preferred, "127.0.0.1", () => {
      srv.close(() => resolve(preferred));
    });
  });
}

function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const ping = () => {
      http
        .get(url, (res) => {
          res.resume();
          resolve();
        })
        .on("error", () => {
          if (Date.now() - start > timeoutMs) {
            reject(new Error("Timed out waiting for ULTRON server"));
          } else {
            setTimeout(ping, 250);
          }
        });
    };
    ping();
  });
}

async function startNextServer(port) {
  const nextBin = path.join(ROOT, "node_modules", ".bin", "next");
  const args = isDev ? ["dev", "-p", String(port)] : ["start", "-p", String(port)];
  serverProc = spawn(nextBin, args, {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: "inherit",
  });
  await waitForServer(`http://127.0.0.1:${port}`);
}

async function createWindow() {
  const port = await findFreePort(3005);
  const url = `http://127.0.0.1:${port}`;
  await startNextServer(port);

  // Grant microphone access for ULTRON voice & Meeting Mode
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === "media" || permission === "clipboard-read");
  });

  mainWin = new BrowserWindow({
    width: 1120,
    height: 820,
    minWidth: 420,
    minHeight: 640,
    title: "ULTRON",
    backgroundColor: "#000000",
    icon: path.join(ROOT, "public", "icon-512.png"),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWin.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (/^https?:\/\//i.test(targetUrl)) {
      const child = spawn("firefox", [targetUrl], { detached: true, stdio: "ignore" });
      child.on("error", () => shell.openExternal(targetUrl));
      child.unref();
    } else {
      shell.openExternal(targetUrl);
    }
    return { action: "deny" };
  });

  await mainWin.loadURL(isStartup ? `${url}/?startup=1` : url);

  // Minimize to background tray instead of quitting when window is closed
  mainWin.on("close", (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWin.hide();
    }
  });

  const trayIcon = nativeImage.createFromPath(path.join(ROOT, "public", "icon-192.png")).resize({
    width: 24,
    height: 24,
  });
  tray = new Tray(trayIcon);
  tray.setToolTip("ULTRON — Running in Background");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: "Show ULTRON",
        click: () => {
          mainWin.show();
          mainWin.focus();
        },
      },
      {
        label: "Quit ULTRON",
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ])
  );
  tray.on("click", () => {
    if (mainWin.isVisible()) mainWin.hide();
    else {
      mainWin.show();
      mainWin.focus();
    }
  });

  globalShortcut.register("CommandOrControl+Space", () => {
    if (!mainWin || mainWin.isDestroyed()) return;
    if (mainWin.isMinimized()) mainWin.restore();
    mainWin.show();
    mainWin.focus();
    mainWin.webContents.executeJavaScript(
      'window.dispatchEvent(new CustomEvent("ultron-toggle-mic"))'
    ).catch(() => {});
  });
}

function ensureEchoCancelSource() {
  try {
    const sources = execSync("pactl list short sources", { encoding: "utf8", timeout: 1500 });
    if (!sources.includes("ultron_aec_source")) {
      const defSink = execSync("pactl get-default-sink", { encoding: "utf8", timeout: 1500 }).trim();
      const defSrc = execSync("pactl get-default-source", { encoding: "utf8", timeout: 1500 }).trim();
      const masterArgs = defSink && defSrc ? ` sink_master=${defSink} source_master=${defSrc}` : "";
      execSync(
        `pactl load-module module-echo-cancel aec_method=webrtc source_name=ultron_aec_source sink_name=ultron_aec_sink${masterArgs}`,
        { encoding: "utf8", timeout: 2000 }
      );
    }
  } catch {
    // Non-fatal: fall back to browser AEC if PipeWire module is unavailable
  }
}

app.whenReady().then(() => {
  ensureEchoCancelSource();
  return createWindow();
}).catch((err) => {
  console.error("ULTRON Desktop launch error:", err);
  app.quit();
});

for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => {
    isQuitting = true;
    app.quit();
  });
}

app.on("before-quit", () => {
  isQuitting = true;
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  if (serverProc && !serverProc.killed) {
    serverProc.kill("SIGTERM");
  }
});

app.on("window-all-closed", () => {
  if (isQuitting) app.quit();
});
