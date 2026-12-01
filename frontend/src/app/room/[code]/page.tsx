"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  Play,
  Settings2,
  Share2,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import {
  getOrCreatePlayerId,
  getStoredNickname,
  getWsBase,
  setStoredNickname,
} from "@/lib/api";
import type { RoomConfig, RoomStatePayload } from "@/lib/types";
import { HiddenWordView } from "@/components/HiddenWordView";
import { VersusRaceView } from "@/components/VersusRaceView";

export default function RoomPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = use(params);
  const roomCode = code.toUpperCase();
  const router = useRouter();

  const [state, setState] = useState<RoomStatePayload | null>(null);
  const [connected, setConnected] = useState(false);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; level: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [remainingSec, setRemainingSec] = useState<number | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const timeOffsetRef = useRef<number>(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string, level = "info") => {
    setToast({ msg, level });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3500);
  }, []);

  const sendAction = useCallback(
    (action: string, payload: Record<string, unknown> = {}) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ action, ...payload }));
      }
    },
    []
  );

  // Connect WebSocket with auto-reconnect
  useEffect(() => {
    let closedByUnmount = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingInterval: ReturnType<typeof setInterval> | null = null;

    const pid = getOrCreatePlayerId();
    let nick = getStoredNickname();
    if (!nick) {
      nick = `플레이어${Math.floor(100 + Math.random() * 900)}`;
      setStoredNickname(nick);
    }

    const connect = () => {
      if (closedByUnmount) return;
      const wsUrl = `${getWsBase()}/ws/rooms/${encodeURIComponent(
        roomCode
      )}?player_id=${encodeURIComponent(pid)}&nickname=${encodeURIComponent(
        nick
      )}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        pingInterval = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ action: "ping" }));
          }
        }, 15000);
      };

      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(evt.data);
          if (data.type === "state") {
            if (typeof data.server_time === "number") {
              timeOffsetRef.current = data.server_time - Date.now() / 1000;
            }
            setState(data as RoomStatePayload);
          } else if (data.type === "error") {
            showToast(data.message, "error");
          } else if (data.type === "toast") {
            showToast(data.message, data.level || "info");
          } else if (data.type === "fatal_error") {
            setFatalError(data.message);
            closedByUnmount = true;
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (pingInterval) clearInterval(pingInterval);
        if (!closedByUnmount) {
          reconnectTimer = setTimeout(connect, 2000);
        }
      };
    };

    connect();

    return () => {
      closedByUnmount = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingInterval) clearInterval(pingInterval);
      wsRef.current?.close();
    };
  }, [roomCode, showToast]);

  // Synchronized countdown timer
  useEffect(() => {
    const endsAt =
      state?.config.mode === "hidden_word"
        ? state.hidden_word_turn?.phase_ends_at ?? null
        : state?.race?.phase_ends_at ?? null;

    if (!endsAt) {
      setRemainingSec(null);
      return;
    }

    const tick = () => {
      const serverNow = Date.now() / 1000 + timeOffsetRef.current;
      setRemainingSec(Math.max(0, endsAt - serverNow));
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [
    state?.config.mode,
    state?.hidden_word_turn?.phase_ends_at,
    state?.race?.phase_ends_at,
  ]);

  const handleShareRoom = async () => {
    const url = window.location.href;
    const text = `히든 워드 × 꼬맨틀 1:1 대결에 초대합니다! (방 코드: ${roomCode})`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "히든 워드 1:1 초대", text, url });
      } else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      await navigator.clipboard.writeText(url).catch(() => {});
      setCopied(true);
    }
  };

  const updateConfig = (patch: Partial<RoomConfig>) => {
    sendAction("update_config", { config: patch });
  };

  if (fatalError) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <p className="text-base font-bold text-rose-300">{fatalError}</p>
        <button
          onClick={() => router.push("/")}
          className="mt-4 rounded-xl bg-slate-800 px-5 py-2.5 text-sm font-bold text-white"
        >
          홈으로 돌아가기
        </button>
      </div>
    );
  }

  const isHost = state?.host_id === state?.viewer_id;
  const me = state?.players.find((p) => p.player_id === state.viewer_id);

  return (
    <div className="flex flex-1 flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-800/80 bg-[#090b10]/95 px-4 py-3 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <button
            onClick={() => router.push("/")}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-black tracking-widest text-white">
                {roomCode}
              </span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                {state?.config.mode === "versus_race"
                  ? "서로 맞추기"
                  : "히든 워드"}
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {connected ? (
            <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-400">
              <Wifi className="h-3.5 w-3.5" /> 연결됨
            </span>
          ) : (
            <span className="flex items-center gap-1 text-[11px] font-medium text-amber-400">
              <WifiOff className="h-3.5 w-3.5 animate-pulse" /> 재연결 중
            </span>
          )}
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed left-1/2 top-16 z-50 w-[92%] max-w-sm -translate-x-1/2">
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-center text-xs font-bold shadow-xl backdrop-blur-md ${
              toast.level === "error"
                ? "border-rose-500/60 bg-rose-950/90 text-rose-100"
                : toast.level === "warning"
                ? "border-amber-500/60 bg-amber-950/90 text-amber-100"
                : "border-emerald-500/50 bg-slate-900/95 text-emerald-200"
            }`}
          >
            {toast.msg}
          </div>
        </div>
      )}

      {!state ? (
        <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
          방 정보를 불러오는 중...
        </div>
      ) : state.status === "waiting" ? (
        /* ================= LOBBY VIEW ================= */
        <div className="flex flex-1 flex-col gap-4 px-4 pb-8 pt-5">
          {/* Invite Card */}
          <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-[#121e24] to-[#111521] p-4 text-center">
            <p className="text-xs font-semibold text-slate-400">
              친구에게 초대 코드나 링크를 공유하세요
            </p>
            <p className="mt-1 font-mono text-3xl font-black tracking-[0.22em] text-white">
              {roomCode}
            </p>
            <button
              onClick={handleShareRoom}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-2.5 text-xs font-extrabold text-slate-950 active:scale-95 transition"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" /> 초대 링크 복사 완료!
                </>
              ) : (
                <>
                  <Share2 className="h-4 w-4" /> 초대 링크 공유 / 복사
                </>
              )}
            </button>
          </div>

          {/* Players */}
          <div className="rounded-2xl border border-slate-800 bg-[#121622] p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-300">
                <Users className="h-4 w-4 text-emerald-400" />
                참가자 ({state.players.length}/2)
              </span>
            </div>
            <div className="flex flex-col gap-2">
              {[0, 1].map((slot) => {
                const p = state.players[slot];
                if (!p) {
                  return (
                    <div
                      key={slot}
                      className="flex items-center justify-between rounded-xl border border-dashed border-slate-700 bg-slate-900/40 px-3.5 py-3 text-xs text-slate-500"
                    >
                      <span>상대방 입장 대기 중...</span>
                      <Copy className="h-3.5 w-3.5 opacity-40" />
                    </div>
                  );
                }
                return (
                  <div
                    key={p.player_id}
                    className="flex items-center justify-between rounded-xl border border-slate-700/80 bg-slate-900/80 px-3.5 py-3"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          p.connected ? "bg-emerald-400" : "bg-slate-600"
                        }`}
                      />
                      <span className="text-sm font-bold text-white">
                        {p.nickname}
                        {p.player_id === state.viewer_id && (
                          <span className="ml-1 text-[11px] font-normal text-emerald-400">
                            (나)
                          </span>
                        )}
                      </span>
                      {p.is_host && (
                        <Crown className="h-3.5 w-3.5 text-amber-300" />
                      )}
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        p.is_host
                          ? "bg-amber-500/15 text-amber-300"
                          : p.ready
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {p.is_host ? "방장" : p.ready ? "준비 완료" : "대기 중"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Game Settings */}
          <div className="rounded-2xl border border-slate-800 bg-[#121622] p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-300">
                <Settings2 className="h-4 w-4 text-slate-400" />
                게임 규칙 설정
              </span>
              {!isHost && (
                <span className="text-[11px] text-slate-500">방장 전용</span>
              )}
            </div>

            <div className="flex flex-col gap-3 text-xs">
              {/* Mode Switch */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">게임 모드</span>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-900 p-1">
                  <button
                    disabled={!isHost}
                    onClick={() => updateConfig({ mode: "hidden_word" })}
                    className={`rounded-md px-2.5 py-1 font-bold transition ${
                      state.config.mode === "hidden_word"
                        ? "bg-rose-500 text-white"
                        : "text-slate-400"
                    }`}
                  >
                    히든 워드
                  </button>
                  <button
                    disabled={!isHost}
                    onClick={() => updateConfig({ mode: "versus_race" })}
                    className={`rounded-md px-2.5 py-1 font-bold transition ${
                      state.config.mode === "versus_race"
                        ? "bg-sky-500 text-slate-950"
                        : "text-slate-400"
                    }`}
                  >
                    서로 맞추기
                  </button>
                </div>
              </div>

              {/* Word Selection */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">단어 출제 방식</span>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-900 p-1">
                  <button
                    disabled={!isHost}
                    onClick={() => updateConfig({ selection_mode: "envelope" })}
                    className={`rounded-md px-2.5 py-1 font-semibold ${
                      state.config.selection_mode === "envelope"
                        ? "bg-slate-700 text-white"
                        : "text-slate-400"
                    }`}
                  >
                    봉투 5개 택1
                  </button>
                  <button
                    disabled={!isHost}
                    onClick={() => updateConfig({ selection_mode: "free" })}
                    className={`rounded-md px-2.5 py-1 font-semibold ${
                      state.config.selection_mode === "free"
                        ? "bg-slate-700 text-white"
                        : "text-slate-400"
                    }`}
                  >
                    자유 입력
                  </button>
                </div>
              </div>

              {state.config.mode === "hidden_word" ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">라운드 수 (R2 ×2배)</span>
                    <div className="flex gap-1">
                      {[1, 2].map((r) => (
                        <button
                          key={r}
                          disabled={!isHost}
                          onClick={() => updateConfig({ total_rounds: r })}
                          className={`rounded-lg px-3 py-1 font-mono font-bold ${
                            state.config.total_rounds === r
                              ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50"
                              : "bg-slate-900 text-slate-400"
                          }`}
                        >
                          {r}R
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">최대 힌트 수</span>
                    <div className="flex gap-1">
                      {[5, 8, 10].map((n) => (
                        <button
                          key={n}
                          disabled={!isHost}
                          onClick={() => updateConfig({ max_hints: n })}
                          className={`rounded-lg px-2.5 py-1 font-mono font-bold ${
                            state.config.max_hints === n
                              ? "bg-slate-700 text-white"
                              : "bg-slate-900 text-slate-400"
                          }`}
                        >
                          {n}개
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">
                      95% 도달 시 즉시 종료 룰
                    </span>
                    <button
                      disabled={!isHost}
                      onClick={() =>
                        updateConfig({
                          threshold_95: !state.config.threshold_95,
                        })
                      }
                      className={`rounded-full px-3 py-1 font-bold ${
                        state.config.threshold_95
                          ? "bg-rose-500/25 text-rose-300 ring-1 ring-rose-500/50"
                          : "bg-slate-800 text-slate-500"
                      }`}
                    >
                      {state.config.threshold_95 ? "ON" : "OFF"}
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">문제 방식</span>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-900 p-1">
                    <button
                      disabled={!isHost}
                      onClick={() => updateConfig({ word_source: "cross" })}
                      className={`rounded-md px-2.5 py-1 font-semibold ${
                        state.config.word_source === "cross"
                          ? "bg-slate-700 text-white"
                          : "text-slate-400"
                      }`}
                    >
                      서로 출제
                    </button>
                    <button
                      disabled={!isHost}
                      onClick={() => updateConfig({ word_source: "common" })}
                      className={`rounded-md px-2.5 py-1 font-semibold ${
                        state.config.word_source === "common"
                          ? "bg-slate-700 text-white"
                          : "text-slate-400"
                      }`}
                    >
                      공통 단어
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Start / Ready Button */}
          <div className="mt-auto pt-2">
            {isHost ? (
              <button
                onClick={() => sendAction("start_game")}
                disabled={state.players.length < 2}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-400 to-teal-300 py-3.5 text-sm font-black text-slate-950 shadow-lg transition active:scale-95 disabled:opacity-40"
              >
                <Play className="h-4 w-4 fill-current" />
                {state.players.length < 2
                  ? "상대방 입장을 기다리는 중..."
                  : "1:1 게임 시작하기"}
              </button>
            ) : (
              <button
                onClick={() => sendAction("toggle_ready")}
                className={`w-full rounded-2xl py-3.5 text-sm font-black transition active:scale-95 ${
                  me?.ready
                    ? "border border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                    : "bg-emerald-500 text-slate-950"
                }`}
              >
                {me?.ready ? "준비 완료! (취소하려면 터치)" : "준비 완료"}
              </button>
            )}
          </div>
        </div>
      ) : state.config.mode === "hidden_word" ? (
        <HiddenWordView
          state={state}
          remainingSec={remainingSec}
          sendAction={sendAction}
        />
      ) : (
        <VersusRaceView
          state={state}
          remainingSec={remainingSec}
          sendAction={sendAction}
        />
      )}
    </div>
  );
}
