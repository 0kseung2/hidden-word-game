"use client";

import { getScoreVisual } from "@/lib/theme";

interface WordRowProps {
  word: string;
  score: number;
  rank: number | null;
  seq?: number;
  isCorrect?: boolean;
  isNew?: boolean;
  badgeText?: string;
}

export function WordRow({
  word,
  score,
  rank,
  seq,
  isCorrect = false,
  isNew = false,
  badgeText,
}: WordRowProps) {
  const vis = getScoreVisual(score, isCorrect);
  const pct = Math.max(2, Math.min(100, score));

  return (
    <div
      className={`rounded-xl border px-3.5 py-2.5 transition-all ${vis.card} ${
        isNew ? "ring-1 ring-white/25" : ""
      } ${score >= 95 && !isCorrect ? "animate-glow-95" : ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {seq !== undefined && (
            <span className="w-6 shrink-0 text-center font-mono text-xs text-slate-500">
              #{seq}
            </span>
          )}
          <span className="truncate text-[15px] font-semibold tracking-tight text-slate-100">
            {word}
          </span>
          {badgeText && (
            <span className="shrink-0 rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
              {badgeText}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {isCorrect ? (
            <span className="rounded-full border border-emerald-400/50 bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
              정답!
            </span>
          ) : rank !== null ? (
            <span className="rounded-full border border-slate-700 bg-slate-900/80 px-2 py-0.5 font-mono text-[11px] text-slate-300">
              {rank}위
            </span>
          ) : (
            <span className="text-[11px] text-slate-500">1000+</span>
          )}
          <span className={`w-14 text-right font-mono text-sm font-bold ${vis.text}`}>
            {score.toFixed(1)}%
          </span>
        </div>
      </div>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
        <div
          className={`h-full rounded-full bg-gradient-to-r transition-all duration-500 ${vis.bar}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
