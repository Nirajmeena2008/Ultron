import fs from "fs/promises";
import os from "os";
import path from "path";
import { launchDesktopApp, runSafeShellCommand } from "./desktop";

export interface AutomationRule {
  id: string;
  name: string;
  kind: "shell" | "app";
  command: string;
  trigger: "manual" | "startup" | "interval";
  intervalMinutes?: number;
  enabled: boolean;
  createdAt: string;
  lastRun?: string;
}

const AUTO_FILE = path.join(os.homedir(), ".config", "ultron-automations.json");

export async function loadAutomations(): Promise<AutomationRule[]> {
  try {
    const raw = await fs.readFile(AUTO_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveAutomations(rules: AutomationRule[]): Promise<void> {
  await fs.mkdir(path.dirname(AUTO_FILE), { recursive: true });
  await fs.writeFile(AUTO_FILE, JSON.stringify(rules, null, 2), "utf8");
}

export async function createAutomation(input: {
  name: string;
  kind: "shell" | "app";
  command: string;
  trigger?: "manual" | "startup" | "interval";
  intervalMinutes?: number;
}): Promise<AutomationRule> {
  const rules = await loadAutomations();
  const rule: AutomationRule = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: input.name.trim(),
    kind: input.kind,
    command: input.command.trim(),
    trigger: input.trigger || "manual",
    intervalMinutes: input.intervalMinutes,
    enabled: true,
    createdAt: new Date().toISOString(),
  };
  rules.unshift(rule);
  await saveAutomations(rules);
  return rule;
}

export async function deleteAutomationByName(nameQuery: string): Promise<AutomationRule | null> {
  const rules = await loadAutomations();
  const q = nameQuery.trim().toLowerCase();
  const idx = rules.findIndex(
    (r) => r.id === nameQuery || r.name.toLowerCase().includes(q)
  );
  if (idx < 0) return null;
  const [removed] = rules.splice(idx, 1);
  await saveAutomations(rules);
  return removed;
}

export async function runAutomationRule(rule: AutomationRule): Promise<string> {
  let out = "";
  if (rule.kind === "app") {
    const bin = await launchDesktopApp(rule.command);
    out = `Launched ${bin}`;
  } else {
    out = await runSafeShellCommand(rule.command);
  }
  const rules = await loadAutomations();
  const updated = rules.map((r) =>
    r.id === rule.id ? { ...r, lastRun: new Date().toISOString() } : r
  );
  await saveAutomations(updated);
  return out;
}
