import {
  AppMode,
  ArenaState,
  AudioCue,
  CupChangeEvent,
  DEFAULT_TIMER_DURATION_SEC,
  DEFAULT_VERSUS_TARGET_SCORE,
  MAX_TIMER_DURATION_SEC,
  MIN_TIMER_DURATION_SEC,
  PlayerRecord,
  TOTAL_CUPS,
  VERSUS_TARGET_SCORE_OPTIONS,
  VersusMatchRecord,
  VersusPlayer,
  VersusRoundLog,
} from './types';

const STORAGE_KEY = 'reaction_arena_state_v1';
const VERSUS_STORAGE_KEY = 'reaction_arena_versus_v1';

interface PersistedStorage {
  eventTimerDurationSec: number;
  timerLocked: boolean;
  records: PlayerRecord[];
  nextRegistrationOrder: number;
  soundEnabled: boolean;
}

interface PersistedVersusStorage {
  p1Name: string;
  p2Name: string;
  targetScore: number;
  matchHistory: VersusMatchRecord[];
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

function normalizeCupStates(input: unknown, fallbackCount = 0): boolean[] {
  const result = createEmptyCupStates();
  let originalCount = 0;

  if (Array.isArray(input)) {
    for (let i = 0; i < input.length; i++) {
      if (input[i]) originalCount++;
    }
    for (let i = 0; i < TOTAL_CUPS; i++) {
      result[i] = Boolean(input[i]);
    }
  } else if (Number.isFinite(fallbackCount) && fallbackCount > 0) {
    originalCount = Math.round(fallbackCount);
  }

  // If old 30-cup records had knocked cups in slots #16..#30, carry their count
  // into remaining slots inside #1..#15 so existing participant scores are never lost.
  const targetCount = Math.min(TOTAL_CUPS, Math.max(0, originalCount));
  let currentCount = countKnockedCups(result);
  for (let i = 0; i < TOTAL_CUPS && currentCount < targetCount; i++) {
    if (!result[i]) {
      result[i] = true;
      currentCount++;
    }
  }

  return result;
}

type StateListener = (state: ArenaState) => void;
type CupListener = (event: CupChangeEvent) => void;
type TimerAudioListener = (event: AudioCue) => void;

function pickRandomTargetCup(excludeIndex: number | null): number {
  if (TOTAL_CUPS <= 1) return 0;
  let next = Math.floor(Math.random() * TOTAL_CUPS);
  if (excludeIndex !== null && next === excludeIndex) {
    next = (next + 1 + Math.floor(Math.random() * (TOTAL_CUPS - 1))) % TOTAL_CUPS;
  }
  return next;
}

function computePlayerAvgMs(logs: VersusRoundLog[], player: VersusPlayer): number | null {
  const times = logs.filter((l) => l.winner === player).map((l) => l.reactionMs);
  if (times.length === 0) return null;
  const sum = times.reduce((acc, v) => acc + v, 0);
  return Math.round(sum / times.length);
}

export class ArenaStore {
  private state: ArenaState;
  private listeners = new Set<StateListener>();
  private cupListeners = new Set<CupListener>();
  private audioListeners = new Set<TimerAudioListener>();
  private rafId: number | null = null;
  private versusRafId: number | null = null;
  private lastTickTime = 0;
  private lastVersusTickTime = 0;
  private lastWarningSecond = -1;

  constructor() {
    const persisted = this.loadFromStorage();
    const versusPersisted = this.loadVersusFromStorage();
    const sorted = sortRecords(persisted.records);
    const locked = persisted.timerLocked || sorted.length > 0;

    this.state = {
      mode: 'solo',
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
      versus: {
        phase: 'idle',
        p1Name: versusPersisted.p1Name,
        p2Name: versusPersisted.p2Name,
        p1Score: 0,
        p2Score: 0,
        targetScore: versusPersisted.targetScore,
        roundNumber: 0,
        targetCupIndex: null,
        elapsedMs: 0,
        roundMisses: [],
        lastRoundResult: null,
        roundLogs: [],
        matchWinner: null,
        matchHistory: versusPersisted.matchHistory,
        lastMissCupIndex: null,
        missFlashToken: 0,
      },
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

  private emitAudio(cue: AudioCue): void {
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
              const cupStates = normalizeCupStates(
                r.cupStates,
                typeof r.cupsKnocked === 'number' ? r.cupsKnocked : 0,
              );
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

  private loadVersusFromStorage(): PersistedVersusStorage {
    try {
      const raw = localStorage.getItem(VERSUS_STORAGE_KEY);
      if (!raw) {
        return {
          p1Name: 'PLAYER 1',
          p2Name: 'PLAYER 2',
          targetScore: DEFAULT_VERSUS_TARGET_SCORE,
          matchHistory: [],
        };
      }
      const parsed = JSON.parse(raw) as Partial<PersistedVersusStorage>;
      const validTarget = VERSUS_TARGET_SCORE_OPTIONS.includes(
        parsed.targetScore as (typeof VERSUS_TARGET_SCORE_OPTIONS)[number],
      )
        ? (parsed.targetScore as number)
        : DEFAULT_VERSUS_TARGET_SCORE;

      const history: VersusMatchRecord[] = Array.isArray(parsed.matchHistory)
        ? parsed.matchHistory
            .filter(
              (m): m is VersusMatchRecord =>
                Boolean(
                  m &&
                    typeof m.id === 'string' &&
                    typeof m.p1Name === 'string' &&
                    typeof m.p2Name === 'string' &&
                    (m.winner === 1 || m.winner === 2),
                ),
            )
            .slice(0, 30)
        : [];

      return {
        p1Name:
          typeof parsed.p1Name === 'string' && parsed.p1Name.trim()
            ? parsed.p1Name.slice(0, 20)
            : 'PLAYER 1',
        p2Name:
          typeof parsed.p2Name === 'string' && parsed.p2Name.trim()
            ? parsed.p2Name.slice(0, 20)
            : 'PLAYER 2',
        targetScore: validTarget,
        matchHistory: history,
      };
    } catch {
      return {
        p1Name: 'PLAYER 1',
        p2Name: 'PLAYER 2',
        targetScore: DEFAULT_VERSUS_TARGET_SCORE,
        matchHistory: [],
      };
    }
  }

  private saveVersusToStorage(): void {
    try {
      const payload: PersistedVersusStorage = {
        p1Name: this.state.versus.p1Name,
        p2Name: this.state.versus.p2Name,
        targetScore: this.state.versus.targetScore,
        matchHistory: this.state.versus.matchHistory,
      };
      localStorage.setItem(VERSUS_STORAGE_KEY, JSON.stringify(payload));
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

  // =========================
  // 1v1 VERSUS MODE CONTROLS
  // =========================

  setMode(mode: AppMode): void {
    if (this.state.mode === mode) return;
    if (mode === 'versus' && this.state.timerStatus === 'running') {
      this.pauseTimer();
    }
    if (mode === 'solo') {
      this.stopVersusLoop();
    }
    this.state = {
      ...this.state,
      mode,
    };
    this.emit();
  }

  setVersusPlayerName(player: VersusPlayer, name: string): void {
    const trimmed = name.slice(0, 20);
    this.state = {
      ...this.state,
      versus: {
        ...this.state.versus,
        p1Name: player === 1 ? trimmed : this.state.versus.p1Name,
        p2Name: player === 2 ? trimmed : this.state.versus.p2Name,
      },
    };
    this.saveVersusToStorage();
    this.emit();
  }

  setVersusTargetScore(targetScore: number): void {
    const v = this.state.versus;
    if (v.phase === 'active' || v.phase === 'awaitingWinner') return;
    if (
      !VERSUS_TARGET_SCORE_OPTIONS.includes(
        targetScore as (typeof VERSUS_TARGET_SCORE_OPTIONS)[number],
      )
    ) {
      return;
    }
    this.state = {
      ...this.state,
      versus: {
        ...v,
        targetScore,
      },
    };
    this.saveVersusToStorage();
    this.emit();
  }

  startVersusRound(): void {
    const v = this.state.versus;
    const isFreshMatch = v.phase === 'idle' || v.phase === 'matchEnd';
    const nextRound = isFreshMatch ? 1 : v.roundNumber + 1;
    const nextTarget = pickRandomTargetCup(isFreshMatch ? null : v.targetCupIndex);

    this.lastVersusTickTime = performance.now();
    this.state = {
      ...this.state,
      versus: {
        ...v,
        phase: 'active',
        p1Score: isFreshMatch ? 0 : v.p1Score,
        p2Score: isFreshMatch ? 0 : v.p2Score,
        roundNumber: nextRound,
        targetCupIndex: nextTarget,
        elapsedMs: 0,
        roundMisses: [],
        lastRoundResult: isFreshMatch ? null : v.lastRoundResult,
        roundLogs: isFreshMatch ? [] : v.roundLogs,
        matchWinner: null,
        lastMissCupIndex: null,
      },
    };
    this.emitAudio('targetReveal');
    this.emit();
    this.startVersusLoop();
  }

  rerollVersusTarget(): void {
    const v = this.state.versus;
    if (v.phase !== 'active' && v.phase !== 'awaitingWinner') return;
    const nextTarget = pickRandomTargetCup(v.targetCupIndex);
    this.lastVersusTickTime = performance.now();
    this.state = {
      ...this.state,
      versus: {
        ...v,
        phase: 'active',
        targetCupIndex: nextTarget,
        elapsedMs: 0,
        roundMisses: [],
        lastMissCupIndex: null,
      },
    };
    this.emitAudio('targetReveal');
    this.emit();
    this.startVersusLoop();
  }

  handleVersusCupHit(index: number): 'hit' | 'miss' | 'ignored' {
    const v = this.state.versus;
    if (v.phase !== 'active' || v.targetCupIndex === null) return 'ignored';
    if (index < 0 || index >= TOTAL_CUPS) return 'ignored';

    if (index === v.targetCupIndex) {
      this.stopVersusLoop();
      const now = performance.now();
      const finalElapsed = Math.max(0, v.elapsedMs + (now - this.lastVersusTickTime));
      this.state = {
        ...this.state,
        versus: {
          ...v,
          phase: 'awaitingWinner',
          elapsedMs: finalElapsed,
        },
      };
      this.emitAudio('targetReveal');
      this.emit();
      return 'hit';
    }

    const nextMisses = v.roundMisses.includes(index)
      ? v.roundMisses
      : [...v.roundMisses, index];
    this.state = {
      ...this.state,
      versus: {
        ...v,
        roundMisses: nextMisses,
        lastMissCupIndex: index,
        missFlashToken: v.missFlashToken + 1,
      },
    };
    this.emitAudio('versusMiss');
    this.emit();
    return 'miss';
  }

  awardVersusPoint(player: VersusPlayer): boolean {
    const v = this.state.versus;
    if (v.phase !== 'active' && v.phase !== 'awaitingWinner') return false;
    if (v.targetCupIndex === null) return false;

    const now = performance.now();
    const reactionMs = Math.round(
      v.phase === 'active'
        ? Math.max(0, v.elapsedMs + (now - this.lastVersusTickTime))
        : v.elapsedMs,
    );
    this.stopVersusLoop();

    const p1Score = v.p1Score + (player === 1 ? 1 : 0);
    const p2Score = v.p2Score + (player === 2 ? 1 : 0);

    const roundLog: VersusRoundLog = {
      round: v.roundNumber,
      targetCupIndex: v.targetCupIndex,
      winner: player,
      reactionMs,
      misses: v.roundMisses.length,
    };
    const nextLogs = [...v.roundLogs, roundLog];
    const isMatchWon = p1Score >= v.targetScore || p2Score >= v.targetScore;
    const matchWinner: VersusPlayer | null = isMatchWon
      ? p1Score >= v.targetScore
        ? 1
        : 2
      : null;

    let nextHistory = v.matchHistory;
    if (isMatchWon && matchWinner) {
      const p1Label = v.p1Name.trim() || 'PLAYER 1';
      const p2Label = v.p2Name.trim() || 'PLAYER 2';
      const record: VersusMatchRecord = {
        id:
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `vs_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        p1Name: p1Label,
        p2Name: p2Label,
        p1Score,
        p2Score,
        targetScore: v.targetScore,
        winner: matchWinner,
        p1AvgMs: computePlayerAvgMs(nextLogs, 1),
        p2AvgMs: computePlayerAvgMs(nextLogs, 2),
        roundsPlayed: nextLogs.length,
        createdAt: Date.now(),
      };
      nextHistory = [record, ...v.matchHistory].slice(0, 30);
    }

    this.state = {
      ...this.state,
      versus: {
        ...v,
        phase: isMatchWon ? 'matchEnd' : 'roundEnd',
        p1Score,
        p2Score,
        elapsedMs: reactionMs,
        lastRoundResult: roundLog,
        roundLogs: nextLogs,
        matchWinner,
        matchHistory: nextHistory,
      },
    };

    if (isMatchWon) {
      this.saveVersusToStorage();
      this.emitAudio('matchVictory');
    } else {
      this.emitAudio(player === 1 ? 'versusPoint1' : 'versusPoint2');
    }
    this.emit();
    return true;
  }

  resetVersusMatch(): void {
    this.stopVersusLoop();
    const v = this.state.versus;
    this.state = {
      ...this.state,
      versus: {
        ...v,
        phase: 'idle',
        p1Score: 0,
        p2Score: 0,
        roundNumber: 0,
        targetCupIndex: null,
        elapsedMs: 0,
        roundMisses: [],
        lastRoundResult: null,
        roundLogs: [],
        matchWinner: null,
        lastMissCupIndex: null,
      },
    };
    this.emit();
  }

  deleteVersusMatch(matchId: string): void {
    const nextHistory = this.state.versus.matchHistory.filter((m) => m.id !== matchId);
    this.state = {
      ...this.state,
      versus: {
        ...this.state.versus,
        matchHistory: nextHistory,
      },
    };
    this.saveVersusToStorage();
    this.emit();
  }

  clearVersusHistory(): void {
    this.state = {
      ...this.state,
      versus: {
        ...this.state.versus,
        matchHistory: [],
      },
    };
    this.saveVersusToStorage();
    this.emit();
  }

  private startVersusLoop(): void {
    this.stopVersusLoop();
    const tick = () => {
      if (this.state.versus.phase !== 'active') return;
      const now = performance.now();
      const dt = Math.max(0, now - this.lastVersusTickTime);
      this.lastVersusTickTime = now;
      this.state = {
        ...this.state,
        versus: {
          ...this.state.versus,
          elapsedMs: this.state.versus.elapsedMs + dt,
        },
      };
      this.emit();
      this.versusRafId = requestAnimationFrame(tick);
    };
    this.versusRafId = requestAnimationFrame(tick);
  }

  private stopVersusLoop(): void {
    if (this.versusRafId !== null) {
      cancelAnimationFrame(this.versusRafId);
      this.versusRafId = null;
    }
  }

  dispose(): void {
    this.stopLoop();
    this.stopVersusLoop();
    this.listeners.clear();
    this.cupListeners.clear();
    this.audioListeners.clear();
  }
}
