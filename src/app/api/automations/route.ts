import { NextRequest, NextResponse } from "next/server";
import {
  createAutomation,
  deleteAutomationByName,
  loadAutomations,
  runAutomationRule,
} from "@/lib/automations";

export async function GET(req: NextRequest) {
  const runStartup = req.nextUrl.searchParams.get("runStartup") === "1";
  const rules = await loadAutomations();
  if (runStartup) {
    const startupRules = rules.filter((r) => r.enabled && r.trigger === "startup");
    for (const r of startupRules) {
      await runAutomationRule(r).catch(() => {});
    }
  }
  return NextResponse.json({ automations: await loadAutomations() });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (body.action === "run" && body.name) {
      const rules = await loadAutomations();
      const match = rules.find(
        (r) => r.id === body.name || r.name.toLowerCase().includes(String(body.name).toLowerCase())
      );
      if (!match) return NextResponse.json({ error: "Automation not found" }, { status: 404 });
      const output = await runAutomationRule(match);
      return NextResponse.json({ ok: true, output });
    }
    if (body.action === "delete" && body.name) {
      const removed = await deleteAutomationByName(String(body.name));
      if (!removed) return NextResponse.json({ error: "Automation not found" }, { status: 404 });
      return NextResponse.json({ ok: true, removed });
    }
    const created = await createAutomation(body);
    return NextResponse.json({ ok: true, automation: created });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Automation error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
