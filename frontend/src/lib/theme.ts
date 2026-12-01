export function getScoreVisual(score: number, isCorrect = false) {
  if (isCorrect || score >= 100) {
    return {
      text: "text-emerald-300",
      badge: "bg-emerald-500/20 text-emerald-300 border-emerald-400/40",
      bar: "from-emerald-400 to-teal-300",
      card: "border-emerald-500/40 bg-emerald-950/30",
      label: "정답!",
      emoji: "🟩",
    };
  }
  if (score >= 95) {
    return {
      text: "text-rose-300",
      badge: "bg-rose-500/25 text-rose-200 border-rose-400/60",
      bar: "from-rose-500 via-amber-400 to-yellow-300",
      card: "border-rose-500/60 bg-rose-950/35",
      label: "95%+ 초근접!",
      emoji: "🔥",
    };
  }
  if (score >= 85) {
    return {
      text: "text-amber-300",
      badge: "bg-amber-500/20 text-amber-200 border-amber-400/40",
      bar: "from-orange-500 to-amber-300",
      card: "border-amber-500/35 bg-amber-950/20",
      label: "매우 뜨거움",
      emoji: "🟧",
    };
  }
  if (score >= 70) {
    return {
      text: "text-yellow-200",
      badge: "bg-yellow-500/15 text-yellow-200 border-yellow-400/30",
      bar: "from-yellow-500 to-amber-300",
      card: "border-yellow-500/25 bg-yellow-950/15",
      label: "따뜻함",
      emoji: "🟨",
    };
  }
  if (score >= 52) {
    return {
      text: "text-sky-300",
      badge: "bg-sky-500/15 text-sky-200 border-sky-400/30",
      bar: "from-sky-500 to-cyan-300",
      card: "border-sky-500/25 bg-sky-950/15",
      label: "근접권",
      emoji: "🟦",
    };
  }
  return {
    text: "text-slate-400",
    badge: "bg-slate-800/80 text-slate-400 border-slate-700",
    bar: "from-slate-600 to-slate-500",
    card: "border-slate-800/80 bg-slate-900/50",
    label: "차가움",
    emoji: "⬜",
  };
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, "0")}`;
}
