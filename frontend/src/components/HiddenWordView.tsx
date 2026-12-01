"use client";

import { useMemo, useState } from "react";
import {
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Crown,
  Eye,
  EyeOff,
  Flame,
  Send,
  Shield,
  Sparkles,
  Swords,
  Zap,
} from "lucide-react";
import { formatTime } from "@/lib/theme";
import type { RoomStatePayload } from "@/lib/types";
import { WordRow } from "./WordRow";

interface Props {
  state: RoomStatePayload;
  remainingSec: number | null;
  sendAction: (action: string, payload?: Record<string, unknown>) => void;
}

export function HiddenWordView({ state, remainingSec, sendAction }: Props) {
  const turn = state.hidden_word_turn;
  const [wordInput, setWordInput] = useState("");
  const [hideSecret, setHideSecret] = useState(false);
  const [sortBy, setSortBy] = useState<"recent" | "score">("recent");
  const [memo, setMemo] = useState("");

  const me = state.players.find((p) => p.player_id === state.viewer_id);
  const opp = state.players.find((p) => p.player_id !== state.viewer_id);

  const nameOf = (pid: string) =>
    state.players.find((p) => p.player_id === pid)?.nickname || "플레이어";

  const sortedHints = useMemo(() => {
    if (!turn) return [];
    const arr = [...turn.hints];
    if (sortBy === "score") {
      arr.sort((a, b) => b.score - a.score || b.seq - a.seq);
    } else {
      arr.sort((a, b) => b.seq - a.seq);
    }
    return arr;
  }, [turn, sortBy]);

  if (!turn) return null;

  const isSetter = turn.role === "setter";
  const isUrgent = remainingSec !== null && remainingSec <= 12;

  const handleSubmitWord = (e: React.FormEvent) => {
    e.preventDefault();
    const w = wordInput.trim();
    if (!w) return;
    if (turn.phase === "selecting" && isSetter) {
      sendAction("hw_select_word", { word: w });
    } else if (turn.phase === "hinting" && isSetter) {
      sendAction("hw_submit_hint", { word: w });
    } else if (turn.phase === "guessing" && !isSetter) {
      sendAction("hw_submit_guess", { word: w });
    }
    setWordInput("");
  };

  // Final Match Finished Recap
  if (state.status === "finished") {
    const sorted = [...state.players].sort((a, b) => b.score - a.score);
    const isDraw = sorted.length >= 2 && sorted[0].score === sorted[1].score;
    const winner = sorted[0];
    return (
      <div className="flex flex-1 flex-col gap-4 px-4 pb-8 pt-4">
        <div className="rounded-2xl border border-amber-500/40 bg-gradient-to-b from-amber-950/35 to-[#121622] p-5 text-center">
          <Crown className="mx-auto h-9 w-9 text-amber-300" />
          <p className="mt-2 text-xs font-bold uppercase tracking-widest text-amber-300">
            MATCH COMPLETE
          </p>
          <h2 className="mt-1 text-2xl font-extrabold text-white">
            {isDraw ? "박빙의 무승부!" : `${winner.nickname} 승리!`}
          </h2>
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            {state.players.map((p) => (
              <div
                key={p.player_id}
                className={`rounded-xl border p-3 ${
                  !isDraw && p.player_id === winner.player_id
                    ? "border-amber-400/50 bg-amber-500/10"
                    : "border-slate-800 bg-slate-900/70"
                }`}
              >
                <p className="truncate text-xs text-slate-400">{p.nickname}</p>
                <p className="mt-0.5 font-mono text-2xl font-black text-white">
                  {p.score}
                  <span className="ml-0.5 text-xs font-normal text-slate-400">
                    점
                  </span>
                </p>
              </div>
            ))}
          </div>
          <button
            onClick={() => sendAction("rematch")}
            className="mt-4 w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 active:scale-95 transition"
          >
            대기실로 돌아가기 (리매치)
          </button>
        </div>

        {/* Turn-by-turn History */}
        {state.history && state.history.length > 0 && (
          <div className="flex flex-col gap-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              전체 라운드 복기
            </h3>
            {state.history.map((h) => (
              <div
                key={h.turn_number}
                className="rounded-xl border border-slate-800 bg-[#121622] p-3.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-300">
                    R{h.round_num} 턴 {h.turn_number}
                    {h.multiplier > 1 && (
                      <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                        ×{h.multiplier}
                      </span>
                    )}
                  </span>
                  <span className="font-bold text-emerald-300">
                    정답: {h.hidden_word}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  출제 {nameOf(h.setter_id)} (+{h.setter_points}점) · 유추{" "}
                  {nameOf(h.guesser_id)} (+{h.guesser_points}점)
                  {h.ended_by_95 ? " · 🔥 95% 룰 발동" : ""}
                </p>
                {h.hints.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {h.hints.map((ht) => (
                      <span
                        key={ht.seq}
                        className="rounded-md bg-slate-800/90 px-2 py-0.5 text-[11px] text-slate-300"
                      >
                        {ht.word}{" "}
                        <span className="font-mono text-amber-300">
                          {ht.score.toFixed(0)}%
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col">
      {/* Compact Scoreboard + Timer */}
      <div className="sticky top-[53px] z-10 border-b border-slate-800/80 bg-[#0c0f17]/95 px-4 py-2.5 backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-xs font-bold text-white">
              R{turn.round_num} · {turn.turn_number}/{turn.total_turns}
            </span>
            {turn.multiplier > 1 && (
              <span className="rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-extrabold text-amber-300">
                승점 ×{turn.multiplier}
              </span>
            )}
          </div>
          {remainingSec !== null && (
            <div
              className={`flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-xs font-bold ${
                isUrgent
                  ? "animate-pulse bg-rose-500/25 text-rose-300"
                  : "bg-slate-800 text-slate-200"
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              {formatTime(remainingSec)}
            </div>
          )}
        </div>

        {/* Scores */}
        <div className="mt-2 grid grid-cols-2 gap-2">
          {[me, opp].filter(Boolean).map((p) => {
            if (!p) return null;
            const roleLabel =
              p.player_id === turn.setter_id ? "출제(수비)" : "유추(공격)";
            const isMe = p.player_id === state.viewer_id;
            return (
              <div
                key={p.player_id}
                className={`flex items-center justify-between rounded-xl border px-2.5 py-1.5 ${
                  isMe
                    ? "border-emerald-500/35 bg-emerald-950/20"
                    : "border-slate-800 bg-slate-900/60"
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-white">
                    {p.nickname}
                  </p>
                  <p className="text-[10px] text-slate-400">{roleLabel}</p>
                </div>
                <span className="font-mono text-base font-black text-amber-300">
                  {p.score}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Turn Body */}
      <div className="flex flex-1 flex-col gap-4 px-4 pb-8 pt-4">
        {/* PHASE 1: SELECTING */}
        {turn.phase === "selecting" && (
          <>
            {isSetter ? (
              <div className="rounded-2xl border border-rose-500/35 bg-[#151221] p-4">
                <div className="flex items-center gap-2 text-rose-300">
                  <Shield className="h-5 w-5" />
                  <h2 className="text-base font-bold">
                    이번 턴의 히든 워드를 고르세요
                  </h2>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {state.config.selection_mode === "envelope"
                    ? "단어 봉투 5개 중 상대방이 맞히기 까다로운 1개를 선택하세요."
                    : "사전에 등록된 한국어 명사 중 원하는 단어를 직접 입력하세요."}
                </p>

                {state.config.selection_mode === "envelope" ? (
                  <div className="mt-4 grid grid-cols-1 gap-2.5">
                    {turn.envelope.map((word, idx) => (
                      <button
                        key={word}
                        onClick={() => sendAction("hw_select_word", { word })}
                        className="flex items-center justify-between rounded-xl border border-slate-700/80 bg-slate-900/90 px-4 py-3.5 text-left transition hover:border-rose-400 active:scale-[0.98]"
                      >
                        <span className="flex items-center gap-3">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-rose-500/20 font-mono text-xs font-bold text-rose-300">
                            {idx + 1}
                          </span>
                          <span className="text-base font-bold text-white">
                            {word}
                          </span>
                        </span>
                        <span className="text-xs font-semibold text-rose-300">
                          선택 →
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <form onSubmit={handleSubmitWord} className="mt-4 flex gap-2">
                    <input
                      type="text"
                      value={wordInput}
                      onChange={(e) => setWordInput(e.target.value)}
                      placeholder="히든 워드 입력 (예: 오로라)"
                      className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-3 text-sm text-white outline-none focus:border-rose-400"
                      autoFocus
                    />
                    <button
                      type="submit"
                      className="rounded-xl bg-rose-500 px-4 py-3 text-sm font-bold text-white active:scale-95"
                    >
                      확정
                    </button>
                  </form>
                )}
              </div>
            ) : (
              <div className="my-auto rounded-2xl border border-slate-800 bg-[#121622] p-6 text-center">
                <Sparkles className="mx-auto h-8 w-8 animate-pulse text-amber-300" />
                <h2 className="mt-3 text-base font-bold text-white">
                  {nameOf(turn.setter_id)}님이 히든 워드를 고르는 중...
                </h2>
                <p className="mt-1.5 text-xs text-slate-400">
                  당신은 이번 턴 <strong className="text-emerald-300">유추자(공격)</strong>입니다.
                  <br />
                  곧 출제자의 힌트와 AI 유사도가 공개됩니다!
                </p>
              </div>
            )}
          </>
        )}

        {/* PHASE 2: HINTING */}
        {turn.phase === "hinting" && (
          <>
            {/* Setter's secret word banner + input */}
            {isSetter ? (
              <div className="rounded-2xl border border-rose-500/40 bg-[#18121f] p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-semibold text-rose-300">
                      내 히든 워드 (비공개)
                    </span>
                    <p className="mt-0.5 text-2xl font-black tracking-tight text-white">
                      {hideSecret ? "● ● ● ●" : turn.hidden_word}
                    </p>
                  </div>
                  <button
                    onClick={() => setHideSecret((v) => !v)}
                    className="rounded-xl border border-slate-700 bg-slate-900/80 p-2.5 text-slate-300"
                    title="단어 가리기"
                  >
                    {hideSecret ? (
                      <Eye className="h-4 w-4" />
                    ) : (
                      <EyeOff className="h-4 w-4" />
                    )}
                  </button>
                </div>

                <form onSubmit={handleSubmitWord} className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={wordInput}
                    onChange={(e) => setWordInput(e.target.value)}
                    placeholder={`힌트 입력 (${turn.hints.length}/${state.config.max_hints})`}
                    enterKeyHint="send"
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-rose-400"
                  />
                  <button
                    type="submit"
                    disabled={!wordInput.trim()}
                    className="rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-bold text-white active:scale-95 disabled:opacity-40"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>

                <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-400">
                    {state.config.threshold_95
                      ? "⚠️ 95% 이상 달성 시 즉시 유추 단계로 전환"
                      : `최대 ${state.config.max_hints}개 힌트 제시 가능`}
                  </span>
                  {turn.hints.length >= 1 && (
                    <button
                      onClick={() => sendAction("hw_finish_hints")}
                      className="shrink-0 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-bold text-amber-300 active:scale-95"
                    >
                      힌트 종료 →
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-emerald-500/30 bg-[#101920] p-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-emerald-300">
                    <Flame className="h-4 w-4 animate-pulse" />
                    <span className="text-xs font-bold">
                      힌트 수신 중 ({turn.hints.length}/{state.config.max_hints})
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    출제: {nameOf(turn.setter_id)}
                  </span>
                </div>
                <input
                  type="text"
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="개인 추리 메모 (상대방에게 보이지 않아요)"
                  className="mt-2.5 w-full rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs text-slate-200 outline-none focus:border-emerald-500/50 placeholder:text-slate-600"
                />
              </div>
            )}

            {/* Hints Feed */}
            <HintsList
              hints={sortedHints}
              sortBy={sortBy}
              onToggleSort={() =>
                setSortBy((s) => (s === "recent" ? "score" : "recent"))
              }
            />
          </>
        )}

        {/* PHASE 3: GUESSING */}
        {turn.phase === "guessing" && (
          <>
            {turn.ended_by_95 && (
              <div className="animate-glow-95 flex items-center gap-2 rounded-xl border border-rose-500/60 bg-rose-950/45 px-3.5 py-2.5 text-xs font-bold text-rose-200">
                <Zap className="h-4 w-4 shrink-0 text-amber-300" />
                <span>유사도 95% 돌파! 즉시 정답 유추 단계가 시작되었습니다!</span>
              </div>
            )}

            {/* Attempts Indicator + Guess Input */}
            <div className="rounded-2xl border border-emerald-500/40 bg-[#111b22] p-4">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-sm font-bold text-white">
                  <Swords className="h-4 w-4 text-emerald-400" />
                  {isSetter
                    ? `${nameOf(turn.guesser_id)}님이 추리 중...`
                    : "히든 워드를 맞히세요!"}
                </span>
                <div className="flex items-center gap-1">
                  {Array.from({ length: state.config.max_guesses }).map(
                    (_, i) => {
                      const used = i < turn.guesses.length;
                      return (
                        <span
                          key={i}
                          className={`h-2.5 w-6 rounded-full ${
                            used ? "bg-rose-500" : "bg-emerald-400"
                          }`}
                        />
                      );
                    }
                  )}
                </div>
              </div>

              {isSetter && (
                <p className="mt-1.5 text-xs text-slate-400">
                  내 히든 워드:{" "}
                  <strong className="text-rose-300">
                    {hideSecret ? "● ● ● ●" : turn.hidden_word}
                  </strong>
                </p>
              )}

              {!isSetter && (
                <form onSubmit={handleSubmitWord} className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={wordInput}
                    onChange={(e) => setWordInput(e.target.value)}
                    placeholder={`${turn.guesses.length + 1}차 정답 도전!`}
                    enterKeyHint="send"
                    className="flex-1 rounded-xl border border-emerald-500/50 bg-slate-950 px-3.5 py-3 text-sm font-semibold text-white outline-none focus:border-emerald-400"
                    autoFocus
                  />
                  <button
                    type="submit"
                    disabled={!wordInput.trim()}
                    className="rounded-xl bg-emerald-500 px-5 py-3 text-sm font-extrabold text-slate-950 active:scale-95 disabled:opacity-40"
                  >
                    제출
                  </button>
                </form>
              )}

              {/* Wrong guesses log */}
              {turn.guesses.length > 0 && (
                <div className="mt-3 flex flex-col gap-1.5 border-t border-white/10 pt-3">
                  {turn.guesses.map((g) => (
                    <div
                      key={g.attempt}
                      className="flex items-center justify-between rounded-lg bg-slate-900/90 px-3 py-2 text-xs"
                    >
                      <span>
                        <span className="mr-2 font-mono text-slate-500">
                          {g.attempt}차
                        </span>
                        <span className="font-bold text-rose-300 line-through">
                          {g.word}
                        </span>
                      </span>
                      <span className="font-mono text-slate-300">
                        {g.score !== null
                          ? `유사도 ${g.score.toFixed(1)}%`
                          : "오답"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Hints reference */}
            <HintsList
              hints={sortedHints}
              sortBy={sortBy}
              onToggleSort={() =>
                setSortBy((s) => (s === "recent" ? "score" : "recent"))
              }
            />
          </>
        )}

        {/* PHASE 4: TURN RESULT */}
        {turn.phase === "turn_result" && (
          <div className="rounded-2xl border border-amber-500/35 bg-[#141824] p-5 text-center">
            <span className="inline-block rounded-full bg-slate-800 px-3 py-1 text-xs font-bold text-slate-300">
              R{turn.round_num} 턴 {turn.turn_number} 종료
            </span>
            <h2 className="mt-3 text-xl font-extrabold text-white">
              {turn.outcome === "guessed"
                ? `${nameOf(turn.guesser_id)} 정답 적중!`
                : `${nameOf(turn.setter_id)} 완벽 방어 성공!`}
            </h2>

            <div className="mt-4 rounded-xl bg-black/40 px-4 py-3">
              <p className="text-[11px] text-slate-400">히든 워드</p>
              <p className="mt-0.5 text-3xl font-black text-emerald-300">
                {turn.hidden_word}
              </p>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-slate-400">
                  출제 ({nameOf(turn.setter_id)})
                </p>
                <p className="mt-1 font-mono text-lg font-black text-rose-300">
                  +{turn.setter_points}점
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-slate-400">
                  유추 ({nameOf(turn.guesser_id)})
                </p>
                <p className="mt-1 font-mono text-lg font-black text-emerald-300">
                  +{turn.guesser_points}점
                </p>
              </div>
            </div>

            <button
              onClick={() => sendAction("hw_next_turn")}
              disabled={turn.next_ready.includes(state.viewer_id)}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-extrabold text-slate-950 transition active:scale-95 disabled:bg-slate-700 disabled:text-slate-300"
            >
              {turn.next_ready.includes(state.viewer_id) ? (
                <>
                  <CheckCircle2 className="h-4 w-4" /> 상대방 확인 대기 중...
                </>
              ) : (
                "다음 턴 진행 (공수 교대)"
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function HintsList({
  hints,
  sortBy,
  onToggleSort,
}: {
  hints: NonNullable<RoomStatePayload["hidden_word_turn"]>["hints"];
  sortBy: "recent" | "score";
  onToggleSort: () => void;
}) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-bold text-slate-400">
          공개된 힌트 ({hints.length})
        </span>
        {hints.length > 1 && (
          <button
            onClick={onToggleSort}
            className="flex items-center gap-1 rounded-lg bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-300"
          >
            <ArrowUpDown className="h-3 w-3" />
            {sortBy === "score" ? "유사도순" : "최신순"}
          </button>
        )}
      </div>
      {hints.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/30 p-6 text-center text-xs text-slate-500">
          아직 공개된 힌트가 없습니다.
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {hints.map((h) => (
            <WordRow
              key={`${h.seq}-${h.word}`}
              word={h.word}
              score={h.score}
              rank={h.rank}
              seq={h.seq}
              badgeText={h.auto ? "자동" : h.is_95_plus ? "95%+" : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}
