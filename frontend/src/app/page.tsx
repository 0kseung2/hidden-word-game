"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Flame,
  Swords,
  Sparkles,
  User,
  ArrowRight,
  Send,
  Link2,
  Shuffle,
  Calendar,
  ShieldAlert,
  Check,
  X,
} from "lucide-react";
import {
  api,
  getOrCreatePlayerId,
  getStoredNickname,
  setStoredNickname,
} from "@/lib/api";

export default function HomePage() {
  const router = useRouter();
  const [nickname, setNickname] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [loadingMode, setLoadingMode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Custom link creation modal
  const [customOpen, setCustomOpen] = useState(false);
  const [customWord, setCustomWord] = useState("");
  const [customLink, setCustomLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const saved = getStoredNickname();
    if (saved) setNickname(saved);
    else {
      const rand = `플레이어${Math.floor(100 + Math.random() * 900)}`;
      setNickname(rand);
      setStoredNickname(rand);
    }
  }, []);

  const handleNicknameChange = (val: string) => {
    setNickname(val);
    setStoredNickname(val);
  };

  const handleCreateRoom = async (mode: "hidden_word" | "versus_race") => {
    setError(null);
    setLoadingMode(mode);
    try {
      const pid = getOrCreatePlayerId();
      const nick = nickname.trim() || "플레이어 1";
      setStoredNickname(nick);
      const res = await api.createRoom(pid, nick, { mode });
      router.push(`/room/${res.room_code}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "방 생성에 실패했습니다.");
      setLoadingMode(null);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = roomCode.trim().toUpperCase();
    if (code.length < 4) {
      setError("6자리 초대 코드를 입력해 주세요.");
      return;
    }
    setError(null);
    setLoadingMode("join");
    try {
      await api.getRoom(code);
      router.push(`/room/${code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "방을 찾을 수 없습니다.");
      setLoadingMode(null);
    }
  };

  const handleCreateCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!customWord.trim()) return;
    try {
      const res = await api.createCustom(
        customWord.trim(),
        nickname.trim() || "친구"
      );
      const url = `${window.location.origin}/solo?custom=${encodeURIComponent(
        res.puzzle_token
      )}`;
      setCustomLink(url);
      setCopied(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "출제할 수 없는 단어입니다.");
    }
  };

  const copyCustomLink = async () => {
    if (!customLink) return;
    try {
      if (navigator.share) {
        await navigator.share({
          title: "내 히든 워드를 맞혀봐!",
          text: `${nickname || "친구"}님이 보낸 꼬맨틀 단어 추리 문제에 도전해 보세요!`,
          url: customLink,
        });
      } else {
        await navigator.clipboard.writeText(customLink);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      await navigator.clipboard.writeText(customLink).catch(() => {});
      setCopied(true);
    }
  };

  return (
    <main className="flex flex-1 flex-col px-4 pb-8 pt-6">
      {/* Brand Header */}
      <header className="mb-6">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold tracking-wider text-emerald-300">
          <Sparkles className="h-3.5 w-3.5" />
          AI SEMANTIC SIMILARITY GAME
        </div>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-white">
          히든 워드{" "}
          <span className="bg-gradient-to-r from-emerald-400 to-amber-300 bg-clip-text text-transparent">
            × 꼬맨틀
          </span>
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          단어 간 의미 유사도로 숨겨진 정답을 추리하는 솔로 &amp; 1:1 심리전
        </p>
      </header>

      {/* Nickname Bar */}
      <section className="mb-5 rounded-2xl border border-slate-800/90 bg-[#121622] px-3.5 py-2.5">
        <label className="flex items-center gap-2.5">
          <User className="h-4 w-4 shrink-0 text-slate-400" />
          <span className="shrink-0 text-xs font-medium text-slate-400">
            닉네임
          </span>
          <input
            type="text"
            value={nickname}
            onChange={(e) => handleNicknameChange(e.target.value)}
            maxLength={14}
            placeholder="닉네임 입력"
            className="w-full bg-transparent text-right text-sm font-semibold text-white outline-none placeholder:text-slate-600"
          />
        </label>
      </section>

      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-200">
          <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Mode Cards */}
      <section className="flex flex-col gap-3.5">
        {/* Mode 1: Solo Kkomantle */}
        <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-[#131d22] via-[#121622] to-[#0f131d] p-4 shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="inline-block rounded-md bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                SOLO · 혼자 하기
              </span>
              <h2 className="mt-1.5 text-lg font-bold text-white">
                꼬맨틀 단어 추리
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                유사도(%)와 상위 1,000위 근접 순위로 숨겨진 단어를 찾아내세요.
              </p>
            </div>
            <div className="rounded-xl bg-emerald-500/15 p-2.5 text-emerald-300">
              <Flame className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <button
              onClick={() => router.push("/solo?mode=daily")}
              className="flex flex-col items-center justify-center gap-1 rounded-xl bg-emerald-500 px-2 py-2.5 text-xs font-bold text-slate-950 active:scale-95 transition"
            >
              <Calendar className="h-4 w-4" />
              오늘의 단어
            </button>
            <button
              onClick={() => router.push("/solo?mode=random")}
              className="flex flex-col items-center justify-center gap-1 rounded-xl border border-slate-700 bg-slate-800/80 px-2 py-2.5 text-xs font-semibold text-slate-100 active:scale-95 transition"
            >
              <Shuffle className="h-4 w-4 text-emerald-300" />
              무한 연습
            </button>
            <button
              onClick={() => {
                setCustomOpen(true);
                setCustomLink(null);
                setCustomWord("");
                setError(null);
              }}
              className="flex flex-col items-center justify-center gap-1 rounded-xl border border-slate-700 bg-slate-800/80 px-2 py-2.5 text-xs font-semibold text-slate-100 active:scale-95 transition"
            >
              <Link2 className="h-4 w-4 text-amber-300" />
              친구 출제
            </button>
          </div>
        </div>

        {/* Mode 2: Hidden Word 1v1 */}
        <button
          disabled={loadingMode !== null}
          onClick={() => handleCreateRoom("hidden_word")}
          className="group relative overflow-hidden rounded-2xl border border-rose-500/35 bg-gradient-to-br from-[#23121b] via-[#151422] to-[#0f131d] p-4 text-left shadow-lg transition active:scale-[0.98] disabled:opacity-60"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <span className="rounded-md bg-rose-500/20 px-2 py-0.5 text-[11px] font-bold text-rose-300">
                  1:1 심리전
                </span>
                <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                  95% 룰 · R2 ×2배
                </span>
              </div>
              <h2 className="mt-1.5 text-lg font-bold text-white">
                히든 워드 1:1 대결
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                《데블스 플랜》 규칙! 봉투에서 단어를 숨기고 힌트와 유사도로
                상대를 속이거나 추리하세요.
              </p>
            </div>
            <div className="rounded-xl bg-rose-500/15 p-2.5 text-rose-300">
              <Swords className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-white/5 pt-2.5 text-xs font-semibold text-rose-300">
            <span>
              {loadingMode === "hidden_word"
                ? "방 만드는 중..."
                : "1:1 히든 워드 방 만들기"}
            </span>
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </div>
        </button>

        {/* Mode 3: 1v1 Versus Race */}
        <button
          disabled={loadingMode !== null}
          onClick={() => handleCreateRoom("versus_race")}
          className="group rounded-2xl border border-sky-500/30 bg-gradient-to-br from-[#101c28] via-[#121622] to-[#0f131d] p-4 text-left shadow-lg transition active:scale-[0.98] disabled:opacity-60"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="inline-block rounded-md bg-sky-500/20 px-2 py-0.5 text-[11px] font-bold text-sky-300">
                1:1 스피드 레이스
              </span>
              <h2 className="mt-1.5 text-lg font-bold text-white">
                서로 단어 맞추기 대전
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                서로에게 숨긴 단어를 출제하고, 실시간 최고 유사도(%) 게이지를
                보며 누가 먼저 맞히는지 겨룹니다.
              </p>
            </div>
            <div className="rounded-xl bg-sky-500/15 p-2.5 text-sky-300">
              <Send className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-white/5 pt-2.5 text-xs font-semibold text-sky-300">
            <span>
              {loadingMode === "versus_race"
                ? "방 만드는 중..."
                : "1:1 서로 맞추기 방 만들기"}
            </span>
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </div>
        </button>
      </section>

      {/* Join by Room Code */}
      <section className="mt-6 rounded-2xl border border-slate-800/90 bg-[#121622] p-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
          친구 방 입장하기
        </h3>
        <form onSubmit={handleJoinRoom} className="mt-2.5 flex gap-2">
          <input
            type="text"
            value={roomCode}
            onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
            maxLength={6}
            placeholder="6자리 초대 코드"
            className="flex-1 rounded-xl border border-slate-700 bg-slate-900/90 px-3.5 py-2.5 font-mono text-sm font-bold tracking-widest text-white uppercase outline-none focus:border-emerald-400"
          />
          <button
            type="submit"
            disabled={loadingMode !== null}
            className="rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-bold text-slate-950 active:scale-95 transition disabled:opacity-50"
          >
            입장
          </button>
        </form>
      </section>

      {/* Custom Link Modal */}
      {customOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 backdrop-blur-sm sm:items-center">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#141927] p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                친구에게 문제 출제하기
              </h3>
              <button
                onClick={() => setCustomOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              원하는 한글 일반명사를 입력하면 암호화된 링크가 생성됩니다.
            </p>
            <form onSubmit={handleCreateCustom} className="mt-4 flex gap-2">
              <input
                type="text"
                value={customWord}
                onChange={(e) => setCustomWord(e.target.value)}
                placeholder="예: 오로라, 커피, 탐정"
                className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white outline-none focus:border-amber-400"
                autoFocus
              />
              <button
                type="submit"
                className="rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 active:scale-95"
              >
                생성
              </button>
            </form>
            {customLink && (
              <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-950/30 p-3">
                <p className="break-all font-mono text-[11px] text-emerald-200">
                  {customLink}
                </p>
                <button
                  onClick={copyCustomLink}
                  className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-500 py-2 text-xs font-bold text-slate-950 active:scale-95"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4" /> 복사 완료!
                    </>
                  ) : (
                    <>
                      <Link2 className="h-4 w-4" /> 링크 공유 / 복사하기
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
