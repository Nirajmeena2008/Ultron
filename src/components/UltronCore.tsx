"use client";

export type CoreState = "idle" | "listening" | "thinking" | "speaking";

interface UltronCoreProps {
  state: CoreState;
  audioLevel?: number;
}

const PETAL_ANGLES = [0, 60, 120, 180, 240, 300];

export function UltronCore({ state, audioLevel = 0 }: UltronCoreProps) {
  const speakScale = state === "speaking" ? 1 + Math.min(0.26, audioLevel * 0.42) : 1;
  const glowIntensity =
    state === "speaking"
      ? 0.72 + Math.min(0.28, audioLevel * 0.55)
      : state === "listening"
        ? 0.92
        : state === "thinking"
          ? 0.85
          : 0.55;

  return (
    <div className="relative flex items-center justify-center w-64 h-64 sm:w-72 sm:h-72 select-none">
      {/* Crimson + Magenta Ambient Halo */}
      <div
        className="absolute inset-0 rounded-full blur-3xl transition-all duration-150"
        style={{
          background:
            state === "thinking"
              ? "radial-gradient(circle, rgba(255,77,141,0.4) 0%, rgba(255,48,70,0.28) 48%, transparent 74%)"
              : `radial-gradient(circle, rgba(255,48,70,${glowIntensity * 0.62}) 0%, rgba(255,77,141,0.26) 50%, transparent 75%)`,
          transform: `scale(${state === "speaking" ? 1 + audioLevel * 0.28 : 1})`,
        }}
      />

      {/* Outer 6 Radial HUD Brackets (like reference image) */}
      <svg
        viewBox="0 0 280 280"
        className={`absolute inset-0 w-full h-full ${
          state === "thinking" ? "animate-spin-medium" : "animate-spin-slow"
        }`}
      >
        {PETAL_ANGLES.map((deg) => (
          <g key={deg} transform={`rotate(${deg} 140 140)`}>
            <polygon
              points="124,10 156,10 148,38 132,38"
              fill="rgba(255, 48, 70, 0.08)"
              stroke="rgba(255, 77, 141, 0.55)"
              strokeWidth="1.2"
            />
          </g>
        ))}
        <circle
          cx="140"
          cy="140"
          r="108"
          fill="none"
          stroke="rgba(255, 77, 141, 0.7)"
          strokeWidth="2.4"
          strokeDasharray="55 18 14 18"
        />
        <circle
          cx="140"
          cy="140"
          r="97"
          fill="none"
          stroke="rgba(255, 48, 70, 0.45)"
          strokeWidth="1.2"
          strokeDasharray="4 6"
        />
      </svg>

      {/* Middle Counter-Rotating Precision Tick Ring */}
      <svg viewBox="0 0 280 280" className="absolute inset-0 w-full h-full animate-spin-reverse">
        <circle
          cx="140"
          cy="140"
          r="84"
          fill="none"
          stroke="rgba(255, 130, 175, 0.75)"
          strokeWidth="2"
          strokeDasharray="24 10 6 10"
        />
        <circle
          cx="140"
          cy="140"
          r="72"
          fill="none"
          stroke="rgba(0, 240, 255, 0.45)"
          strokeWidth="1.2"
          strokeDasharray="3 7"
        />
      </svg>

      {/* Inner Fast Ring */}
      <svg viewBox="0 0 280 280" className="absolute inset-0 w-full h-full animate-spin-medium">
        <circle
          cx="140"
          cy="140"
          r="58"
          fill="none"
          stroke="rgba(255, 48, 70, 0.85)"
          strokeWidth="2.2"
          strokeDasharray="16 8"
        />
      </svg>

      {/* Glowing Core Iris */}
      <div
        className={`relative w-24 h-24 sm:w-28 sm:h-28 rounded-full flex items-center justify-center transition-transform duration-75 ${
          state === "listening"
            ? "animate-core-listen"
            : state === "idle"
              ? "animate-core-breathe"
              : ""
        }`}
        style={{
          transform: state === "speaking" ? `scale(${speakScale})` : undefined,
          background:
            "radial-gradient(circle at 42% 38%, #ffffff 0%, #ffb3cc 18%, #ff3046 52%, #660016 88%, #160005 100%)",
          boxShadow: `0 0 ${30 + audioLevel * 60}px rgba(255, 48, 70, ${glowIntensity}), 0 0 ${
            18 + audioLevel * 35
          }px rgba(255, 77, 141, 0.65), inset 0 0 22px rgba(255, 220, 232, 0.65)`,
        }}
      >
        <div
          className="w-9 h-9 rounded-full border border-white/80 flex items-center justify-center"
          style={{
            boxShadow: "0 0 22px rgba(255, 255, 255, 0.9)",
            background: "radial-gradient(circle, #ffffff 0%, rgba(255, 77, 141, 0.85) 75%)",
          }}
        />
      </div>

      {/* Bottom Core Status Pill */}
      <span className="absolute -bottom-1 px-3.5 py-0.5 rounded-full text-[10px] font-mono uppercase tracking-[0.26em] bg-black/90 border border-[#ff4d8d]/60 text-[#ff8cb5] shadow-[0_0_16px_rgba(255,48,70,0.4)]">
        {state === "idle"
          ? "CORE // STANDBY"
          : state === "listening"
            ? "CORE // LISTENING"
            : state === "thinking"
              ? "CORE // COMPUTING"
              : "CORE // SPEAKING"}
      </span>
    </div>
  );
}
