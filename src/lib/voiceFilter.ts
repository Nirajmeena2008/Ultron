export interface VoiceProfile {
  pitchHz: number;
  toleranceHz: number;
  enrolledAt: string;
}

export type NoiseGateLevel = "low" | "medium" | "high";

const VOICE_PROFILE_KEY = "ultron_voice_profile_v1";
const NOISE_GATE_KEY = "ultron_noise_gate_v1";

export const NOISE_GATE_THRESHOLDS: Record<NoiseGateLevel, number> = {
  low: 1.1,
  medium: 1.7,
  high: 2.8,
};

export function loadVoiceProfile(): VoiceProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(VOICE_PROFILE_KEY);
    return raw ? (JSON.parse(raw) as VoiceProfile) : null;
  } catch {
    return null;
  }
}

export function saveVoiceProfile(profile: VoiceProfile): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(VOICE_PROFILE_KEY, JSON.stringify(profile));
}

export function clearVoiceProfile(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(VOICE_PROFILE_KEY);
}

export function loadNoiseGate(): NoiseGateLevel {
  if (typeof window === "undefined") return "medium";
  const val = window.localStorage.getItem(NOISE_GATE_KEY);
  return val === "low" || val === "medium" || val === "high" ? val : "medium";
}

export function saveNoiseGate(level: NoiseGateLevel): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(NOISE_GATE_KEY, level);
}

/**
 * Applies a 100Hz-3.8kHz speech bandpass + dynamics compressor to suppress fan/room noise.
 */
export function createFilteredMicStream(rawStream: MediaStream): {
  filteredStream: MediaStream;
  analyser: AnalyserNode;
  ctx: AudioContext;
  cleanup: () => void;
} {
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  const source = ctx.createMediaStreamSource(rawStream);

  const highpass = ctx.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = 100;

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = 3800;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -28;
  compressor.knee.value = 20;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.005;
  compressor.release.value = 0.15;

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;

  const dest = ctx.createMediaStreamDestination();

  source.connect(highpass);
  highpass.connect(lowpass);
  lowpass.connect(compressor);
  compressor.connect(analyser);
  compressor.connect(dest);
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }

  return {
    filteredStream: dest.stream,
    analyser,
    ctx,
    cleanup: () => {
      ctx.close().catch(() => {});
    },
  };
}

/**
 * Estimates RMS volume (0-100) and fundamental voice pitch (Hz) via autocorrelation.
 */
export function analyzeVoiceFrame(
  buf: Uint8Array,
  sampleRate: number
): { rms: number; pitchHz: number | null } {
  const n = buf.length;
  const floats = new Float32Array(n);
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const v = (buf[i] - 128) / 128;
    floats[i] = v;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / n) * 100;
  if (rms < 1.0) return { rms, pitchHz: null };

  // Autocorrelation across 75 Hz - 360 Hz human voice range
  const minLag = Math.floor(sampleRate / 360);
  const maxLag = Math.min(Math.floor(n / 2), Math.floor(sampleRate / 75));
  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    for (let i = 0; i < n - lag; i++) {
      corr += floats[i] * floats[i + lag];
    }
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  if (bestLag <= 0 || bestCorr < sumSq * 0.28) {
    return { rms, pitchHz: null };
  }
  return { rms, pitchHz: Math.round(sampleRate / bestLag) };
}

export function isVoiceMatch(samplesHz: number[], profile: VoiceProfile | null): boolean {
  if (!profile || samplesHz.length < 2) return true;
  const sorted = [...samplesHz].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return Math.abs(median - profile.pitchHz) <= profile.toleranceHz;
}
