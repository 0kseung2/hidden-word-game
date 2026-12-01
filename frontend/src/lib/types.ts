export interface NeighborWord {
  word: string;
  rank: number;
  score: number;
  raw_similarity: number;
}

export interface SoloPuzzle {
  mode: "daily" | "random" | "custom";
  puzzle_token: string;
  date?: string;
  puzzle_number?: number;
  creator?: string;
  top1_score: number;
  top10_score?: number;
  top1000_score: number;
}

export interface SoloGuessEntry {
  seq: number;
  word: string;
  is_correct: boolean;
  score: number;
  raw_similarity: number;
  rank: number | null;
  isHint?: boolean;
}

export interface RoomConfig {
  mode: "hidden_word" | "versus_race";
  total_rounds: number;
  selection_mode: "envelope" | "free";
  hint_time_sec: number;
  max_hints: number;
  guess_time_sec: number;
  max_guesses: number;
  threshold_95: boolean;
  reveal_guess_similarity: boolean;
  word_source: "cross" | "common";
  race_time_sec: number;
}

export interface RoomPlayer {
  player_id: string;
  nickname: string;
  ready: boolean;
  score: number;
  connected: boolean;
  is_host: boolean;
}

export interface HintEntry {
  seq: number;
  word: string;
  score: number;
  raw_similarity: number;
  rank: number | null;
  is_95_plus: boolean;
  auto?: boolean;
}

export interface GuessEntry {
  attempt: number;
  word: string;
  is_correct: boolean;
  score: number | null;
  rank: number | null;
}

export interface HiddenWordTurnState {
  turn_number: number;
  total_turns: number;
  round_num: number;
  multiplier: number;
  setter_id: string;
  guesser_id: string;
  role: "setter" | "guesser";
  phase: "selecting" | "hinting" | "guessing" | "turn_result";
  phase_ends_at: number | null;
  envelope: string[];
  hidden_word: string | null;
  hints: HintEntry[];
  guesses: GuessEntry[];
  ended_by_95: boolean;
  setter_points: number;
  guesser_points: number;
  outcome: "guessed" | "defended" | "timeout" | null;
  next_ready: string[];
}

export interface TurnHistoryItem {
  turn_number: number;
  round_num: number;
  multiplier: number;
  setter_id: string;
  guesser_id: string;
  hidden_word: string | null;
  hints: HintEntry[];
  guesses: GuessEntry[];
  ended_by_95: boolean;
  setter_points: number;
  guesser_points: number;
  outcome: string | null;
}

export interface RaceProgress {
  attempts: number;
  best_score: number;
  best_rank: number | null;
  solved: boolean;
  solved_at: number | null;
}

export interface RaceStatePayload {
  phase: "selecting" | "racing" | "finished";
  phase_ends_at: number | null;
  started_at: number | null;
  my_envelope: string[];
  i_submitted_word: boolean;
  opponent_submitted_word: boolean;
  my_guesses: SoloGuessEntry[];
  my_progress: RaceProgress;
  opponent_progress: RaceProgress;
  winner_id: string | null;
  win_reason: string | null;
  revealed_targets: Record<string, string> | null;
}

export interface RoomStatePayload {
  type: "state";
  room_code: string;
  status: "waiting" | "playing" | "finished";
  host_id: string;
  viewer_id: string;
  config: RoomConfig;
  players: RoomPlayer[];
  server_time: number;
  hidden_word_turn?: HiddenWordTurnState;
  history?: TurnHistoryItem[];
  race?: RaceStatePayload;
}
