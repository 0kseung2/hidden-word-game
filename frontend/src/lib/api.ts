import type { NeighborWord, SoloGuessEntry, SoloPuzzle } from "./types";

export function getApiBase(): string {
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
  }
  if (typeof window !== "undefined") {
    const proto = window.location.protocol === "https:" ? "https:" : "http:";
    return `${proto}//${window.location.hostname}:8000`;
  }
  return "http://localhost:8000";
}

export function getWsBase(): string {
  const api = getApiBase();
  return api.replace(/^https:/, "wss:").replace(/^http:/, "ws:");
}

export function getOrCreatePlayerId(): string {
  if (typeof window === "undefined") return "server-id";
  let id = localStorage.getItem("hw_player_id");
  if (!id) {
    id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
        : Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem("hw_player_id", id);
  }
  return id;
}

export function getStoredNickname(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem("hw_nickname") || "";
}

export function setStoredNickname(name: string): void {
  if (typeof window === "undefined") return;
  localStorage.setItem("hw_nickname", name.trim().slice(0, 14));
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${getApiBase()}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `요청 오류 (${res.status})`);
  }
  return data as T;
}

export const api = {
  getDaily: () => apiFetch<SoloPuzzle>("/api/solo/daily"),
  getRandom: () => apiFetch<SoloPuzzle>("/api/solo/random", { method: "POST" }),
  createCustom: (word: string, creator: string) =>
    apiFetch<{ puzzle_token: string; creator: string }>("/api/solo/custom", {
      method: "POST",
      body: JSON.stringify({ word, creator }),
    }),
  loadCustom: (token: string) =>
    apiFetch<SoloPuzzle>(`/api/solo/custom/${encodeURIComponent(token)}`),
  soloGuess: (puzzle_token: string, word: string) =>
    apiFetch<
      Omit<SoloGuessEntry, "seq"> & {
        answer?: string;
        top_neighbors?: NeighborWord[];
      }
    >("/api/solo/guess", {
      method: "POST",
      body: JSON.stringify({ puzzle_token, word }),
    }),
  soloHint: (
    puzzle_token: string,
    best_rank: number | null,
    guessed_words: string[]
  ) =>
    apiFetch<{
      word: string;
      rank: number | null;
      score: number;
      raw_similarity: number;
    }>("/api/solo/hint", {
      method: "POST",
      body: JSON.stringify({ puzzle_token, best_rank, guessed_words }),
    }),
  soloGiveUp: (puzzle_token: string) =>
    apiFetch<{ answer: string; top_neighbors: NeighborWord[] }>(
      "/api/solo/giveup",
      {
        method: "POST",
        body: JSON.stringify({ puzzle_token }),
      }
    ),
  createRoom: (
    player_id: string,
    nickname: string,
    config: Record<string, unknown>
  ) =>
    apiFetch<{ room_code: string; mode: string }>("/api/rooms", {
      method: "POST",
      body: JSON.stringify({ player_id, nickname, config }),
    }),
  getRoom: (code: string) =>
    apiFetch<{
      room_code: string;
      mode: string;
      status: string;
      player_count: number;
      players: string[];
    }>(`/api/rooms/${encodeURIComponent(code.toUpperCase())}`),
};
