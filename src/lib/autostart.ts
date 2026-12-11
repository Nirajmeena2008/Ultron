import fs from "fs/promises";
import os from "os";
import path from "path";

export function getAutostartFilePath(homeDir = os.homedir()): string {
  return path.join(homeDir, ".config", "autostart", "ultron.desktop");
}

export async function isAutostartEnabled(homeDir = os.homedir()): Promise<boolean> {
  try {
    const content = await fs.readFile(getAutostartFilePath(homeDir), "utf8");
    return !/X-GNOME-Autostart-enabled\s*=\s*false/i.test(content);
  } catch {
    return false;
  }
}

export async function setAutostartEnabled(
  enabled: boolean,
  homeDir = os.homedir(),
  projectRoot = process.cwd()
): Promise<boolean> {
  const filePath = getAutostartFilePath(homeDir);
  if (!enabled) {
    await fs.rm(filePath, { force: true });
    return false;
  }

  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const execPath = path.join(projectRoot, "ultron");
  const iconPath = path.join(projectRoot, "public", "icon-512.png");
  const desktopEntry = `[Desktop Entry]
Name=ULTRON
Comment=Personal Voice AI Assistant (Startup)
Exec=${execPath} --startup
Icon=${iconPath}
Terminal=false
Type=Application
Categories=Utility;ArtificialIntelligence;
X-GNOME-Autostart-enabled=true
`;
  await fs.writeFile(filePath, desktopEntry, "utf8");
  return true;
}
