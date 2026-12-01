"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpDown,
  Flag,
  Lightbulb,
  RefreshCw,
  Share2,
  Sparkles,
  Check,
  Trophy,
  Send,
} from "lucide-react";
import { api } from "@/lib/api";
import { getScoreVisual } from "@/lib/theme";
import type { NeighborWord, SoloGuessEntry, SoloPuzzle } from "@/lib/types";
import { WordRow } from "@/components/WordRow";

function SoloGameInner() {
  const router = useRouter();
  const params = useSearchParams();
  const modeParam = params.get("mode") || "daily";
  const customToken = params.get("custom");

  const [puzzle, setPuzzle] = useState<SoloPuzzle | null>(null);
  const [guesses, setGuesses] = useState<SoloGuessEntry[]>([]);
  const [latestWord, setLatestWord] = useState<SoloGuessEntry | null>(null);
  const [input, setInput] = useState("");
  const [sortBy, setSortBy] = useState<"score" | "recent">("score");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shake, setShake] = useState(false);

  const [solved, setSolved] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [neighbors, setNeighbors] = useState<NeighborWord[]>([]);
  const [copiedShare, setCopiedShare] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);

  const storageKey = useMemo(() => {
    if (!puzzle) return null;
    if (puzzle.mode === "daily" && puzzle.date) {
      return `kkomantle_daily_${puzzle.date}`;
    }
    return null;
  }, [puzzle]);

  const loadPuzzle = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    setGuesses([]);
    setLatestWord(null);
    setSolved(false);
    setGaveUp(false);
    setAnswer(null);
    setNeighbors([]);
    try {
      let data: SoloPuzzle;
      if (customToken) {
        data = await api.loadCustom(customToken);
      } else if (modeParam === "random") {
        data = await api.getRandom();
      } else {
        data = await api.getDaily();
        // Restore daily progress if present
        if (data.date) {
          const raw = localStorage.getItem(`kkomantle_daily_${data.date}`);
          if (raw) {
            try {
              const saved = JSON.parse(raw);
              if (Array.isArray(saved.guesses)) {
                setGuesses(saved.guesses);
                if (saved.guesses.length > 0) {
                  setLatestWord(saved.guesses[saved.guesses.length - 1]);
                }
              }
              if (saved.solved) {
                setSolved(true);
                setAnswer(saved.answer || null);
                setNeighbors(saved.neighbors || []);
              }
              if (saved.gaveUp) {
                setGaveUp(true);
                setAnswer(saved.answer || null);
                setNeighbors(saved.neighbors || []);
              }
            } catch {
              // ignore corrupt storage
            }
          }
        }
      }
      setPuzzle(data);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "문제를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [customToken, modeParam]);

  useEffect(() => {
    loadPuzzle();
  }, [loadPuzzle]);

  // Persist daily progress
  useEffect(() => {
    if (!storageKey) return;
    localStorage.setItem(
      storageKey,
      JSON.stringify({ guesses, solved, gaveUp, answer, neighbors })
    );
  }, [storageKey, guesses, solved, gaveUp, answer, neighbors]);

  const triggerError = (msg: string) => {
    setErrorMsg(msg);
    setShake(true);
    setTimeout(() => setShake(false), 350);
  };

  const handleGuess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puzzle || solved || gaveUp || submitting) return;
    const word = input.trim();
    if (!word) return;

    const existing = guesses.find((g) => g.word === word);
    if (existing) {
      setLatestWord(existing);
      setInput("");
      triggerError(`'${word}'은(는) 이미 입력한 단어입니다 (#${existing.seq})`);
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await api.soloGuess(puzzle.puzzle_token, word);
      const entry: SoloGuessEntry = {
        seq: guesses.length + 1,
        word: res.word,
        is_correct: res.is_correct,
        score: res.score,
        raw_similarity: res.raw_similarity,
        rank: res.rank,
      };
      setGuesses((prev) => [...prev, entry]);
      setLatestWord(entry);
      setInput("");

      if (res.is_correct) {
        setSolved(true);
        setAnswer(res.answer || res.word);
        setNeighbors(res.top_neighbors || []);
      }
    } catch (err) {
      triggerError(
        err instanceof Error ? err.message : "단어 확인에 실패했습니다."
      );
    } finally {
      setSubmitting(false);
      inputRef.current?.focus();
    }
  };

  const handleHint = async () => {
    if (!puzzle || solved || gaveUp || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const ranked = guesses
        .map((g) => g.rank)
        .filter((r): r is number => r !== null);
      const bestRank = ranked.length > 0 ? Math.min(...ranked) : null;
      const hint = await api.soloHint(
        puzzle.puzzle_token,
        bestRank,
        guesses.map((g) => g.word)
      );
      const entry: SoloGuessEntry = {
        seq: guesses.length + 1,
        word: hint.word,
        is_correct: false,
        score: hint.score,
        raw_similarity: hint.raw_similarity,
        rank: hint.rank,
        isHint: true,
      };
      setGuesses((prev) => [...prev, entry]);
      setLatestWord(entry);
    } catch (err) {
      triggerError(err instanceof Error ? err.message : "힌트를 불러오지 못했습니다.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGiveUp = async () => {
    if (!puzzle || solved || gaveUp) return;
    if (!window.confirm("정말 포기하고 정답을 확인하시겠습니까?")) return;
    try {
      const res = await api.soloGiveUp(puzzle.puzzle_token);
      setGaveUp(true);
      setAnswer(res.answer);
      setNeighbors(res.top_neighbors || []);
    } catch (err) {
      triggerError(err instanceof Error ? err.message : "정답 조회에 실패했습니다.");
    }
  };

  const handleShareResult = async () => {
    if (!puzzle) return;
    const title =
      puzzle.mode === "daily"
        ? `꼬맨틀 #${puzzle.puzzle_number} (${puzzle.date})`
        : puzzle.mode === "custom"
        ? `${puzzle.creator || "친구"}님의 히든 워드 도전`
        : "꼬맨틀 무한 모드";
    const hintsUsed = guesses.filter((g) => g.isHint).length;
    const emojiBar = guesses
      .slice(-10)
      .map((g) => getScoreVisual(g.score, g.is_correct).emoji)
      .join("");
    const text = [
      `🔥 ${title}`,
      solved
        ? `✅ ${guesses.length}번 만에 정답!${
            hintsUsed > 0 ? ` (힌트 ${hintsUsed}회)` : ""
          }`
        : `🏳️ ${guesses.length}회 시도 후 포기`,
      emojiBar,
      window.location.href,
    ].join("\n");

    try {
      if (navigator.share) {
        await navigator.share({ title, text });
      } else {
        await navigator.clipboard.writeText(text);
        setCopiedShare(true);
        setTimeout(() => setCopiedShare(false), 2000);
      }
    } catch {
      await navigator.clipboard.writeText(text).catch(() => {});
      setCopiedShare(true);
    }
  };

  const sortedGuesses = useMemo(() => {
    const arr = [...guesses];
    if (sortBy === "score") {
      arr.sort((a, b) => b.score - a.score || b.seq - a.seq);
    } else {
      arr.sort((a, b) => b.seq - a.seq);
    }
    return arr;
  }, [guesses, sortBy]);

  const headerTitle = puzzle
    ? puzzle.mode === "daily"
      ? `오늘의 꼬맨틀 #${puzzle.puzzle_number}`
      : puzzle.mode === "custom"
      ? `${puzzle.creator || "친구"}의 출제 문제`
      : "꼬맨틀 무한 연습"
    : "꼬맨틀";

  return (
    <div className="flex flex-1 flex-col">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-[#090b10]/95 px-4 py-3 backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              onClick={() => router.push("/")}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="홈으로"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-sm font-bold text-white">{headerTitle}</h1>
              <p className="text-[11px] text-slate-400">
                시도 {guesses.length}회
                {puzzle ? ` · Top1 ${puzzle.top1_score.toFixed(1)}%` : ""}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {!solved && !gaveUp && puzzle && (
              <>
                <button
                  onClick={handleHint}
                  disabled={submitting}
                  className="flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-300 active:scale-95"
                >
                  <Lightbulb className="h-3.5 w-3.5" />
                  힌트
                </button>
                <button
                  onClick={handleGiveUp}
                  className="rounded-lg border border-slate-700 bg-slate-800/70 p-1.5 text-slate-400 hover:text-rose-300"
                  title="포기하기"
                >
                  <Flag className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            {puzzle?.mode === "random" && (
              <button
                onClick={loadPuzzle}
                className="flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 active:scale-95"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                새 문제
              </button>
            )}
          </div>
        </div>

        {/* Sticky Input Bar (stays visible above mobile keyboard) */}
        {!solved && !gaveUp && (
          <form
            onSubmit={handleGuess}
            className={`mt-3 flex gap-2 ${shake ? "animate-shake" : ""}`}
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading || submitting}
              placeholder="한글 명사를 입력하세요 (예: 우주, 커피)"
              enterKeyHint="send"
              className="flex-1 rounded-xl border border-slate-700 bg-[#121622] px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-emerald-400 placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={loading || submitting || !input.trim()}
              className="flex items-center justify-center rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition active:scale-95 disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        )}

        {errorMsg && (
          <p className="mt-2 text-xs font-medium text-rose-400">{errorMsg}</p>
        )}
      </header>

      {/* Main Content */}
      <div className="flex-1 px-4 pb-8 pt-4">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400">
            <Sparkles className="h-7 w-7 animate-pulse text-emerald-400" />
            <p className="mt-2 text-sm">숨겨진 단어를 준비하는 중...</p>
          </div>
        ) : (
          <>
            {/* Solved / Gave Up Banner */}
            {(solved || gaveUp) && answer && (
              <div
                className={`mb-5 rounded-2xl border p-4 ${
                  solved
                    ? "border-emerald-500/40 bg-emerald-950/30"
                    : "border-slate-700 bg-slate-900/70"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Trophy
                      className={`h-5 w-5 ${
                        solved ? "text-emerald-300" : "text-slate-400"
                      }`}
                    />
                    <span className="text-sm font-bold text-white">
                      {solved
                        ? `${guesses.length}번 만에 정답을 맞혔습니다!`
                        : "정답이 공개되었습니다"}
                    </span>
                  </div>
                </div>
                <div className="mt-3 rounded-xl bg-black/30 px-4 py-3 text-center">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400">
                    정답 단어
                  </span>
                  <p className="mt-0.5 text-2xl font-extrabold tracking-tight text-emerald-300">
                    {answer}
                  </p>
                </div>
                <div className="mt-3 flex gap-2">
                  <button
                    onClick={handleShareResult}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 active:scale-95"
                  >
                    {copiedShare ? (
                      <>
                        <Check className="h-4 w-4" /> 복사됨!
                      </>
                    ) : (
                      <>
                        <Share2 className="h-4 w-4" /> 결과 공유
                      </>
                    )}
                  </button>
                  <button
                    onClick={() => {
                      if (puzzle?.mode === "random") loadPuzzle();
                      else router.push("/solo?mode=random");
                    }}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 py-2.5 text-xs font-bold text-white active:scale-95"
                  >
                    <RefreshCw className="h-4 w-4" /> 무한 모드 도전
                  </button>
                </div>

                {neighbors.length > 0 && (
                  <div className="mt-4 border-t border-white/10 pt-3">
                    <p className="mb-2 text-xs font-semibold text-slate-400">
                      정답과 가장 가까운 연관어 Top {neighbors.length}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {neighbors.map((n) => (
                        <span
                          key={n.word}
                          className="rounded-lg border border-slate-700/80 bg-slate-900/90 px-2 py-1 text-xs text-slate-200"
                        >
                          <span className="mr-1 font-mono text-[10px] text-emerald-400">
                            {n.rank}위
                          </span>
                          {n.word}{" "}
                          <span className="font-mono text-[10px] text-slate-400">
                            {n.score.toFixed(1)}%
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Latest Guess Spotlight */}
            {latestWord && !solved && !gaveUp && (
              <div className="mb-4">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  방금 입력한 단어
                </p>
                <WordRow
                  word={latestWord.word}
                  score={latestWord.score}
                  rank={latestWord.rank}
                  seq={latestWord.seq}
                  isCorrect={latestWord.is_correct}
                  isNew
                  badgeText={latestWord.isHint ? "힌트" : undefined}
                />
              </div>
            )}

            {/* History Header */}
            {guesses.length > 0 ? (
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-400">
                    추측 기록 ({guesses.length})
                  </span>
                  <button
                    onClick={() =>
                      setSortBy((s) => (s === "score" ? "recent" : "score"))
                    }
                    className="flex items-center gap-1 rounded-lg bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-300"
                  >
                    <ArrowUpDown className="h-3 w-3" />
                    {sortBy === "score" ? "유사도순" : "최신순"}
                  </button>
                </div>
                <div className="flex flex-col gap-2">
                  {sortedGuesses.map((g) => (
                    <WordRow
                      key={g.word}
                      word={g.word}
                      score={g.score}
                      rank={g.rank}
                      seq={g.seq}
                      isCorrect={g.is_correct}
                      badgeText={g.isHint ? "힌트" : undefined}
                    />
                  ))}
                </div>
              </div>
            ) : (
              <div className="mt-8 rounded-2xl border border-dashed border-slate-800 bg-[#10141f] p-6 text-center">
                <p className="text-sm font-semibold text-slate-200">
                  첫 단어를 입력해 보세요!
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  AI가 정답과의 의미 유사도(0~100%)를 계산해 줍니다.
                  <br />
                  상위 1,000위 안에 들면 근접 순위도 함께 공개됩니다.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                  {["사람", "자연", "음식", "기술", "예술", "감정"].map(
                    (sample) => (
                      <button
                        key={sample}
                        onClick={() => {
                          setInput(sample);
                          inputRef.current?.focus();
                        }}
                        className="rounded-full border border-slate-700 bg-slate-800/70 px-3 py-1 text-xs text-slate-300 hover:border-emerald-500/50"
                      >
                        {sample}
                      </button>
                    )
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function SoloPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
          로딩 중...
        </div>
      }
    >
      <SoloGameInner />
    </Suspense>
  );
}
