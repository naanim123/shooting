export const TOTAL_CUPS = 15;
export const CUPS_PER_SHELF = 5;
export const DEFAULT_TIMER_DURATION_SEC = 30;
export const MIN_TIMER_DURATION_SEC = 5;
export const MAX_TIMER_DURATION_SEC = 300;
export const VERSUS_TARGET_SCORE_OPTIONS = [3, 5, 7, 10] as const;
export const DEFAULT_VERSUS_TARGET_SCORE = 5;

export type AppMode = 'solo' | 'versus';
export type TimerStatus = 'idle' | 'running' | 'paused' | 'finished';
export type VersusPlayer = 1 | 2;
export type VersusPhase = 'idle' | 'active' | 'awaitingWinner' | 'roundEnd' | 'matchEnd';

export interface PlayerRecord {
  id: string;
  name: string;
  cupStates: boolean[];
  cupsKnocked: number;
  timerDurationSec: number;
  createdAt: number;
  registrationOrder: number;
  updatedAt: number;
}

export interface VersusRoundLog {
  round: number;
  targetCupIndex: number;
  winner: VersusPlayer;
  reactionMs: number;
  misses: number;
}

export interface VersusMatchRecord {
  id: string;
  p1Name: string;
  p2Name: string;
  p1Score: number;
  p2Score: number;
  targetScore: number;
  winner: VersusPlayer;
  p1AvgMs: number | null;
  p2AvgMs: number | null;
  roundsPlayed: number;
  createdAt: number;
}

export interface VersusState {
  phase: VersusPhase;
  p1Name: string;
  p2Name: string;
  p1Score: number;
  p2Score: number;
  targetScore: number;
  roundNumber: number;
  targetCupIndex: number | null;
  elapsedMs: number;
  roundMisses: number[];
  lastRoundResult: VersusRoundLog | null;
  roundLogs: VersusRoundLog[];
  matchWinner: VersusPlayer | null;
  matchHistory: VersusMatchRecord[];
  lastMissCupIndex: number | null;
  missFlashToken: number;
}

export interface ArenaState {
  mode: AppMode;
  eventTimerDurationSec: number;
  timerLocked: boolean;
  timerStatus: TimerStatus;
  remainingMs: number;
  draftName: string;
  editingRecordId: string | null;
  draftCupStates: boolean[];
  hasUnsavedChanges: boolean;
  records: PlayerRecord[];
  nextRegistrationOrder: number;
  soundEnabled: boolean;
  lastSavedId: string | null;
  rankDeltas: Record<string, number>;
  versus: VersusState;
}

export type CupChangeEvent = {
  index: number;
  knocked: boolean;
  source: 'arrow' | 'cup3d' | 'load' | 'reset';
};

export type AudioCue =
  | 'start'
  | 'tickWarning'
  | 'finish'
  | 'rankUp'
  | 'targetReveal'
  | 'versusPoint1'
  | 'versusPoint2'
  | 'versusMiss'
  | 'matchVictory';

export type PendingGuardAction =
  | { type: 'selectRecord'; recordId: string }
  | { type: 'nextParticipant' }
  | { type: 'resetEvent' }
  | { type: 'switchMode'; mode: AppMode }
  | { type: 'clearVersusHistory' };
