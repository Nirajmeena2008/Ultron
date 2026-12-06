"use client";

import { useEffect, useState } from "react";
import { loadWatchlist } from "@/lib/memory";
import type { MemoryItem } from "@/lib/types";

interface BriefModalProps {
  open: boolean;
  onClose: () => void;
  memories: MemoryItem[];
  onSpeak?: (text: string) => void;
}

export function BriefModal({ open, onClose, memories, onSpeak }: BriefModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<{
    brief: string;
    disclaimer: string;
    groundingSources?: { title: string; uri: string }[];
  } | null>(null);

  async function runBrief() {
    setLoading(true);
    setError("");
    try {
      const watchlist = loadWatchlist();
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const res = await fetch("/api/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ watchlist, timeZone, memories: memories.slice(0, 10) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to generate brief");
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Brief error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open && !data && !loading) {
      Promise.resolve().then(() => runBrief());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl bg-zinc-950 border border-cyan-400/40 shadow-[0_0_50px_rgba(0,240,255,0.18)] p-5 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white tracking-wide">MORNING BRIEF</h2>
            <p className="text-xs text-cyan-300 font-mono">
              {data?.disclaimer || "General info, not investment advice"}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={runBrief}
              disabled={loading}
              className="text-xs font-mono px-2.5 py-1 rounded border border-cyan-400/40 text-cyan-300 hover:bg-cyan-400/10 disabled:opacity-40"
            >
              {loading ? "LOADING..." : "REFRESH"}
            </button>
            <button
              onClick={onClose}
              className="text-xs font-mono px-2.5 py-1 rounded border border-zinc-700 text-zinc-300 hover:border-[#ff3046]"
            >
              CLOSE
            </button>
          </div>
        </div>

        {loading && (
          <div className="py-10 text-center text-sm font-mono text-cyan-300 animate-pulse">
            Gathering calendar, YouTube telemetry & grounded market pulse...
          </div>
        )}

        {error && <p className="text-xs text-[#ff3046]">{error}</p>}

        {data && !loading && (
          <div className="space-y-3">
            <div className="rounded-xl bg-black border border-zinc-800 p-4 text-sm text-zinc-200 whitespace-pre-wrap leading-relaxed">
              {data.brief}
            </div>

            {data.groundingSources && data.groundingSources.length > 0 && (
              <div className="space-y-1">
                <p className="text-[11px] font-mono uppercase text-zinc-500">Google Search Sources</p>
                <div className="flex flex-wrap gap-2">
                  {data.groundingSources.map((s, idx) => (
                    <a
                      key={idx}
                      href={s.uri}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-cyan-300 underline decoration-cyan-500/40 hover:text-cyan-200 truncate max-w-[240px]"
                    >
                      {s.title || s.uri}
                    </a>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] font-mono px-2.5 py-1 rounded bg-amber-500/10 text-amber-300 border border-amber-500/30">
                General info, not investment advice
              </span>
              {onSpeak && (
                <button
                  onClick={() => onSpeak(data.brief)}
                  className="text-xs font-mono px-3 py-1.5 rounded-lg bg-[#ff3046]/20 border border-[#ff3046]/50 text-[#ff3046] hover:bg-[#ff3046]/30"
                >
                  READ ALOUD
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
