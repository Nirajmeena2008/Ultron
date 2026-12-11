import { NextRequest, NextResponse } from "next/server";
import { isAutostartEnabled, setAutostartEnabled } from "@/lib/autostart";

export async function GET() {
  try {
    const enabled = await isAutostartEnabled();
    return NextResponse.json({ enabled });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to read autostart status" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { enabled?: boolean };
    if (typeof body.enabled !== "boolean") {
      return NextResponse.json({ error: "enabled boolean is required" }, { status: 400 });
    }
    const enabled = await setAutostartEnabled(body.enabled);
    return NextResponse.json({ enabled });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update autostart" },
      { status: 500 }
    );
  }
}
