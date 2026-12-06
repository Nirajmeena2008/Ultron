"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { BriefModal } from "@/components/BriefModal";
import { MeetingModal } from "@/components/MeetingModal";
import { UltronCore, type CoreState } from "@/components/UltronCore";
import { YouTubeModal } from "@/components/YouTubeModal";
import {
  loadMemories,
  loadTasks,
  mergeNewMemories,
  saveTasks,
  selectRelevantMemories,
} from "@/lib/memory";
import {
  NOISE_GATE_THRESHOLDS,
  analyzeVoiceFrame,
  clearVoiceProfile,
  createFilteredMicStream,
  isVoiceMatch,
  loadNoiseGate,
  loadVoiceProfile,
  saveNoiseGate,
  saveVoiceProfile,
  type NoiseGateLevel,
  type VoiceProfile,
} from "@/lib/voiceFilter";
import type { CalendarEventDraft, ChatMessage, MemoryCategory, MemoryItem, UltronTask } from "@/lib/types";

export default function HomePage() {
  const [coreState, setCoreState] = useState<CoreState>("idle");
  const [audioLevel, setAudioLevel] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [textInput, setTextInput] = useState("");
  const [interimSpeech, setInterimSpeech] = useState("");
  const [micOpen, setMicOpen] = useState(true);
  const [requireName, setRequireName] = useState(true);
  const [googleStatus, setGoogleStatus] = useState<{
    connected: boolean;
    hasCalendarWrite: boolean;
  }>({ connected: false, hasCalendarWrite: false });
  const [voiceError, setVoiceError] = useState("");

  const [meetingOpen, setMeetingOpen] = useState(false);
  const [briefOpen, setBriefOpen] = useState(false);
  const [ytOpen, setYtOpen] = useState(false);
  const [tasks, setTasks] = useState<UltronTask[]>([]);
  const [newTaskText, setNewTaskText] = useState("");
  const [voiceProfile, setVoiceProfile] = useState<VoiceProfile | null>(null);
  const [noiseGate, setNoiseGate] = useState<NoiseGateLevel>("medium");
  const [enrollingVoice, setEnrollingVoice] = useState(false);

  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const micOpenRef = useRef(true);
  const requireNameRef = useRef(true);
  const coreStateRef = useRef<CoreState>("idle");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    coreStateRef.current = coreState;
  }, [coreState]);

  useEffect(() => {
    micOpenRef.current = micOpen;
  }, [micOpen]);

  useEffect(() => {
    requireNameRef.current = requireName;
  }, [requireName]);

  useEffect(() => {
    Promise.resolve().then(() => {
      setMemories(loadMemories());
      setTasks(loadTasks());
      setVoiceProfile(loadVoiceProfile());
      setNoiseGate(loadNoiseGate());
    });
    fetch("/api/auth/status")
      .then((r) => r.json())
      .then((d) => setGoogleStatus({ connected: Boolean(d.connected), hasCalendarWrite: Boolean(d.hasCalendarWrite) }))
      .catch(() => {});
  }, []);

  function updateTasks(updater: (prev: UltronTask[]) => UltronTask[]) {
    setTasks((prev) => {
      const next = updater(prev);
      saveTasks(next);
      return next;
    });
  }

  function addTask(title: string, status: UltronTask["status"] = "pending") {
    const clean = title.trim();
    if (!clean) return "";
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    updateTasks((prev) => [{ id, title: clean, status, createdAt: new Date().toISOString() }, ...prev]);
    return id;
  }

  function toggleTaskDone(id: string) {
    updateTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, status: t.status === "done" ? "pending" : "done" } : t))
    );
  }

  function deleteTask(id: string) {
    updateTasks((prev) => prev.filter((t) => t.id !== id));
  }

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const startupGreetedRef = useRef(false);

  const stopSpeaking = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setAudioLevel(0);
    setCoreState("idle");
  }, []);

  const speakText = useCallback(async (rawText: string) => {
    const text = rawText
      .replace(/```[\s\S]*?```/g, "")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/[`*_#]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) return;
    const fallbackSpeak = () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = "en-IN";
        utter.rate = 1.04;
        utter.onend = () => {
          setAudioLevel(0);
          setCoreState("idle");
        };
        utter.onerror = () => {
          setAudioLevel(0);
          setCoreState("idle");
        };
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utter);
      } else {
        setAudioLevel(0);
        setCoreState("idle");
      }
    };

    try {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      setCoreState("speaking");

      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text.slice(0, 1400) }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `TTS HTTP ${res.status}`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;

      // Animate core smoothly while speaking
      const pulseTimer = setInterval(() => {
        setAudioLevel(0.25 + Math.random() * 0.55);
      }, 90);

      const cleanup = () => {
        clearInterval(pulseTimer);
        URL.revokeObjectURL(url);
        setAudioLevel(0);
      };

      audio.onended = () => {
        cleanup();
        setCoreState("idle");
      };
      audio.onerror = () => {
        cleanup();
        fallbackSpeak();
      };

      await audio.play();
    } catch (err) {
      setAudioLevel(0);
      if (err instanceof Error && err.message) {
        setVoiceError(`Voice error: ${err.message}`);
      }
      fallbackSpeak();
    }
  }, []);

  // Greet Boss automatically when launched on PC startup (?startup=1)
  useEffect(() => {
    if (startupGreetedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("startup") !== "1") return;
    startupGreetedRef.current = true;
    window.history.replaceState({}, "", "/");
    fetch("/api/automations?runStartup=1").catch(() => {});

    const hour = new Date().getHours();
    const part = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
    const greeting = `Good ${part}, Boss. All ULTRON systems are online and running in the background. Press Control Space anytime you need me.`;

    Promise.resolve().then(() => {
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-greet`,
          role: "ultron",
          text: greeting,
          timestamp: new Date().toISOString(),
        },
      ]);
      void speakText(greeting);
    });
  }, [speakText]);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;

      const userMsg: ChatMessage = {
        id: `${Date.now()}-u`,
        role: "user",
        text,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setCoreState("thinking");
      const activeTaskId = addTask(text.slice(0, 80), "running");

      try {
        const currentMemories = loadMemories();
        const relevant = selectRelevantMemories(currentMemories, text, 25);
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";

        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: text,
            history: messages.slice(-10).map((m) => ({ role: m.role, text: m.text })),
            memories: relevant,
            timeZone,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to reach Ultron");

        if (Array.isArray(data.newMemories) && data.newMemories.length > 0) {
          const updated = mergeNewMemories(currentMemories, data.newMemories);
          setMemories(updated);
          const newTaskNotes = (data.newMemories as { category: MemoryCategory; content: string }[])
            .filter((m) => m.category === "task")
            .map((m) => m.content);
          if (newTaskNotes.length > 0) {
            updateTasks((prev) => [
              ...newTaskNotes.map((content) => ({
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                title: content,
                status: "pending" as const,
                createdAt: new Date().toISOString(),
              })),
              ...prev,
            ]);
          }
        }

        if (activeTaskId) {
          updateTasks((prev) =>
            prev.map((t) => (t.id === activeTaskId ? { ...t, status: "done" } : t))
          );
        }

        const ultronMsg: ChatMessage = {
          id: `${Date.now()}-a`,
          role: "ultron",
          text: data.reply,
          timestamp: new Date().toISOString(),
          needsGoogleAuth: data.needsGoogleAuth,
          needsCalendarWriteScope: data.needsCalendarWriteScope,
          pendingEvent: data.pendingEvent,
          sources: data.sources,
          openUrl: data.openUrl,
          screenshotDataUrl: data.screenshotDataUrl,
        };
        setMessages((prev) => [...prev, ultronMsg]);
        if (data.openUrl) {
          window.open(data.openUrl, "_blank", "noopener,noreferrer");
        }
        await speakText(data.spokenReply || data.reply);
      } catch (err) {
        if (activeTaskId) {
          updateTasks((prev) =>
            prev.map((t) => (t.id === activeTaskId ? { ...t, status: "pending" } : t))
          );
        }
        const msg = err instanceof Error ? err.message : "System error";
        setMessages((prev) => [
          ...prev,
          { id: `${Date.now()}-e`, role: "ultron", text: `Error: ${msg}`, timestamp: new Date().toISOString() },
        ]);
        setCoreState("idle");
      }
    },
    [messages, speakText]
  );

  const sendAudio = useCallback(
    async (blob: Blob, mimeType: string, requireWakeWord: boolean) => {
      setCoreState("thinking");
      try {
        const arrBuf = await blob.arrayBuffer();
        const bytes = new Uint8Array(arrBuf);
        let binary = "";
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        const audioBase64 = btoa(binary);

        const currentMemories = loadMemories();
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";

        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            audioBase64,
            mimeType,
            requireWakeWord,
            voiceProfilePitchHz: voiceProfile?.pitchHz,
            history: messages.slice(-10).map((m) => ({ role: m.role, text: m.text })),
            memories: currentMemories.slice(0, 25),
            timeZone,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to reach Ultron");
        if (data.ignored) {
          setCoreState("idle");
          return;
        }

        const heard = (data.heardText || "(voice command)").trim();
        addTask(heard.slice(0, 80), "done");

        if (Array.isArray(data.newMemories) && data.newMemories.length > 0) {
          const updated = mergeNewMemories(currentMemories, data.newMemories);
          setMemories(updated);
        }

        const userMsg: ChatMessage = {
          id: `${Date.now()}-u`,
          role: "user",
          text: heard,
          timestamp: new Date().toISOString(),
        };
        const ultronMsg: ChatMessage = {
          id: `${Date.now()}-a`,
          role: "ultron",
          text: data.reply,
          timestamp: new Date().toISOString(),
          needsGoogleAuth: data.needsGoogleAuth,
          needsCalendarWriteScope: data.needsCalendarWriteScope,
          pendingEvent: data.pendingEvent,
          sources: data.sources,
          openUrl: data.openUrl,
          screenshotDataUrl: data.screenshotDataUrl,
        };
        setMessages((prev) => [...prev, userMsg, ultronMsg]);
        if (data.openUrl) {
          window.open(data.openUrl, "_blank", "noopener,noreferrer");
        }
        await speakText(data.spokenReply || data.reply);
      } catch (err) {
        setVoiceError(err instanceof Error ? err.message : "Voice request failed");
        setCoreState("idle");
      }
    },
    [messages, speakText]
  );

  // Persistent always-open mic stream with live voice barge-in + manual close/open
  useEffect(() => {
    if (!micOpen) return;

    let cancelled = false;
    let rawStream: MediaStream | null = null;
    let filtered: ReturnType<typeof createFilteredMicStream> | null = null;
    let vadTimer: ReturnType<typeof setInterval> | null = null;
    let activeRecorder: MediaRecorder | null = null;

    (async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        const aecMic = devices.find(
          (d) => d.kind === "audioinput" && /ultron_aec|echo[- ]?cancel/i.test(d.label)
        );
        rawStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            ...(aecMic ? { deviceId: { exact: aecMic.deviceId } } : {}),
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (cancelled) {
          rawStream.getTracks().forEach((t) => t.stop());
          return;
        }

        filtered = createFilteredMicStream(rawStream);
        const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4";
        const data = new Uint8Array(filtered.analyser.fftSize);
        const gateThreshold = NOISE_GATE_THRESHOLDS[noiseGate];

        let chunks: BlobPart[] = [];
        let pitchSamples: number[] = [];
        let silenceStart = 0;
        let segmentStart = 0;
        let recording = false;
        let bargeInHits = 0;
        let ambientRms = gateThreshold * 0.5;

        const startSegment = () => {
          if (!filtered || recording || cancelled) return;
          chunks = [];
          pitchSamples = [];
          silenceStart = 0;
          segmentStart = Date.now();
          recording = true;

          // Voice barge-in: interrupt ULTRON immediately if speaking
          if (coreStateRef.current === "speaking") {
            stopSpeaking();
          }
          setCoreState("listening");
          setInterimSpeech("Listening...");

          // Record rawStream directly (hardware NS/EC/AGC enabled) for reliable WebM output in Electron
          const rec = new MediaRecorder(rawStream!, { mimeType });
          activeRecorder = rec;
          mediaRecRef.current = rec;
          rec.ondataavailable = (e) => {
            if (e.data.size > 0) chunks.push(e.data);
          };
          rec.onstop = () => {
            recording = false;
            activeRecorder = null;
            mediaRecRef.current = null;
            setInterimSpeech("");
            if (cancelled || !micOpenRef.current) return;

            const blob = new Blob(chunks, { type: mimeType });
            // Drop non-vocal bursts (system audio thumps, clicks, room noise) before hitting Gemini
            if (blob.size < 400 || pitchSamples.length < 1) {
              if (coreStateRef.current === "listening") setCoreState("idle");
              return;
            }
            if (voiceProfile && !isVoiceMatch(pitchSamples, voiceProfile)) {
              setInterimSpeech("Ignored non-Boss voice");
              setTimeout(() => setInterimSpeech(""), 1200);
              if (coreStateRef.current === "listening") setCoreState("idle");
              return;
            }
            void sendAudio(blob, mimeType, requireNameRef.current);
          };
          rec.start(200);
        };

        vadTimer = setInterval(() => {
          if (cancelled || !filtered || !micOpenRef.current) return;
          if (filtered.ctx.state === "suspended") {
            filtered.ctx.resume().catch(() => {});
            return;
          }
          filtered.analyser.getByteTimeDomainData(data);
          const { rms, pitchHz } = analyzeVoiceFrame(data, filtered.ctx.sampleRate);
          const now = Date.now();

          // Adapt to steady background/system audio floor so speaker bleed does not trigger ULTRON
          const isSpeaking = coreStateRef.current === "speaking";
          if (!recording && !isSpeaking && rms < gateThreshold * 2.5) {
            ambientRms = ambientRms * 0.92 + rms * 0.08;
          }
          const adaptiveGate = Math.max(gateThreshold, ambientRms * 1.85);
          const triggerLevel = isSpeaking ? Math.max(8.5, adaptiveGate * 3.2) : adaptiveGate;

          if (rms > triggerLevel) {
            if (!recording && coreStateRef.current !== "thinking") {
              if (isSpeaking) {
                if (pitchHz) bargeInHits++;
                if (bargeInHits >= 3) {
                  bargeInHits = 0;
                  startSegment();
                }
              } else if (pitchHz || rms > adaptiveGate * 1.6) {
                // Start on first speech frame (voiced or loud consonant) so opening words aren't skipped;
                // rec.onstop drops any clip with 0 voiced frames before calling Gemini.
                bargeInHits = 0;
                startSegment();
              }
            }
            if (recording) {
              silenceStart = 0;
              if (pitchHz) pitchSamples.push(pitchHz);
              if (now - segmentStart > 8000) {
                activeRecorder?.stop();
              }
            }
          } else {
            bargeInHits = 0;
            if (recording) {
              if (!silenceStart) silenceStart = now;
              else if (now - silenceStart > 550) {
                activeRecorder?.stop();
              }
            }
          }
        }, 80);
      } catch (err) {
        if (!cancelled) {
          setVoiceError(err instanceof Error ? err.message : "Microphone permission denied.");
          setMicOpen(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (vadTimer) clearInterval(vadTimer);
      if (activeRecorder && activeRecorder.state === "recording") {
        try {
          activeRecorder.stop();
        } catch {}
      }
      filtered?.cleanup();
      rawStream?.getTracks().forEach((t) => t.stop());
    };
  }, [micOpen, noiseGate, voiceProfile, sendAudio, stopSpeaking]);

  function toggleMicOpen() {
    setVoiceError("");
    if (micOpen) {
      stopSpeaking();
      setInterimSpeech("");
      if (coreStateRef.current === "listening") setCoreState("idle");
      setMicOpen(false);
    } else {
      setMicOpen(true);
    }
  }

  async function handleEnrollVoice() {
    if (enrollingVoice) return;
    setVoiceError("");
    setEnrollingVoice(true);
    setInterimSpeech('Say: "Ultron, lock onto my voice now" (3s)');
    try {
      const rawStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const filtered = createFilteredMicStream(rawStream);
      const data = new Uint8Array(filtered.analyser.fftSize);
      const samples: number[] = [];

      const timer = setInterval(() => {
        filtered.analyser.getByteTimeDomainData(data);
        const { rms, pitchHz } = analyzeVoiceFrame(data, filtered.ctx.sampleRate);
        if (rms > 2.0 && pitchHz) samples.push(pitchHz);
      }, 70);

      await new Promise((r) => setTimeout(r, 3200));
      clearInterval(timer);
      filtered.cleanup();
      rawStream.getTracks().forEach((t) => t.stop());
      setInterimSpeech("");

      if (samples.length < 3) {
        setVoiceError("Could not hear enough speech to lock voice. Try again.");
      } else {
        samples.sort((a, b) => a - b);
        const median = samples[Math.floor(samples.length / 2)];
        const profile: VoiceProfile = {
          pitchHz: median,
          toleranceHz: Math.max(38, Math.round(median * 0.28)),
          enrolledAt: new Date().toISOString(),
        };
        saveVoiceProfile(profile);
        setVoiceProfile(profile);
      }
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : "Voice lock failed.");
    } finally {
      setEnrollingVoice(false);
    }
  }

  function cycleNoiseGate() {
    const order: NoiseGateLevel[] = ["low", "medium", "high"];
    const next = order[(order.indexOf(noiseGate) + 1) % order.length];
    setNoiseGate(next);
    saveNoiseGate(next);
  }

  // Ctrl+Space (or Electron global shortcut event) toggles the mic open/closed
  useEffect(() => {
    const onToggle = () => {
      setVoiceError("");
      if (micOpenRef.current) {
        stopSpeaking();
        setInterimSpeech("");
        if (coreStateRef.current === "listening") setCoreState("idle");
        setMicOpen(false);
      } else {
        setMicOpen(true);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === "Space") {
        e.preventDefault();
        onToggle();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("ultron-toggle-mic", onToggle);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("ultron-toggle-mic", onToggle);
    };
  }, [stopSpeaking]);

  async function handleCreatePendingEvent(draft: CalendarEventDraft) {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
    const res = await fetch("/api/google/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...draft, timeZone }),
    });
    if (res.ok) {
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-cal`,
          role: "ultron",
          text: `Locked "${draft.summary}" onto your Google Calendar, Boss.`,
          timestamp: new Date().toISOString(),
        },
      ]);
    }
  }

  function handleSaveMemory(category: MemoryCategory, content: string) {
    const updated = mergeNewMemories(loadMemories(), [{ category, content }]);
    setMemories(updated);
  }

  async function handleGoogleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setGoogleStatus({ connected: false, hasCalendarWrite: false });
  }

  return (
    <div className="relative min-h-screen flex flex-col w-full overflow-hidden px-3 sm:px-5 py-3">
      {/* Animated HUD Scanline */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-24 bg-gradient-to-b from-transparent via-[#ff3046]/8 to-transparent animate-scanline z-10" />

      {/* Perspective Bottom Floor Grid */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 h-28 overflow-hidden opacity-45 z-0">
        <div className="w-full h-44 hud-floor" />
      </div>

      {/* Top HUD Telemetry Bar */}
      <header className="relative z-20 flex items-center justify-between gap-3 pb-3 border-b border-[#ff3046]/30 max-w-7xl w-full mx-auto">
        <div className="flex items-center gap-3">
          <img
            src="/icon-192.png"
            alt="ULTRON Logo"
            className="w-8 h-8 rounded-full border border-[#ff4d8d]/60 shadow-[0_0_14px_rgba(255,140,40,0.45)]"
          />
          <div className="flex items-end gap-0.5 h-5">
            {[0.4, 0.9, 0.6, 1, 0.5, 0.8].map((h, i) => (
              <span
                key={i}
                className="w-1 bg-gradient-to-t from-[#ff3046] to-[#ff8cb5] rounded-sm animate-eq"
                style={{ height: `${h * 100}%`, animationDelay: `${i * 0.14}s` }}
              />
            ))}
          </div>
          <div>
            <span className="font-mono font-bold tracking-[0.28em] text-sm text-white block leading-none">
              ULTRON
            </span>
            <span className="font-mono text-[9px] tracking-[0.22em] text-[#ff8cb5]/80">
              HUD INTERFACE // ONLINE
            </span>
          </div>
        </div>

        {/* Center Trapezoidal HUD Badge */}
        <div className="hidden md:flex items-center gap-4 px-6 py-1.5 hud-panel rounded-b-2xl border-t-0 border-[#ff4d8d]/50">
          <span className="text-[10px] font-mono tracking-[0.2em] text-[#ff8cb5]">
            SYS 100%
          </span>
          <span className="w-1.5 h-1.5 rounded-full bg-[#ff3046] animate-ping" />
          <span className="text-[10px] font-mono tracking-[0.2em] text-cyan-300">
            {coreState.toUpperCase()}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {googleStatus.connected ? (
            <button
              onClick={handleGoogleLogout}
              title="Disconnect Google"
              className="text-[11px] font-mono px-2.5 py-1 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:border-[#ff3046]"
            >
              GOOGLE: ON
            </button>
          ) : (
            <a
              href="/api/auth/google"
              className="text-[11px] font-mono px-2.5 py-1 rounded border border-[#ff4d8d]/50 bg-[#ff3046]/10 text-[#ff8cb5] hover:bg-[#ff3046]/20"
            >
              CONNECT GOOGLE
            </a>
          )}
          <Link
            href="/memory"
            className="text-[11px] font-mono px-2.5 py-1 rounded border border-cyan-400/40 bg-cyan-400/10 text-cyan-300 hover:bg-cyan-400/20"
          >
            MEMORY ({memories.length})
          </Link>
        </div>
      </header>

      {/* Main 3-Column Futuristic HUD */}
      <main className="relative z-20 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 max-w-7xl w-full mx-auto pt-4 pb-6 items-stretch">
        {/* Left HUD Wing */}
        <aside className="hidden lg:flex lg:col-span-3 flex-col gap-3">
          {/* Circular Gauges (matching reference) */}
          <div className="hud-panel rounded-xl p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono tracking-[0.2em] text-[#ff8cb5]">
                NEURAL TELEMETRY
              </span>
              <span className="text-[10px] font-mono text-cyan-300">ACTIVE</span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                { label: "CPU", val: "38%", pct: 38 },
                { label: "MEM", val: `${Math.min(100, memories.length * 4 + 20)}%`, pct: Math.min(100, memories.length * 4 + 20) },
                { label: "SYNC", val: "100%", pct: 100 },
              ].map((g) => (
                <div key={g.label} className="flex flex-col items-center gap-1">
                  <div className="relative w-12 h-12 flex items-center justify-center">
                    <svg viewBox="0 0 40 40" className="w-full h-full -rotate-90">
                      <circle cx="20" cy="20" r="16" fill="none" stroke="rgba(255,48,70,0.18)" strokeWidth="3.5" />
                      <circle
                        cx="20"
                        cy="20"
                        r="16"
                        fill="none"
                        stroke="#ff4d8d"
                        strokeWidth="3.5"
                        strokeDasharray={`${(g.pct / 100) * 100.5} 100.5`}
                      />
                    </svg>
                    <span className="absolute text-[9px] font-mono text-white">{g.val}</span>
                  </div>
                  <span className="text-[9px] font-mono text-zinc-400">{g.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Live Signal Waveform */}
          <div className="hud-panel rounded-xl p-3.5 space-y-2">
            <div className="flex justify-between text-[10px] font-mono text-[#ff8cb5]">
              <span>VOICE CARRIER</span>
              <span>{coreState === "speaking" ? "MODULATING" : "44.1 kHz"}</span>
            </div>
            <svg viewBox="0 0 220 48" className="w-full h-12">
              <polyline
                fill="none"
                stroke="#ff4d8d"
                strokeWidth="1.8"
                points="0,24 22,24 34,10 46,38 58,16 70,32 82,24 104,24 116,6 128,42 140,18 152,30 164,24 220,24"
                className="animate-pulse-glow"
              />
            </svg>
          </div>

          {/* Ultron Tasks Manager */}
          <div className="hud-panel rounded-xl p-3.5 space-y-2.5 flex-1 flex flex-col justify-between min-h-0">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono tracking-[0.2em] text-[#ff8cb5]">
                ULTRON TASKS ({tasks.filter((t) => t.status !== "done").length})
              </span>
              {tasks.some((t) => t.status === "done") && (
                <button
                  onClick={() => updateTasks((prev) => prev.filter((t) => t.status !== "done"))}
                  className="text-[9px] font-mono px-2 py-0.5 rounded border border-[#ff4d8d]/40 text-zinc-300 hover:text-white"
                >
                  CLEAR DONE
                </button>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newTaskText.trim()) return;
                addTask(newTaskText, "pending");
                setNewTaskText("");
              }}
              className="flex gap-1.5"
            >
              <input
                value={newTaskText}
                onChange={(e) => setNewTaskText(e.target.value)}
                placeholder="Assign task to Ultron..."
                className="flex-1 min-w-0 rounded-lg bg-black/80 border border-[#ff3046]/30 focus:border-[#ff4d8d] outline-none px-2.5 py-1 text-[11px] font-mono text-zinc-100"
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded-lg bg-[#ff3046]/25 border border-[#ff4d8d]/50 text-[10px] font-mono text-[#ff8cb5] hover:bg-[#ff3046]/40"
              >
                +
              </button>
            </form>

            <div className="flex-1 overflow-y-auto space-y-1.5 max-h-48 pr-0.5">
              {tasks.length === 0 ? (
                <p className="text-[11px] font-mono text-zinc-500 py-4 text-center">
                  No tasks assigned yet, Boss.
                </p>
              ) : (
                tasks.map((t) => (
                  <div
                    key={t.id}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-black/70 border text-[11px] font-mono ${
                      t.status === "running"
                        ? "border-cyan-400/60"
                        : t.status === "done"
                          ? "border-zinc-800 opacity-55"
                          : "border-[#ff3046]/25"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className={`truncate ${t.status === "done" ? "line-through text-zinc-400" : "text-zinc-100"}`}>
                        {t.title}
                      </p>
                      <span
                        className={`text-[9px] uppercase ${
                          t.status === "running"
                            ? "text-cyan-300 animate-pulse"
                            : t.status === "done"
                              ? "text-emerald-400"
                              : "text-[#ff8cb5]"
                        }`}
                      >
                        ● {t.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {t.status !== "running" && (
                        <button
                          onClick={() => sendMessage(t.title)}
                          title="Run this task with Ultron"
                          className="text-[9px] px-1.5 py-0.5 rounded border border-cyan-400/40 text-cyan-300 hover:bg-cyan-400/15"
                        >
                          ▶
                        </button>
                      )}
                      <button
                        onClick={() => toggleTaskDone(t.id)}
                        title={t.status === "done" ? "Reopen" : "Mark done"}
                        className="text-[9px] px-1.5 py-0.5 rounded border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15"
                      >
                        ✓
                      </button>
                      <button
                        onClick={() => deleteTask(t.id)}
                        title="Delete task"
                        className="text-[9px] px-1.5 py-0.5 rounded border border-[#ff3046]/40 text-[#ff8cb5] hover:bg-[#ff3046] hover:text-white"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="grid grid-cols-3 gap-1.5 pt-1">
              <button
                onClick={() => setBriefOpen(true)}
                className="text-[10px] font-mono py-1.5 rounded-lg bg-black/75 border border-cyan-400/40 text-cyan-300 hover:bg-cyan-400/15"
              >
                ☀ BRIEF
              </button>
              <button
                onClick={() => setMeetingOpen(true)}
                className="text-[10px] font-mono py-1.5 rounded-lg bg-black/75 border border-[#ff3046]/50 text-[#ff8cb5] hover:bg-[#ff3046]/20"
              >
                ● MEET
              </button>
              <button
                onClick={() => setYtOpen(true)}
                className="text-[10px] font-mono py-1.5 rounded-lg bg-black/75 border border-[#ff4d8d]/35 text-zinc-200 hover:border-cyan-400/60"
              >
                ▶ YT
              </button>
            </div>

            <div className="pt-2 border-t border-[#ff3046]/20 text-[10px] font-mono text-zinc-400">
              RECENT MEMORY:{" "}
              <span className="text-zinc-200">
                {memories[0]?.content.slice(0, 65) || "Awaiting input, Boss."}
              </span>
            </div>
          </div>
        </aside>

        {/* Center Core & Voice Console */}
        <section className="lg:col-span-6 flex flex-col items-center gap-4">
          <div className="flex flex-col items-center justify-center py-2 space-y-4 w-full">
            <div
              onClick={() => {
                if (coreState === "speaking") stopSpeaking();
                else toggleMicOpen();
              }}
              className="cursor-pointer"
              title="Tap Core to interrupt or toggle mic"
            >
              <UltronCore state={coreState} audioLevel={audioLevel} />
            </div>

            {interimSpeech && (
              <p className="text-xs font-mono text-[#ff8cb5] bg-black/85 px-3.5 py-1 rounded-full border border-[#ff4d8d]/45 max-w-md truncate shadow-[0_0_15px_rgba(255,48,70,0.3)]">
                “{interimSpeech}”
              </p>
            )}

            <div className="flex items-center gap-3">
              <button
                onClick={toggleMicOpen}
                aria-label={micOpen ? "Close mic (stop voice chat)" : "Open mic (start voice chat)"}
                title="Open/Close Mic (Ctrl+Space)"
                className={`w-16 h-16 rounded-full flex items-center justify-center transition-all ${
                  micOpen
                    ? coreState === "listening"
                      ? "bg-[#ff3046] text-white scale-105 shadow-[0_0_40px_rgba(255,48,70,0.95)]"
                      : "bg-[#ff3046]/25 border-2 border-[#ff3046] text-white shadow-[0_0_26px_rgba(255,48,70,0.55)]"
                    : "bg-black/90 border-2 border-zinc-700 text-zinc-500 hover:border-[#ff4d8d]"
                }`}
              >
                <svg viewBox="0 0 24 24" className="w-7 h-7 fill-current">
                  <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z" />
                </svg>
              </button>

              <button
                onClick={() => setRequireName((v) => !v)}
                className={`text-xs font-mono px-3.5 py-2.5 rounded-xl border transition ${
                  requireName
                    ? "border-cyan-400 bg-cyan-400/15 text-cyan-300 shadow-[0_0_18px_rgba(0,240,255,0.3)]"
                    : "border-[#ff3046]/40 bg-black/70 text-zinc-300 hover:border-[#ff4d8d]"
                }`}
              >
                {requireName ? 'NAME GATE: "ULTRON" ON' : "NAME GATE: DIRECT"}
              </button>
            </div>

            {voiceError && <p className="text-xs text-[#ff4d8d] font-mono">{voiceError}</p>}

            {/* Voice Filter & Speaker Lock Controls */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                onClick={
                  voiceProfile
                    ? () => {
                        clearVoiceProfile();
                        setVoiceProfile(null);
                      }
                    : handleEnrollVoice
                }
                disabled={enrollingVoice}
                title={
                  voiceProfile
                    ? `Locked to ${voiceProfile.pitchHz}Hz (±${voiceProfile.toleranceHz}Hz). Click to unlock.`
                    : "Record 3s of your voice to ignore other speakers"
                }
                className={`text-[10px] font-mono px-2.5 py-1 rounded-lg border transition ${
                  voiceProfile
                    ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-300"
                    : "border-[#ff4d8d]/40 bg-black/70 text-[#ff8cb5] hover:border-[#ff4d8d]"
                }`}
              >
                {enrollingVoice
                  ? "CALIBRATING VOICE..."
                  : voiceProfile
                    ? `🔒 VOICE LOCKED (${voiceProfile.pitchHz}Hz)`
                    : "🔓 LOCK MY VOICE (3s)"}
              </button>
              <button
                onClick={cycleNoiseGate}
                title="Cycle background noise rejection sensitivity"
                className="text-[10px] font-mono px-2.5 py-1 rounded-lg border border-cyan-400/35 bg-black/70 text-cyan-300 hover:bg-cyan-400/10"
              >
                NOISE FILTER: {noiseGate.toUpperCase()}
              </button>
            </div>

            {/* Mobile/Compact Feature Bar */}
            <div className="flex lg:hidden flex-wrap items-center justify-center gap-2">
              <button
                onClick={() => setBriefOpen(true)}
                className="text-xs font-mono px-3 py-1.5 rounded-lg bg-black/80 border border-cyan-400/40 text-cyan-300"
              >
                ☀ BRIEF
              </button>
              <button
                onClick={() => setMeetingOpen(true)}
                className="text-xs font-mono px-3 py-1.5 rounded-lg bg-black/80 border border-[#ff3046]/50 text-[#ff8cb5]"
              >
                ● MEETING
              </button>
              <button
                onClick={() => setYtOpen(true)}
                className="text-xs font-mono px-3 py-1.5 rounded-lg bg-black/80 border border-zinc-700 text-zinc-200"
              >
                ▶ YOUTUBE
              </button>
            </div>
          </div>

          {/* Chat History */}
          <div className="w-full flex-1 flex flex-col hud-panel rounded-2xl overflow-hidden min-h-[220px]">
            <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[34vh]">
              {messages.length === 0 && (
                <p className="text-center text-xs font-mono text-zinc-400 py-8">
                  Tap the mic or command below. Speak English or Hinglish, Boss.
                </p>
              )}
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      m.role === "user"
                        ? "bg-[#ff3046]/20 border border-[#ff4d8d]/50 text-zinc-100"
                        : "bg-black/85 border border-cyan-400/35 text-zinc-100"
                    }`}
                  >
                    <span className="block text-[10px] font-mono uppercase tracking-wider mb-0.5 text-[#ff8cb5]">
                      {m.role === "user" ? "BOSS" : "ULTRON"}
                    </span>
                    {m.text}
                    {m.screenshotDataUrl && (
                      <img
                        src={m.screenshotDataUrl}
                        alt="Ultron vision capture"
                        className="mt-2 rounded-lg border border-[#ff4d8d]/40 max-h-44 w-auto object-contain"
                      />
                    )}
                    {m.openUrl && (
                      <div className="mt-2">
                        <a
                          href={m.openUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-block text-xs font-mono px-2.5 py-1 rounded bg-cyan-500/20 border border-cyan-400/50 text-cyan-300"
                        >
                          Open in Browser →
                        </a>
                      </div>
                    )}
                    {m.sources && m.sources.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {m.sources.map((s, idx) => (
                          <a
                            key={idx}
                            href={s.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] font-mono px-2 py-0.5 rounded bg-zinc-950 border border-[#ff4d8d]/35 text-cyan-300 hover:border-cyan-300 truncate max-w-[220px]"
                          >
                            ↗ {s.title}
                          </a>
                        ))}
                      </div>
                    )}
                    {m.needsGoogleAuth && (
                      <div className="mt-2">
                        <a
                          href="/api/auth/google"
                          className="inline-block text-xs font-mono px-2.5 py-1 rounded bg-cyan-500/20 border border-cyan-400/50 text-cyan-300"
                        >
                          Connect Google →
                        </a>
                      </div>
                    )}
                    {m.needsCalendarWriteScope && (
                      <div className="mt-2 flex gap-2">
                        <a
                          href="/api/auth/google?write=1"
                          className="inline-block text-xs font-mono px-2.5 py-1 rounded bg-[#ff3046]/20 border border-[#ff3046]/50 text-[#ff8cb5]"
                        >
                          Grant Calendar Write →
                        </a>
                        {m.pendingEvent && googleStatus.hasCalendarWrite && (
                          <button
                            onClick={() => handleCreatePendingEvent(m.pendingEvent!)}
                            className="text-xs font-mono px-2.5 py-1 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300"
                          >
                            Create Event Now
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!textInput.trim()) return;
                const msg = textInput;
                setTextInput("");
                sendMessage(msg);
              }}
              className="flex gap-2 p-3 border-t border-[#ff3046]/25 bg-black/85"
            >
              <input
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Command Ultron (English / Hinglish / Browser / Screen)..."
                className="flex-1 rounded-xl bg-zinc-950/90 border border-[#ff3046]/35 focus:border-[#ff4d8d] outline-none px-3.5 py-2 text-sm text-zinc-100"
              />
              <button
                type="submit"
                disabled={!textInput.trim() || coreState === "thinking"}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#ff3046] to-[#ff4d8d] hover:opacity-90 disabled:opacity-40 text-white text-xs font-mono tracking-wider shadow-[0_0_16px_rgba(255,48,70,0.45)]"
              >
                SEND
              </button>
            </form>
          </div>
        </section>

        {/* Right HUD Wing */}
        <aside className="hidden lg:flex lg:col-span-3 flex-col gap-3">
          {/* Radar Target Reticle */}
          <div className="hud-panel rounded-xl p-3.5 flex items-center gap-3">
            <svg viewBox="0 0 80 80" className="w-16 h-16 shrink-0 animate-spin-slow">
              <circle cx="40" cy="40" r="34" fill="none" stroke="rgba(255,77,141,0.45)" strokeWidth="1.5" strokeDasharray="10 6" />
              <circle cx="40" cy="40" r="22" fill="none" stroke="rgba(255,48,70,0.75)" strokeWidth="1.5" />
              <line x1="40" y1="2" x2="40" y2="78" stroke="rgba(0,240,255,0.35)" strokeWidth="1" />
              <line x1="2" y1="40" x2="78" y2="40" stroke="rgba(0,240,255,0.35)" strokeWidth="1" />
              <circle cx="40" cy="40" r="4" fill="#ff3046" />
            </svg>
            <div className="space-y-1">
              <span className="text-[10px] font-mono tracking-[0.2em] text-[#ff8cb5] block">
                TACTICAL RADAR
              </span>
              <p className="text-[11px] font-mono text-zinc-300">
                DESKTOP + PLAYWRIGHT READY
              </p>
              <span className="inline-block text-[9px] font-mono px-2 py-0.5 rounded bg-[#ff3046]/20 border border-[#ff4d8d]/40 text-[#ff8cb5]">
                100% LOCKED
              </span>
            </div>
          </div>

          {/* Active Systems */}
          <div className="hud-panel rounded-xl p-3.5 space-y-2">
            <span className="text-[10px] font-mono tracking-[0.2em] text-[#ff8cb5]">
              ACTIVE SUBSYSTEMS
            </span>
            <div className="space-y-1.5 text-[11px] font-mono">
              {[
                { name: "BRAIN // GEMINI", ok: true },
                { name: "VOICE // CHARLIE", ok: true },
                { name: "BROWSER // FIREFOX", ok: true },
                { name: "SCREEN // SPECTACLE", ok: true },
              ].map((s) => (
                <div
                  key={s.name}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded bg-black/60 border border-[#ff3046]/20"
                >
                  <span className="text-zinc-300">{s.name}</span>
                  <span className="text-emerald-400">● ON</span>
                </div>
              ))}
            </div>
          </div>

          {/* Quick Actions */}
          <div className="hud-panel rounded-xl p-3.5 space-y-2 flex-1">
            <span className="text-[10px] font-mono tracking-[0.2em] text-[#ff8cb5]">
              QUICK COMMANDS
            </span>
            <div className="space-y-1.5">
              {[
                "What's on my screen?",
                "Search latest AI news",
                "Check today's meetings",
                "Open terminal",
              ].map((cmd) => (
                <button
                  key={cmd}
                  onClick={() => sendMessage(cmd)}
                  className="w-full text-left text-[11px] font-mono px-2.5 py-2 rounded-lg bg-black/70 border border-[#ff3046]/25 text-zinc-300 hover:border-[#ff4d8d] hover:text-white transition"
                >
                  › {cmd}
                </button>
              ))}
            </div>
          </div>
        </aside>
      </main>

      <MeetingModal
        open={meetingOpen}
        onClose={() => setMeetingOpen(false)}
        onSaveMemory={handleSaveMemory}
      />
      <BriefModal
        open={briefOpen}
        onClose={() => setBriefOpen(false)}
        memories={memories}
        onSpeak={(t) => speakText(t)}
      />
      <YouTubeModal
        open={ytOpen}
        onClose={() => setYtOpen(false)}
        googleConnected={googleStatus.connected}
      />
    </div>
  );
}
