"use client";

import { useMemo, useState } from "react";
import {
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Crown,
  Flag,
  Send,
  Sparkles,
} from "lucide-react";
import { formatTime, getScoreVisual } from "@/lib/theme";
import type { RoomStatePayload } from "@/lib/types";
import { WordRow } from "./WordRow";

interface Props {
  state: RoomStatePayload;
  remainingSec: number | null;
  sendAction: (action: string, payload?: Record<string, unknown>) => void;
}

export function VersusRaceView({ state, remainingSec, sendAction }: Props) {
  const race = state.race;
  const [input, setInput] = useState("");
  const [sortBy, setSortBy] = useState<"score" | "recent">("score");

  const me = state.players.find((p) => p.player_id === state.viewer_id);
  const opp = state.players.find((p) => p.player_id !== state.viewer_id);

  const sortedGuesses = useMemo(() => {
    if (!race) return [];
    const arr = [...race.my_guesses];
    if (sortBy === "score") {
      arr.sort((a, b) => b.score - a.score || b.seq - a.seq);
    } else {
      arr.sort((a, b) => b.seq - a.seq);
    }
    return arr;
  }, [race, sortBy]);

  if (!race) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const w = input.trim();
    if (!w) return;
    if (race.phase === "selecting") {
      sendAction("race_set_word", { word: w });
    } else if (race.phase === "racing") {
      sendAction("race_guess", { word: w });
    }
    setInput("");
  };

  // Phase: Selecting target for opponent
  if (race.phase === "selecting") {
    return (
      <div className="flex flex-1 flex-col gap-4 px-4 pb-8 pt-5">
        <div className="rounded-2xl border border-sky-500/35 bg-[#101a26] p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">
              상대방이 맞힐 단어를 출제하세요
            </h2>
            {remainingSec !== null && (
              <span className="flex items-center gap-1 rounded-full bg-slate-800 px-2.5 py-0.5 font-mono text-xs text-slate-200">
                <Clock className="h-3.5 w-3.5" />
                {formatTime(remainingSec)}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            양쪽 모두 단어를 확정하면 동시에 1:1 추리 레이스가 시작됩니다!
          </p>

          {race.i_submitted_word ? (
            <div className="mt-6 rounded-xl border border-emerald-500/30 bg-emerald-950/25 p-5 text-center">
              <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-400" />
              <p className="mt-2 text-sm font-bold text-white">
                출제 완료! 상대방의 선택을 기다리는 중...
              </p>
            </div>
          ) : state.config.selection_mode === "envelope" ? (
            <div className="mt-4 flex flex-col gap-2">
              {race.my_envelope.map((w, idx) => (
                <button
                  key={w}
                  onClick={() => sendAction("race_set_word", { word: w })}
                  className="flex items-center justify-between rounded-xl border border-slate-700 bg-slate-900/90 px-4 py-3 text-left transition hover:border-sky-400 active:scale-[0.98]"
                >
                  <span className="flex items-center gap-3">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-sky-500/20 font-mono text-xs font-bold text-sky-300">
                      {idx + 1}
                    </span>
                    <span className="text-base font-bold text-white">{w}</span>
                  </span>
                  <span className="text-xs font-semibold text-sky-300">
                    출제 →
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-4 flex gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="상대에게 낼 한글 명사 입력"
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-sm text-white outline-none focus:border-sky-400"
                autoFocus
              />
              <button
                type="submit"
                className="rounded-xl bg-sky-500 px-4 py-3 text-sm font-bold text-slate-950 active:scale-95"
              >
                확정
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // Phase: Finished
  if (race.phase === "finished" || state.status === "finished") {
    const winner = state.players.find((p) => p.player_id === race.winner_id);
    const iWon = race.winner_id === state.viewer_id;
    return (
      <div className="flex flex-1 flex-col gap-4 px-4 pb-8 pt-5">
        <div className="rounded-2xl border border-amber-500/40 bg-gradient-to-b from-amber-950/35 to-[#121622] p-5 text-center">
          <Crown
            className={`mx-auto h-9 w-9 ${
              iWon ? "text-amber-300" : "text-slate-400"
            }`}
          />
          <h2 className="mt-2 text-2xl font-extrabold text-white">
            {winner ? `${winner.nickname} 승리!` : "무승부!"}
          </h2>
          {race.win_reason && (
            <p className="mt-1 text-xs text-slate-300">{race.win_reason}</p>
          )}

          {race.revealed_targets && (
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              {state.players.map((p) => (
                <div
                  key={p.player_id}
                  className="rounded-xl border border-slate-800 bg-slate-900/80 p-3"
                >
                  <p className="text-[11px] text-slate-400">
                    {p.nickname}의 정답
                  </p>
                  <p className="mt-1 text-lg font-black text-emerald-300">
                    {race.revealed_targets?.[p.player_id] || "-"}
                  </p>
                </div>
              ))}
            </div>
          )}

          <button
            onClick={() => sendAction("rematch")}
            className="mt-5 w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 active:scale-95"
          >
            대기실로 돌아가기 (리매치)
          </button>
        </div>
      </div>
    );
  }

  // Phase: Racing
  const myProg = race.my_progress;
  const oppProg = race.opponent_progress;
  const myVis = getScoreVisual(myProg.best_score || 0);
  const oppVis = getScoreVisual(oppProg.best_score || 0);
  const latest =
    race.my_guesses.length > 0
      ? race.my_guesses[race.my_guesses.length - 1]
      : null;

  return (
    <div className="flex flex-1 flex-col">
      {/* Live Head-to-Head Temperature Bar */}
      <div className="sticky top-[53px] z-10 border-b border-slate-800/80 bg-[#0c0f17]/95 px-4 py-3 backdrop-blur-md">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-bold text-sky-300">
            <Sparkles className="h-3.5 w-3.5" />
            1:1 서로 맞추기 레이스
          </span>
          <div className="flex items-center gap-2">
            {remainingSec !== null && (
              <span className="flex items-center gap-1 rounded-full bg-slate-800 px-2.5 py-0.5 font-mono text-xs font-bold text-slate-200">
                <Clock className="h-3.5 w-3.5" />
                {formatTime(remainingSec)}
              </span>
            )}
            <button
              onClick={() => {
                if (window.confirm("정말 기권하시겠습니까?")) {
                  sendAction("race_give_up");
                }
              }}
              className="rounded-lg border border-slate-700 p-1 text-slate-400 hover:text-rose-300"
              title="기권"
            >
              <Flag className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Live Progress Comparison */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-emerald-500/30 bg-slate-900/80 p-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="truncate font-bold text-white">
                {me?.nickname || "나"}
              </span>
              <span className={`font-mono font-bold ${myVis.text}`}>
                {(myProg.best_score || 0).toFixed(1)}%
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full rounded-full bg-gradient-to-r transition-all duration-500 ${myVis.bar}`}
                style={{ width: `${Math.max(3, myProg.best_score || 0)}%` }}
              />
            </div>
            <p className="mt-1 text-[10px] text-slate-400">
              시도 {myProg.attempts || 0}회
              {myProg.best_rank ? ` · 최고 ${myProg.best_rank}위` : ""}
            </p>
          </div>

          <div className="rounded-xl border border-rose-500/30 bg-slate-900/80 p-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="truncate font-bold text-slate-200">
                {opp?.nickname || "상대"}
              </span>
              <span className={`font-mono font-bold ${oppVis.text}`}>
                {(oppProg.best_score || 0).toFixed(1)}%
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full rounded-full bg-gradient-to-r transition-all duration-500 ${oppVis.bar}`}
                style={{ width: `${Math.max(3, oppProg.best_score || 0)}%` }}
              />
            </div>
            <p className="mt-1 text-[10px] text-slate-400">
              시도 {oppProg.attempts || 0}회
              {oppProg.best_rank ? ` · 최고 ${oppProg.best_rank}위` : ""}
            </p>
          </div>
        </div>

        {/* Input */}
        <form onSubmit={handleSubmit} className="mt-2.5 flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="단어를 입력해 정답을 찾으세요"
            enterKeyHint="send"
            className="flex-1 rounded-xl border border-slate-700 bg-[#121622] px-3.5 py-2.5 text-sm text-white outline-none focus:border-sky-400"
          />
          <button
            type="submit"
            disabled={!input.trim()}
            className="rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-bold text-slate-950 active:scale-95 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>

      {/* My Guesses */}
      <div className="flex flex-1 flex-col gap-3 px-4 pb-8 pt-3">
        {latest && (
          <div>
            <p className="mb-1 text-[11px] font-semibold text-slate-400">
              최근 입력
            </p>
            <WordRow
              word={latest.word}
              score={latest.score}
              rank={latest.rank}
              seq={latest.seq}
              isNew
            />
          </div>
        )}

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400">
              내 추측 기록 ({race.my_guesses.length})
            </span>
            <button
              onClick={() =>
                setSortBy((s) => (s === "score" ? "recent" : "score"))
              }
              className="flex items-center gap-1 rounded-lg bg-slate-800/80 px-2.5 py-1 text-[11px] text-slate-300"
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
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
