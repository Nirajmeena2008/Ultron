export interface VoiceProfile {
  pitchHz: number;
  toleranceHz: number;
  centroidHz?: number;
  centroidToleranceHz?: number;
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
 * Applies a steep 24dB/oct 120Hz-3.6kHz speech bandpass, vocal presence boost,
 * dynamics compressor, and a smooth gain gate to suppress fan/hum/room noise.
 */
export function createFilteredMicStream(rawStream: MediaStream): {
  filteredStream: MediaStream;
  analyser: AnalyserNode;
  ctx: AudioContext;
  setGateOpen: (open: boolean) => void;
  cleanup: () => void;
} {
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  const source = ctx.createMediaStreamSource(rawStream);

  const highpass1 = ctx.createBiquadFilter();
  highpass1.type = "highpass";
  highpass1.frequency.value = 120;

  const highpass2 = ctx.createBiquadFilter();
  highpass2.type = "highpass";
  highpass2.frequency.value = 120;

  const presence = ctx.createBiquadFilter();
  presence.type = "peaking";
  presence.frequency.value = 1800;
  presence.Q.value = 1.0;
  presence.gain.value = 3.0;

  const lowpass1 = ctx.createBiquadFilter();
  lowpass1.type = "lowpass";
  lowpass1.frequency.value = 3600;

  const lowpass2 = ctx.createBiquadFilter();
  lowpass2.type = "lowpass";
  lowpass2.frequency.value = 4000;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -26;
  compressor.knee.value = 18;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.005;
  compressor.release.value = 0.15;

  const gateGain = ctx.createGain();
  gateGain.gain.value = 1.0;

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.2;

  const dest = ctx.createMediaStreamDestination();

  source.connect(highpass1);
  highpass1.connect(highpass2);
  highpass2.connect(presence);
  presence.connect(lowpass1);
  lowpass1.connect(lowpass2);
  lowpass2.connect(compressor);
  compressor.connect(analyser);
  compressor.connect(gateGain);
  gateGain.connect(dest);

  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }

  return {
    filteredStream: dest.stream,
    analyser,
    ctx,
    setGateOpen: (open: boolean) => {
      try {
        gateGain.gain.setTargetAtTime(open ? 1.0 : 0.04, ctx.currentTime, 0.02);
      } catch {}
    },
    cleanup: () => {
      ctx.close().catch(() => {});
    },
  };
}

export interface VoiceFrameAnalysis {
  rms: number;
  pitchHz: number | null;
  speechRatio: number;
  speechSnr: number;
  centroidHz: number | null;
  isSpeech: boolean;
}

/**
 * Updates an EMA ambient FFT noise-floor spectrum during non-speech frames.
 */
export function updateNoiseFloor(noiseFloor: Float32Array, freqBuf: Uint8Array, alpha = 0.08): void {
  const len = Math.min(noiseFloor.length, freqBuf.length);
  for (let i = 0; i < len; i++) {
    noiseFloor[i] = noiseFloor[i] * (1 - alpha) + freqBuf[i] * alpha;
  }
}

/**
 * Estimates RMS volume (0-100), fundamental voice pitch (Hz) via autocorrelation,
 * spectral speech-band ratio, and noise-subtracted SNR against learned room noise.
 */
export function analyzeVoiceFrame(
  buf: Uint8Array,
  sampleRate: number,
  freqBuf?: Uint8Array,
  noiseFloor?: Float32Array
): VoiceFrameAnalysis {
  const n = buf.length;
  const floats = new Float32Array(n);
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const v = (buf[i] - 128) / 128;
    floats[i] = v;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / n) * 100;
  if (rms < 1.0) {
    return { rms, pitchHz: null, speechRatio: 0, speechSnr: 0, centroidHz: null, isSpeech: false };
  }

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

  const pitchHz =
    bestLag > 0 && bestCorr >= sumSq * 0.3 ? Math.round(sampleRate / bestLag) : null;

  let speechRatio = 1;
  let speechSnr = 3;
  let centroidHz: number | null = null;

  if (freqBuf && freqBuf.length > 0) {
    const binHz = sampleRate / (freqBuf.length * 2);
    let totalEnergy = 0;
    let speechEnergy = 0;
    let excessSpeech = 0;
    let floorSpeech = 0;
    let weightedSum = 0;
    let bandEnergy = 0;

    for (let i = 1; i < freqBuf.length; i++) {
      const hz = i * binHz;
      if (hz > 8000) break;
      const mag = freqBuf[i];
      const e = mag * mag;
      totalEnergy += e;
      if (hz >= 300 && hz <= 3200) {
        speechEnergy += e;
        if (noiseFloor && i < noiseFloor.length) {
          const floorMag = noiseFloor[i];
          const diff = Math.max(0, mag - floorMag * 1.15);
          excessSpeech += diff * diff;
          floorSpeech += floorMag * floorMag;
        }
      }
      if (hz >= 120 && hz <= 4000) {
        weightedSum += hz * e;
        bandEnergy += e;
      }
    }

    speechRatio = totalEnergy > 0 ? speechEnergy / totalEnergy : 0;
    if (noiseFloor && floorSpeech > 0) {
      speechSnr = excessSpeech / floorSpeech;
    }
    centroidHz = bandEnergy > 0 ? Math.round(weightedSum / bandEnergy) : null;
  }

  const isSpeech = Boolean(pitchHz) && speechRatio >= 0.36 && speechSnr >= 0.45;
  return { rms, pitchHz, speechRatio, speechSnr, centroidHz, isSpeech };
}

export function isVoiceMatch(
  samplesHz: number[],
  profile: VoiceProfile | null,
  centroidSamplesHz?: number[]
): boolean {
  if (!profile || samplesHz.length < 2) return true;
  const sorted = [...samplesHz].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const pitchOk = Math.abs(median - profile.pitchHz) <= profile.toleranceHz;
  if (!pitchOk) return false;

  if (
    profile.centroidHz &&
    profile.centroidToleranceHz &&
    centroidSamplesHz &&
    centroidSamplesHz.length >= 2
  ) {
    const cSorted = [...centroidSamplesHz].sort((a, b) => a - b);
    const cMedian = cSorted[Math.floor(cSorted.length / 2)];
    return Math.abs(cMedian - profile.centroidHz) <= profile.centroidToleranceHz;
  }
  return true;
}
