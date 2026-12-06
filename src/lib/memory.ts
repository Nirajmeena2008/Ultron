import type { MemoryItem, UltronTask } from "./types";

const MEMORY_KEY = "ultron_memories_v1";
const WATCHLIST_KEY = "ultron_watchlist_v1";
const TASKS_KEY = "ultron_tasks_v1";
const DEFAULT_WATCHLIST = ["RELIANCE", "TCS", "NVDA", "AAPL"];

export function loadMemories(): MemoryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(MEMORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMemories(items: MemoryItem[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(MEMORY_KEY, JSON.stringify(items));
}

export function mergeNewMemories(
  existing: MemoryItem[],
  additions: { category: MemoryItem["category"]; content: string }[]
): MemoryItem[] {
  if (!additions.length) return existing;
  const now = new Date().toISOString();
  const next = [...existing];
  for (const add of additions) {
    const clean = add.content.trim();
    if (!clean) continue;
    const dup = next.some((m) => m.content.toLowerCase() === clean.toLowerCase());
    if (dup) continue;
    next.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      category: add.category || "note",
      content: clean,
      createdAt: now,
      updatedAt: now,
    });
  }
  saveMemories(next);
  return next;
}

/**
 * Select the most relevant memories for a query (keyword overlap + recency), capped at 25.
 */
export function selectRelevantMemories(memories: MemoryItem[], query: string, limit = 25): MemoryItem[] {
  if (memories.length <= limit) return memories;
  const tokens = new Set(
    query
      .toLowerCase()
      .split(/\W+/)
      .filter((t) => t.length > 2)
  );
  const scored = memories.map((m, idx) => {
    const words = m.content.toLowerCase().split(/\W+/);
    let score = m.category === "identity" ? 3 : 0;
    for (const w of words) {
      if (tokens.has(w)) score += 2;
    }
    // Recency bonus
    score += Math.max(0, (memories.length - idx) / memories.length);
    return { m, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.m);
}

export function loadWatchlist(): string[] {
  if (typeof window === "undefined") return DEFAULT_WATCHLIST;
  try {
    const raw = window.localStorage.getItem(WATCHLIST_KEY);
    if (!raw) return DEFAULT_WATCHLIST;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_WATCHLIST;
  } catch {
    return DEFAULT_WATCHLIST;
  }
}

export function saveWatchlist(tickers: string[]): void {
  if (typeof window === "undefined") return;
  const cleaned = Array.from(new Set(tickers.map((t) => t.trim().toUpperCase()).filter(Boolean)));
  window.localStorage.setItem(WATCHLIST_KEY, JSON.stringify(cleaned));
}

export function loadTasks(): UltronTask[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(TASKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveTasks(tasks: UltronTask[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(TASKS_KEY, JSON.stringify(tasks.slice(0, 40)));
}
