import {
  ArenaState,
  CupChangeEvent,
  DEFAULT_TIMER_DURATION_SEC,
  MAX_TIMER_DURATION_SEC,
  MIN_TIMER_DURATION_SEC,
  PlayerRecord,
  TOTAL_CUPS,
} from './types';

const STORAGE_KEY = 'reaction_arena_state_v1';

interface PersistedStorage {
  eventTimerDurationSec: number;
  timerLocked: boolean;
  records: PlayerRecord[];
  nextRegistrationOrder: number;
  soundEnabled: boolean;
}

export function createEmptyCupStates(): boolean[] {
  return Array.from({ length: TOTAL_CUPS }, () => false);
}

export function countKnockedCups(cupStates: boolean[]): number {
  let count = 0;
  for (let i = 0; i < cupStates.length; i++) {
    if (cupStates[i]) count++;
  }
  return count;
}

export function sortRecords(records: PlayerRecord[]): PlayerRecord[] {
  return [...records].sort((a, b) => {
    if (b.cupsKnocked !== a.cupsKnocked) {
      return b.cupsKnocked - a.cupsKnocked;
    }
    return a.registrationOrder - b.registrationOrder;
  });
}

function normalizeCupStates(input: unknown): boolean[] {
  const result = createEmptyCupStates();
  if (Array.isArray(input)) {
    for (let i = 0; i < TOTAL_CUPS; i++) {
      result[i] = Boolean(input[i]);
    }
  }
  return result;
}

type StateListener = (state: ArenaState) => void;
type CupListener = (event: CupChangeEvent) => void;
type TimerAudioListener = (event: 'start' | 'tickWarning' | 'finish' | 'rankUp') => void;

export class ArenaStore {
  private state: ArenaState;
  private listeners = new Set<StateListener>();
  private cupListeners = new Set<CupListener>();
  private audioListeners = new Set<TimerAudioListener>();
  private rafId: number | null = null;
  private lastTickTime = 0;
  private lastWarningSecond = -1;

  constructor() {
    const persisted = this.loadFromStorage();
    const sorted = sortRecords(persisted.records);
    const locked = persisted.timerLocked || sorted.length > 0;

    this.state = {
      eventTimerDurationSec: persisted.eventTimerDurationSec,
      timerLocked: locked,
      timerStatus: 'idle',
      remainingMs: persisted.eventTimerDurationSec * 1000,
      draftName: '',
      editingRecordId: null,
      draftCupStates: createEmptyCupStates(),
      hasUnsavedChanges: false,
      records: sorted,
      nextRegistrationOrder: persisted.nextRegistrationOrder,
      soundEnabled: persisted.soundEnabled,
      lastSavedId: null,
      rankDeltas: {},
    };
  }

  getState(): ArenaState {
    return this.state;
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  onCupChange(listener: CupListener): () => void {
    this.cupListeners.add(listener);
    return () => this.cupListeners.delete(listener);
  }

  onAudioCue(listener: TimerAudioListener): () => void {
    this.audioListeners.add(listener);
    return () => this.audioListeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private emitCup(event: CupChangeEvent): void {
    for (const listener of this.cupListeners) {
      listener(event);
    }
  }

  private emitAudio(cue: 'start' | 'tickWarning' | 'finish' | 'rankUp'): void {
    if (!this.state.soundEnabled) return;
    for (const listener of this.audioListeners) {
      listener(cue);
    }
  }

  private loadFromStorage(): PersistedStorage {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return {
          eventTimerDurationSec: DEFAULT_TIMER_DURATION_SEC,
          timerLocked: false,
          records: [],
          nextRegistrationOrder: 1,
          soundEnabled: true,
        };
      }
      const parsed = JSON.parse(raw) as Partial<PersistedStorage>;
      const duration =
        typeof parsed.eventTimerDurationSec === 'number' &&
        Number.isFinite(parsed.eventTimerDurationSec)
          ? Math.min(
              MAX_TIMER_DURATION_SEC,
              Math.max(MIN_TIMER_DURATION_SEC, Math.round(parsed.eventTimerDurationSec)),
            )
          : DEFAULT_TIMER_DURATION_SEC;

      const records: PlayerRecord[] = Array.isArray(parsed.records)
        ? parsed.records
            .filter(
              (r): r is PlayerRecord =>
                Boolean(r && typeof r.id === 'string' && typeof r.name === 'string'),
            )
            .map((r, idx) => {
              const cupStates = normalizeCupStates(r.cupStates);
              return {
                id: r.id,
                name: r.name,
                cupStates,
                cupsKnocked: countKnockedCups(cupStates),
                timerDurationSec:
                  typeof r.timerDurationSec === 'number' ? r.timerDurationSec : duration,
                createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now() + idx,
                registrationOrder:
                  typeof r.registrationOrder === 'number' ? r.registrationOrder : idx + 1,
                updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
              };
            })
        : [];

      const maxOrder = records.reduce(
        (acc, r) => Math.max(acc, r.registrationOrder),
        0,
      );
      const nextOrder =
        typeof parsed.nextRegistrationOrder === 'number' &&
        parsed.nextRegistrationOrder > maxOrder
          ? parsed.nextRegistrationOrder
          : maxOrder + 1;

      return {
        eventTimerDurationSec: duration,
        timerLocked: Boolean(parsed.timerLocked) || records.length > 0,
        records,
        nextRegistrationOrder: nextOrder,
        soundEnabled: parsed.soundEnabled !== false,
      };
    } catch {
      return {
        eventTimerDurationSec: DEFAULT_TIMER_DURATION_SEC,
        timerLocked: false,
        records: [],
        nextRegistrationOrder: 1,
        soundEnabled: true,
      };
    }
  }

  private saveToStorage(): void {
    try {
      const payload: PersistedStorage = {
        eventTimerDurationSec: this.state.eventTimerDurationSec,
        timerLocked: this.state.timerLocked,
        records: this.state.records,
        nextRegistrationOrder: this.state.nextRegistrationOrder,
        soundEnabled: this.state.soundEnabled,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }

  private computeDirty(
    draftName: string,
    draftCupStates: boolean[],
    editingRecordId: string | null,
    timerStatus: ArenaState['timerStatus'],
  ): boolean {
    if (editingRecordId) {
      const existing = this.state.records.find((r) => r.id === editingRecordId);
      if (!existing) return false;
      if (draftName.trim() !== existing.name) return true;
      for (let i = 0; i < TOTAL_CUPS; i++) {
        if (draftCupStates[i] !== existing.cupStates[i]) return true;
      }
      return false;
    }
    const knocked = countKnockedCups(draftCupStates);
    if (knocked > 0) return true;
    if (timerStatus === 'finished' && draftName.trim().length > 0) return true;
    return false;
  }

  setSoundEnabled(enabled: boolean): void {
    this.state = { ...this.state, soundEnabled: enabled };
    this.saveToStorage();
    this.emit();
  }

  setDraftName(name: string): void {
    const hasUnsavedChanges = this.computeDirty(
      name,
      this.state.draftCupStates,
      this.state.editingRecordId,
      this.state.timerStatus,
    );
    this.state = {
      ...this.state,
      draftName: name,
      hasUnsavedChanges,
    };
    this.emit();
  }

  setEventTimerDuration(sec: number): void {
    if (this.state.timerLocked || this.state.timerStatus !== 'idle') return;
    const clamped = Math.min(
      MAX_TIMER_DURATION_SEC,
      Math.max(MIN_TIMER_DURATION_SEC, Math.round(sec)),
    );
    this.state = {
      ...this.state,
      eventTimerDurationSec: clamped,
      remainingMs: clamped * 1000,
    };
    this.saveToStorage();
    this.emit();
  }

  startOrResumeTimer(): void {
    if (this.state.timerStatus === 'finished' || this.state.timerStatus === 'running') {
      return;
    }
    const wasIdle = this.state.timerStatus === 'idle';
    this.lastWarningSecond = -1;
    this.lastTickTime = performance.now();

    this.state = {
      ...this.state,
      timerLocked: true,
      timerStatus: 'running',
    };
    this.saveToStorage();
    if (wasIdle) {
      this.emitAudio('start');
    }
    this.emit();
    this.startLoop();
  }

  pauseTimer(): void {
    if (this.state.timerStatus !== 'running') return;
    this.stopLoop();
    const now = performance.now();
    const elapsed = Math.max(0, now - this.lastTickTime);
    const nextRemaining = Math.max(0, this.state.remainingMs - elapsed);

    this.state = {
      ...this.state,
      remainingMs: nextRemaining,
      timerStatus: nextRemaining <= 0 ? 'finished' : 'paused',
    };
    if (nextRemaining <= 0) {
      this.emitAudio('finish');
    }
    this.emit();
  }

  resetRoundTimer(): void {
    this.stopLoop();
    this.lastWarningSecond = -1;
    const emptyCups = createEmptyCupStates();
    const hasUnsavedChanges = this.computeDirty(
      this.state.draftName,
      emptyCups,
      this.state.editingRecordId,
      'idle',
    );
    this.state = {
      ...this.state,
      timerStatus: 'idle',
      remainingMs: this.state.eventTimerDurationSec * 1000,
      draftCupStates: emptyCups,
      hasUnsavedChanges,
    };
    this.emitCup({ index: -1, knocked: false, source: 'reset' });
    this.emit();
  }

  private startLoop(): void {
    this.stopLoop();
    const tick = () => {
      if (this.state.timerStatus !== 'running') return;
      const now = performance.now();
      const dt = Math.max(0, now - this.lastTickTime);
      this.lastTickTime = now;
      const nextRemaining = Math.max(0, this.state.remainingMs - dt);

      if (nextRemaining <= 0) {
        this.stopLoop();
        const hasUnsavedChanges = this.computeDirty(
          this.state.draftName,
          this.state.draftCupStates,
          this.state.editingRecordId,
          'finished',
        );
        this.state = {
          ...this.state,
          remainingMs: 0,
          timerStatus: 'finished',
          hasUnsavedChanges,
        };
        this.emitAudio('finish');
        this.emit();
        return;
      }

      const ceilSec = Math.ceil(nextRemaining / 1000);
      if (ceilSec <= 5 && ceilSec !== this.lastWarningSecond) {
        this.lastWarningSecond = ceilSec;
        this.emitAudio('tickWarning');
      }

      this.state = {
        ...this.state,
        remainingMs: nextRemaining,
      };
      this.emit();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  toggleCup(index: number): boolean {
    if (this.state.timerStatus === 'finished') return false;
    if (index < 0 || index >= TOTAL_CUPS) return false;

    const nextCups = [...this.state.draftCupStates];
    nextCups[index] = !nextCups[index];
    const hasUnsavedChanges = this.computeDirty(
      this.state.draftName,
      nextCups,
      this.state.editingRecordId,
      this.state.timerStatus,
    );

    this.state = {
      ...this.state,
      draftCupStates: nextCups,
      hasUnsavedChanges,
    };
    this.emitCup({ index, knocked: nextCups[index], source: 'cup3d' });
    this.emit();
    return true;
  }

  knockNextCup(): boolean {
    if (this.state.timerStatus === 'finished') return false;
    const idx = this.state.draftCupStates.findIndex((knocked) => !knocked);
    if (idx === -1) return false;

    const nextCups = [...this.state.draftCupStates];
    nextCups[idx] = true;
    const hasUnsavedChanges = this.computeDirty(
      this.state.draftName,
      nextCups,
      this.state.editingRecordId,
      this.state.timerStatus,
    );

    this.state = {
      ...this.state,
      draftCupStates: nextCups,
      hasUnsavedChanges,
    };
    this.emitCup({ index: idx, knocked: true, source: 'arrow' });
    this.emit();
    return true;
  }

  restoreLastCup(): boolean {
    if (this.state.timerStatus === 'finished') return false;
    let idx = -1;
    for (let i = TOTAL_CUPS - 1; i >= 0; i--) {
      if (this.state.draftCupStates[i]) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return false;

    const nextCups = [...this.state.draftCupStates];
    nextCups[idx] = false;
    const hasUnsavedChanges = this.computeDirty(
      this.state.draftName,
      nextCups,
      this.state.editingRecordId,
      this.state.timerStatus,
    );

    this.state = {
      ...this.state,
      draftCupStates: nextCups,
      hasUnsavedChanges,
    };
    this.emitCup({ index: idx, knocked: false, source: 'arrow' });
    this.emit();
    return true;
  }

  saveRecord(): { ok: boolean; error?: string } {
    const trimmed = this.state.draftName.trim();
    if (!trimmed) {
      return { ok: false, error: '참가자 이름을 입력해 주세요.' };
    }

    const prevRankMap = new Map<string, number>();
    this.state.records.forEach((rec, i) => prevRankMap.set(rec.id, i + 1));

    const now = Date.now();
    const cupStatesCopy = [...this.state.draftCupStates];
    const cupsKnocked = countKnockedCups(cupStatesCopy);

    let updatedRecords: PlayerRecord[];
    let savedId: string;
    let nextOrder = this.state.nextRegistrationOrder;

    if (this.state.editingRecordId) {
      savedId = this.state.editingRecordId;
      updatedRecords = this.state.records.map((rec) =>
        rec.id === savedId
          ? {
              ...rec,
              name: trimmed,
              cupStates: cupStatesCopy,
              cupsKnocked,
              updatedAt: now,
              // createdAt and registrationOrder stay immutable!
            }
          : rec,
      );
    } else {
      savedId =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `rec_${now}_${Math.random().toString(36).slice(2, 8)}`;
      const newRecord: PlayerRecord = {
        id: savedId,
        name: trimmed,
        cupStates: cupStatesCopy,
        cupsKnocked,
        timerDurationSec: this.state.eventTimerDurationSec,
        createdAt: now,
        registrationOrder: nextOrder,
        updatedAt: now,
      };
      nextOrder += 1;
      updatedRecords = [...this.state.records, newRecord];
    }

    const sorted = sortRecords(updatedRecords);
    const rankDeltas: Record<string, number> = {};
    let promoted = false;

    sorted.forEach((rec, idx) => {
      const newRank = idx + 1;
      const oldRank = prevRankMap.get(rec.id);
      if (oldRank === undefined) {
        rankDeltas[rec.id] = newRank === 1 ? 1 : 0;
        if (newRank === 1 && sorted.length > 1) promoted = true;
      } else {
        const delta = oldRank - newRank;
        rankDeltas[rec.id] = delta;
        if (delta > 0 && rec.id === savedId) promoted = true;
      }
    });

    this.state = {
      ...this.state,
      timerLocked: true,
      records: sorted,
      editingRecordId: savedId,
      draftName: trimmed,
      hasUnsavedChanges: false,
      nextRegistrationOrder: nextOrder,
      lastSavedId: savedId,
      rankDeltas,
    };

    this.saveToStorage();
    if (promoted) {
      this.emitAudio('rankUp');
    }
    this.emit();
    return { ok: true };
  }

  selectRecord(recordId: string): void {
    const target = this.state.records.find((r) => r.id === recordId);
    if (!target) return;

    this.stopLoop();
    this.lastWarningSecond = -1;
    const loadedCups = [...target.cupStates];

    this.state = {
      ...this.state,
      editingRecordId: target.id,
      draftName: target.name,
      draftCupStates: loadedCups,
      timerStatus: 'idle',
      remainingMs: this.state.eventTimerDurationSec * 1000,
      hasUnsavedChanges: false,
    };
    this.emitCup({ index: -1, knocked: false, source: 'load' });
    this.emit();
  }

  nextParticipant(): void {
    this.stopLoop();
    this.lastWarningSecond = -1;
    const emptyCups = createEmptyCupStates();

    this.state = {
      ...this.state,
      editingRecordId: null,
      draftName: '',
      draftCupStates: emptyCups,
      timerStatus: 'idle',
      remainingMs: this.state.eventTimerDurationSec * 1000,
      hasUnsavedChanges: false,
      lastSavedId: null,
    };
    this.emitCup({ index: -1, knocked: false, source: 'reset' });
    this.emit();
  }

  deleteRecord(recordId: string): void {
    const filtered = this.state.records.filter((r) => r.id !== recordId);
    const sorted = sortRecords(filtered);
    const isEditingDeleted = this.state.editingRecordId === recordId;
    const emptyCups = isEditingDeleted
      ? createEmptyCupStates()
      : this.state.draftCupStates;

    if (isEditingDeleted) {
      this.stopLoop();
    }

    this.state = {
      ...this.state,
      records: sorted,
      editingRecordId: isEditingDeleted ? null : this.state.editingRecordId,
      draftName: isEditingDeleted ? '' : this.state.draftName,
      draftCupStates: emptyCups,
      timerStatus: isEditingDeleted ? 'idle' : this.state.timerStatus,
      remainingMs: isEditingDeleted
        ? this.state.eventTimerDurationSec * 1000
        : this.state.remainingMs,
      hasUnsavedChanges: isEditingDeleted ? false : this.state.hasUnsavedChanges,
      lastSavedId: this.state.lastSavedId === recordId ? null : this.state.lastSavedId,
      rankDeltas: {},
    };

    if (isEditingDeleted) {
      this.emitCup({ index: -1, knocked: false, source: 'reset' });
    }
    this.saveToStorage();
    this.emit();
  }

  resetEvent(): void {
    this.stopLoop();
    this.lastWarningSecond = -1;
    const emptyCups = createEmptyCupStates();

    this.state = {
      ...this.state,
      timerLocked: false,
      timerStatus: 'idle',
      remainingMs: this.state.eventTimerDurationSec * 1000,
      draftName: '',
      editingRecordId: null,
      draftCupStates: emptyCups,
      hasUnsavedChanges: false,
      records: [],
      nextRegistrationOrder: 1,
      lastSavedId: null,
      rankDeltas: {},
    };
    this.saveToStorage();
    this.emitCup({ index: -1, knocked: false, source: 'reset' });
    this.emit();
  }

  dispose(): void {
    this.stopLoop();
    this.listeners.clear();
    this.cupListeners.clear();
    this.audioListeners.clear();
  }
}
