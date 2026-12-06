export type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

export interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

export interface GeminiOptions {
  contents: GeminiContent[];
  systemInstruction?: string;
  responseMimeType?: "text/plain" | "application/json";
  useSearch?: boolean;
  temperature?: number;
}

const GEMINI_MODELS = [
  "gemini-flash-lite-latest",
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
];

export async function callGemini({
  contents,
  systemInstruction,
  responseMimeType,
  useSearch = false,
  temperature = 0.7,
}: GeminiOptions): Promise<{ text: string; groundingSources: { title: string; uri: string }[] }> {
  const apiKeys = [process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEY_FALLBACK].filter(
    (k): k is string => Boolean(k?.trim())
  );
  if (apiKeys.length === 0) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  const body: Record<string, unknown> = {
    contents,
    generationConfig: {
      temperature,
      ...(responseMimeType ? { responseMimeType } : {}),
    },
  };

  if (systemInstruction) {
    body.systemInstruction = { parts: [{ text: systemInstruction }] };
  }

  if (useSearch) {
    body.tools = [{ googleSearch: {} }];
  }

  let res: Response | null = null;
  let lastErr = "";
  outer: for (const apiKey of apiKeys) {
    for (const model of GEMINI_MODELS) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      try {
        res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(12_000),
        });
        if (res.ok) break outer;
        lastErr = `(${res.status}) ${await res.text()}`;
        if (res.status === 401 || res.status === 403) break;
        if (res.status !== 429 && res.status !== 503 && res.status !== 404) break outer;
      } catch (e) {
        lastErr = e instanceof Error ? e.message : "Network timeout";
      }
    }
  }

  if (!res || !res.ok) {
    throw new Error(`Gemini API error: ${lastErr.slice(0, 300)}`);
  }

  const data = await res.json();
  const candidate = data?.candidates?.[0];
  const parts = candidate?.content?.parts ?? [];
  const text = parts
    .map((p: { text?: string }) => p.text ?? "")
    .join("")
    .trim();

  const chunks = candidate?.groundingMetadata?.groundingChunks ?? [];
  const groundingSources = chunks
    .map((c: { web?: { title?: string; uri?: string } }) => c.web)
    .filter((w: { title?: string; uri?: string } | undefined): w is { title: string; uri: string } =>
      Boolean(w?.uri)
    )
    .slice(0, 5);

  return { text, groundingSources };
}
