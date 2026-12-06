"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { loadMemories, loadWatchlist, saveMemories, saveWatchlist } from "@/lib/memory";
import type { MemoryCategory, MemoryItem } from "@/lib/types";

const CATEGORIES: MemoryCategory[] = [
  "identity",
  "goal",
  "preference",
  "person",
  "task",
  "meeting",
  "note",
];

export default function MemoryPage() {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [filter, setFilter] = useState<MemoryCategory | "all">("all");
  const [search, setSearch] = useState("");
  const [newContent, setNewContent] = useState("");
  const [newCategory, setNewCategory] = useState<MemoryCategory>("note");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [watchlistInput, setWatchlistInput] = useState("");
  const [watchlistSaved, setWatchlistSaved] = useState(false);

  useEffect(() => {
    Promise.resolve().then(() => {
      setMemories(loadMemories());
      setWatchlistInput(loadWatchlist().join(", "));
    });
  }, []);

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!newContent.trim()) return;
    const now = new Date().toISOString();
    const item: MemoryItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      category: newCategory,
      content: newContent.trim(),
      createdAt: now,
      updatedAt: now,
    };
    const next = [item, ...memories];
    setMemories(next);
    saveMemories(next);
    setNewContent("");
  }

  function handleDelete(id: string) {
    const next = memories.filter((m) => m.id !== id);
    setMemories(next);
    saveMemories(next);
  }

  function startEdit(m: MemoryItem) {
    setEditingId(m.id);
    setEditingText(m.content);
  }

  function saveEdit(id: string) {
    if (!editingText.trim()) return;
    const next = memories.map((m) =>
      m.id === id ? { ...m, content: editingText.trim(), updatedAt: new Date().toISOString() } : m
    );
    setMemories(next);
    saveMemories(next);
    setEditingId(null);
  }

  function handleSaveWatchlist() {
    saveWatchlist(watchlistInput.split(","));
    setWatchlistInput(loadWatchlist().join(", "));
    setWatchlistSaved(true);
    setTimeout(() => setWatchlistSaved(false), 2000);
  }

  const visible = memories.filter((m) => {
    if (filter !== "all" && m.category !== filter) return false;
    if (search.trim() && !m.content.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <main className="min-h-screen max-w-3xl w-full mx-auto px-4 py-6 space-y-6">
      <header className="flex items-center justify-between border-b border-zinc-800 pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-wider text-white flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#ff3046] shadow-[0_0_10px_#ff3046]" />
            ULTRON MEMORY BANK
          </h1>
          <p className="text-xs text-zinc-400">
            Facts saved automatically from chats & meetings. Sent selectively with every request.
          </p>
        </div>
        <Link
          href="/"
          className="text-xs font-mono px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 hover:bg-cyan-400/10"
        >
          ← CORE
        </Link>
      </header>

      {/* Stock Watchlist for Morning Brief */}
      <section className="rounded-2xl bg-zinc-950/90 border border-cyan-400/30 p-4 space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-mono uppercase tracking-wider text-cyan-300">
            Morning Brief Watchlist
          </h2>
          {watchlistSaved && <span className="text-xs font-mono text-emerald-400">SAVED</span>}
        </div>
        <div className="flex gap-2">
          <input
            value={watchlistInput}
            onChange={(e) => setWatchlistInput(e.target.value)}
            placeholder="RELIANCE, TCS, NVDA, AAPL"
            className="flex-1 rounded-xl bg-black border border-zinc-800 focus:border-cyan-400/60 outline-none px-3 py-2 text-sm text-zinc-200 font-mono"
          />
          <button
            onClick={handleSaveWatchlist}
            className="px-4 py-2 rounded-xl bg-cyan-500/20 border border-cyan-400/50 text-cyan-300 text-xs font-mono hover:bg-cyan-500/30"
          >
            UPDATE
          </button>
        </div>
      </section>

      {/* Add memory */}
      <form onSubmit={handleAdd} className="rounded-2xl bg-zinc-950/90 border border-zinc-800 p-4 space-y-3">
        <p className="text-xs font-mono uppercase tracking-wider text-zinc-400">Add Memory Manually</p>
        <div className="flex flex-col sm:flex-row gap-2">
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
            className="rounded-xl bg-black border border-zinc-800 px-3 py-2 text-sm text-zinc-200 font-mono"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder="e.g., My main goal this quarter is 100k YouTube subs"
            className="flex-1 rounded-xl bg-black border border-zinc-800 focus:border-[#ff3046]/60 outline-none px-3 py-2 text-sm text-zinc-200"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-[#ff3046] hover:bg-[#ff475b] text-white text-sm font-medium"
          >
            Save
          </button>
        </div>
      </form>

      {/* Filter & Search */}
      <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center justify-between">
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setFilter("all")}
            className={`text-xs font-mono px-2.5 py-1 rounded-lg border ${
              filter === "all"
                ? "border-[#ff3046] text-[#ff3046] bg-[#ff3046]/10"
                : "border-zinc-800 text-zinc-400"
            }`}
          >
            all ({memories.length})
          </button>
          {CATEGORIES.map((c) => (
            <button
              key={c}
              onClick={() => setFilter(c)}
              className={`text-xs font-mono px-2.5 py-1 rounded-lg border ${
                filter === c
                  ? "border-cyan-400 text-cyan-300 bg-cyan-400/10"
                  : "border-zinc-800 text-zinc-400"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search memories..."
          className="rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-1.5 text-xs text-zinc-200 outline-none focus:border-cyan-400/50"
        />
      </div>

      {/* Memory list */}
      <div className="space-y-2 pb-12">
        {visible.length === 0 ? (
          <div className="text-center py-12 text-sm text-zinc-500 font-mono">
            No memories stored yet. Talk to Ultron, Boss.
          </div>
        ) : (
          visible.map((m) => (
            <div
              key={m.id}
              className="rounded-xl bg-zinc-950/90 border border-zinc-800/90 p-3.5 flex items-start justify-between gap-3"
            >
              <div className="flex-1 space-y-1">
                <span className="inline-block text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/30">
                  {m.category}
                </span>
                {editingId === m.id ? (
                  <div className="flex gap-2 pt-1">
                    <input
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                      className="flex-1 rounded-lg bg-black border border-cyan-400/50 px-2.5 py-1 text-sm text-white outline-none"
                    />
                    <button
                      onClick={() => saveEdit(m.id)}
                      className="text-xs font-mono px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                    >
                      SAVE
                    </button>
                    <button
                      onClick={() => setEditingId(null)}
                      className="text-xs font-mono px-2.5 py-1 rounded bg-zinc-800 text-zinc-300"
                    >
                      CANCEL
                    </button>
                  </div>
                ) : (
                  <p className="text-sm text-zinc-200 leading-relaxed">{m.content}</p>
                )}
              </div>
              {editingId !== m.id && (
                <div className="flex gap-1.5 shrink-0">
                  <button
                    onClick={() => startEdit(m)}
                    className="text-[11px] font-mono px-2 py-1 rounded border border-zinc-800 text-zinc-400 hover:text-cyan-300 hover:border-cyan-400/40"
                  >
                    EDIT
                  </button>
                  <button
                    onClick={() => handleDelete(m.id)}
                    className="text-[11px] font-mono px-2 py-1 rounded border border-zinc-800 text-zinc-400 hover:text-[#ff3046] hover:border-[#ff3046]/40"
                  >
                    DEL
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </main>
  );
}
