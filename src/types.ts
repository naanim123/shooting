export const TOTAL_CUPS = 30;
export const DEFAULT_TIMER_DURATION_SEC = 30;
export const MIN_TIMER_DURATION_SEC = 5;
export const MAX_TIMER_DURATION_SEC = 300;

export type TimerStatus = 'idle' | 'running' | 'paused' | 'finished';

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

export interface ArenaState {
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
}

export type CupChangeEvent = {
  index: number;
  knocked: boolean;
  source: 'arrow' | 'cup3d' | 'load' | 'reset';
};

export type PendingGuardAction =
  | { type: 'selectRecord'; recordId: string }
  | { type: 'nextParticipant' }
  | { type: 'resetEvent' };
