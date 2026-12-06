"use client";

import { useEffect, useState } from "react";
import type { YouTubeSummary } from "@/lib/types";

interface YouTubeModalProps {
  open: boolean;
  onClose: () => void;
  googleConnected: boolean;
}

export function YouTubeModal({ open, onClose, googleConnected }: YouTubeModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<YouTubeSummary | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function loadStats(withIdeas = true) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/google/youtube${withIdeas ? "?ideas=1" : ""}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load YouTube data");
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "YouTube error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open && googleConnected && !data && !loading) {
      Promise.resolve().then(() => loadStats(true));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, googleConnected]);

  if (!open) return null;

  function approveCopy(id: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-zinc-950 border border-[#ff3046]/40 shadow-[0_0_50px_rgba(255,48,70,0.2)] p-5 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white tracking-wide">YOUTUBE COMMAND</h2>
            <p className="text-xs text-zinc-400">Read-only stats, AI video ideas & draft replies (nothing auto-posted).</p>
          </div>
          <div className="flex gap-2">
            {googleConnected && (
              <button
                onClick={() => loadStats(true)}
                disabled={loading}
                className="text-xs font-mono px-2.5 py-1 rounded border border-cyan-400/40 text-cyan-300 hover:bg-cyan-400/10 disabled:opacity-40"
              >
                {loading ? "SYNCING..." : "REFRESH"}
              </button>
            )}
            <button
              onClick={onClose}
              className="text-xs font-mono px-2.5 py-1 rounded border border-zinc-700 text-zinc-300 hover:border-[#ff3046]"
            >
              CLOSE
            </button>
          </div>
        </div>

        {!googleConnected ? (
          <div className="py-8 text-center space-y-3">
            <p className="text-sm text-zinc-300">Connect Google (read-only) to inspect your YouTube channel.</p>
            <a
              href="/api/auth/google"
              className="inline-block px-4 py-2 rounded-xl bg-[#ff3046] text-white text-sm font-medium"
            >
              Connect Google
            </a>
          </div>
        ) : loading ? (
          <div className="py-10 text-center text-sm font-mono text-cyan-300 animate-pulse">
            Pulling YouTube telemetry & drafting ideas...
          </div>
        ) : error ? (
          <p className="text-xs text-[#ff3046]">{error}</p>
        ) : data ? (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-black border border-zinc-800 p-3">
                <p className="text-[11px] font-mono text-zinc-500">CHANNEL</p>
                <p className="text-sm font-semibold text-white truncate">{data.channelTitle}</p>
              </div>
              <div className="rounded-xl bg-black border border-zinc-800 p-3">
                <p className="text-[11px] font-mono text-zinc-500">SUBSCRIBERS</p>
                <p className="text-sm font-semibold text-cyan-300">{Number(data.subscribers).toLocaleString()}</p>
              </div>
              <div className="rounded-xl bg-black border border-zinc-800 p-3">
                <p className="text-[11px] font-mono text-zinc-500">TOTAL VIEWS</p>
                <p className="text-sm font-semibold text-[#ff3046]">{Number(data.totalViews).toLocaleString()}</p>
              </div>
            </div>

            {data.latestVideos.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-mono uppercase text-zinc-400">Latest Videos</p>
                <div className="space-y-1.5">
                  {data.latestVideos.map((v) => (
                    <div key={v.id} className="rounded-lg bg-black border border-zinc-800 px-3 py-2 flex justify-between gap-3 text-xs">
                      <span className="text-zinc-200 truncate">{v.title}</span>
                      <span className="font-mono text-cyan-300 shrink-0">{Number(v.views).toLocaleString()} views</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {data.aiSuggestions?.videoIdeas && data.aiSuggestions.videoIdeas.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-mono uppercase text-cyan-300">Ultron Video Ideas</p>
                <div className="space-y-2">
                  {data.aiSuggestions.videoIdeas.map((idea, idx) => (
                    <div key={idx} className="rounded-lg bg-black border border-cyan-400/25 p-3 space-y-1">
                      <p className="text-sm font-medium text-white">{idea.title}</p>
                      <p className="text-xs text-zinc-400">{idea.hook}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {data.aiSuggestions?.draftReplies && data.aiSuggestions.draftReplies.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-mono uppercase text-[#ff3046]">Draft Comment Replies (Approve to Copy)</p>
                <div className="space-y-2">
                  {data.aiSuggestions.draftReplies.map((d) => (
                    <div key={d.commentId} className="rounded-lg bg-black border border-zinc-800 p-3 space-y-2">
                      <p className="text-xs text-zinc-400">
                        <span className="text-zinc-200 font-medium">{d.author}:</span> {d.original}
                      </p>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs text-cyan-200">{d.draftReply}</p>
                        <button
                          onClick={() => approveCopy(d.commentId, d.draftReply)}
                          className="shrink-0 text-[11px] font-mono px-2.5 py-1 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30"
                        >
                          {copiedId === d.commentId ? "COPIED" : "APPROVE & COPY"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
