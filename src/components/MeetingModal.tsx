"use client";

import { useEffect, useRef, useState } from "react";
import type { MemoryCategory } from "@/lib/types";

interface MeetingModalProps {
  open: boolean;
  onClose: () => void;
  onSaveMemory: (category: MemoryCategory, content: string) => void;
}

interface SpeechRec {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function MeetingModal({ open, onClose, onSaveMemory }: MeetingModalProps) {
  const [recording, setRecording] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interim, setInterim] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{
    title: string;
    summary: string;
    actionItems: string[];
    memoryEntry: string;
  } | null>(null);
  const [saved, setSaved] = useState(false);

  const recRef = useRef<SpeechRec | null>(null);
  const recordingRef = useRef(false);

  useEffect(() => {
    recordingRef.current = recording;
  }, [recording]);

  useEffect(() => {
    if (!open && recRef.current) {
      recordingRef.current = false;
      try {
        recRef.current.stop();
      } catch {}
      setRecording(false);
    }
  }, [open]);

  if (!open) return null;

  function startListening() {
    setError("");
    const W = window as unknown as {
      SpeechRecognition?: new () => SpeechRec;
      webkitSpeechRecognition?: new () => SpeechRec;
    };
    const SR = W.SpeechRecognition || W.webkitSpeechRecognition;
    if (!SR) {
      setError("Web Speech API is not supported in this browser. You can paste notes below.");
      return;
    }

    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-IN";

    rec.onresult = (event) => {
      let finals = "";
      let inter = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) {
          finals += res[0].transcript + " ";
        } else {
          inter += res[0].transcript;
        }
      }
      if (finals) setTranscript((prev) => (prev + " " + finals).trim());
      setInterim(inter);
    };

    rec.onerror = (e) => {
      if (e.error !== "no-speech") {
        setError(`Mic error: ${e.error}`);
      }
    };

    rec.onend = () => {
      if (recordingRef.current) {
        try {
          rec.start();
        } catch {}
      }
    };

    recRef.current = rec;
    setRecording(true);
    recordingRef.current = true;
    rec.start();
  }

  function stopListening() {
    recordingRef.current = false;
    setRecording(false);
    setInterim("");
    try {
      recRef.current?.stop();
    } catch {}
  }

  async function handleSummarize() {
    stopListening();
    if (!transcript.trim()) {
      setError("No transcript captured yet, Boss.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/meeting/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to summarize");
      setResult(data);
      if (data.memoryEntry) {
        onSaveMemory("meeting", `${data.title}: ${data.memoryEntry}`);
        setSaved(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to summarize");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl bg-zinc-950 border border-[#ff3046]/40 shadow-[0_0_50px_rgba(255,48,70,0.2)] p-5 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white tracking-wide flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${recording ? "bg-[#ff3046] animate-ping" : "bg-cyan-400"}`} />
              MEETING MODE
            </h2>
            <p className="text-xs text-zinc-400">Put your call on speaker — Ultron transcribes & extracts action items.</p>
          </div>
          <button
            onClick={onClose}
            className="text-xs font-mono px-2.5 py-1 rounded border border-zinc-700 text-zinc-300 hover:border-cyan-400"
          >
            CLOSE
          </button>
        </div>

        <div className="flex gap-2">
          {!recording ? (
            <button
              onClick={startListening}
              className="flex-1 py-2.5 rounded-xl bg-[#ff3046] hover:bg-[#ff475b] text-white font-medium text-sm shadow-[0_0_20px_rgba(255,48,70,0.4)]"
            >
              Start Listening
            </button>
          ) : (
            <button
              onClick={stopListening}
              className="flex-1 py-2.5 rounded-xl bg-zinc-800 border border-[#ff3046] text-[#ff3046] font-medium text-sm"
            >
              Pause Mic
            </button>
          )}
          <button
            onClick={handleSummarize}
            disabled={loading || !transcript.trim()}
            className="flex-1 py-2.5 rounded-xl bg-cyan-500/20 border border-cyan-400/50 text-cyan-300 hover:bg-cyan-500/30 disabled:opacity-40 font-medium text-sm"
          >
            {loading ? "Summarizing..." : "Summarize & Save"}
          </button>
        </div>

        <textarea
          value={transcript + (interim ? ` ${interim}` : "")}
          onChange={(e) => setTranscript(e.target.value)}
          placeholder="Live transcript appears here (or paste meeting notes)..."
          rows={6}
          className="w-full rounded-xl bg-black border border-zinc-800 focus:border-cyan-400/60 outline-none p-3 text-sm text-zinc-200 font-mono"
        />

        {error && <p className="text-xs text-[#ff3046]">{error}</p>}

        {result && (
          <div className="rounded-xl bg-black/80 border border-cyan-400/30 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-cyan-300 text-sm">{result.title}</h3>
              {saved && (
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                  SAVED TO MEMORY
                </span>
              )}
            </div>
            <p className="text-sm text-zinc-200 leading-relaxed">{result.summary}</p>
            {result.actionItems?.length > 0 && (
              <div className="pt-1">
                <p className="text-xs font-mono uppercase text-zinc-400 mb-1">Action Items</p>
                <ul className="list-disc list-inside space-y-1 text-sm text-zinc-300">
                  {result.actionItems.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
