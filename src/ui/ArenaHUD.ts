import { ArenaStore, countKnockedCups } from '../store';
import {
  ArenaState,
  MAX_TIMER_DURATION_SEC,
  MIN_TIMER_DURATION_SEC,
  PendingGuardAction,
  PlayerRecord,
  TOTAL_CUPS,
} from '../types';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatSeconds(ms: number): string {
  const clamped = Math.max(0, ms);
  return (clamped / 1000).toFixed(1);
}

const RING_RADIUS = 34;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export class ArenaHUD {
  private root: HTMLElement;
  private store: ArenaStore;
  private stageMountEl!: HTMLDivElement;

  private nameInput!: HTMLInputElement;
  private nameErrorEl!: HTMLParagraphElement;
  private unsavedNoticeEl!: HTMLSpanElement;
  private editingBannerEl!: HTMLDivElement;
  private saveBtn!: HTMLButtonElement;
  private nextBtn!: HTMLButtonElement;

  private ringProgressEl!: SVGCircleElement;
  private ringCountEl!: HTMLSpanElement;
  private ringPercentEl!: HTMLSpanElement;

  private soundSwitchBtn!: HTMLButtonElement;
  private soundThumbEl!: HTMLSpanElement;
  private soundLabelEl!: HTMLSpanElement;
  private resetEventBtn!: HTMLButtonElement;

  private timerReadoutEl!: HTMLDivElement;
  private timerStateLabelEl!: HTMLSpanElement;
  private timerBarFillEl!: HTMLDivElement;
  private timerLockLabelEl!: HTMLSpanElement;
  private durationControlsEl!: HTMLDivElement;
  private durationValueEl!: HTMLSpanElement;
  private startPauseBtn!: HTMLButtonElement;
  private roundResetBtn!: HTMLButtonElement;

  private cupCountEl!: HTMLSpanElement;
  private cupUpBtn!: HTMLButtonElement;
  private cupDownBtn!: HTMLButtonElement;
  private cupMatrixEl!: HTMLDivElement;
  private cupLockedNoticeEl!: HTMLSpanElement;
  private finishedBannerEl!: HTMLDivElement;
  private webglLostBannerEl!: HTMLDivElement;

  private championCardEl!: HTMLDivElement;
  private leaderboardListEl!: HTMLDivElement;
  private leaderboardCountEl!: HTMLSpanElement;

  private modalBackdropEl!: HTMLDivElement;
  private modalTitleEl!: HTMLHeadingElement;
  private modalDescEl!: HTMLParagraphElement;
  private modalPrimaryBtn!: HTMLButtonElement;
  private modalSecondaryBtn!: HTMLButtonElement;
  private modalCancelBtn!: HTMLButtonElement;

  private pendingAction: PendingGuardAction | null = null;
  private confirmDeleteId: string | null = null;
  private prevRecordSignature = '';
  private prevCupMatrixSig = '';
  private prevRowTops = new Map<string, number>();

  constructor(root: HTMLElement, store: ArenaStore) {
    this.root = root;
    this.store = store;
    this.buildShell();
    this.bindEvents();
  }

  getStageMount(): HTMLDivElement {
    return this.stageMountEl;
  }

  setWebGLContextLost(lost: boolean): void {
    this.webglLostBannerEl.classList.toggle('hidden', !lost);
  }

  private buildShell(): void {
    this.root.innerHTML = `
      <div class="h-screen w-screen overflow-hidden flex flex-col md:flex-row gap-2.5 p-2.5">
        <!-- LEFT RAIL: Hero + Participant Registration + Progress Gauge & System Controls -->
        <aside class="w-full md:w-[248px] lg:w-[276px] xl:w-[300px] shrink-0 flex flex-col gap-2.5 min-h-0">
          <!-- Hero Title Card -->
          <div class="cyber-card-featured rounded-xl px-4 py-4 relative overflow-hidden shrink-0 flex items-center justify-center">
            <div
              aria-hidden="true"
              class="pointer-events-none absolute inset-0 bg-gradient-to-br from-purple-600/20 via-blue-600/10 to-pink-600/20"
            ></div>
            <div
              aria-hidden="true"
              class="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-purple-400/75 to-transparent"
            ></div>
            <div
              aria-hidden="true"
              class="pointer-events-none absolute inset-x-4 bottom-0 h-px bg-gradient-to-r from-transparent via-pink-400/75 to-transparent"
            ></div>

            <h1 class="relative z-10 font-display text-2xl lg:text-[26px] font-bold tracking-[0.28em] pl-[0.28em] cyber-gradient-text whitespace-nowrap text-center leading-none">
              R E A C T I O N
            </h1>
          </div>

          <!-- Participant Registration & Save Card -->
          <div class="cyber-card rounded-xl p-3 flex flex-col gap-2 shrink-0">
            <div class="flex items-center justify-between gap-2">
              <h2 class="font-kr-display text-sm text-purple-200">참가자 등록 · 기록</h2>
              <span
                data-unsaved-notice
                class="hidden font-kr-ui text-[11px] font-semibold text-pink-300 whitespace-nowrap"
              >
                미저장 변경 있음
              </span>
            </div>

            <div data-editing-banner class="hidden font-kr-ui text-[11px] text-sky-200 bg-indigo-950/60 border border-indigo-400/30 rounded-lg px-2.5 py-1 truncate"></div>

            <div class="flex flex-col gap-1">
              <input
                type="text"
                data-name-input
                maxlength="24"
                placeholder="참가자 이름 입력..."
                aria-label="참가자 이름"
                class="font-kr-ui w-full h-9 px-3 rounded-lg bg-[#070919] border border-purple-500/35 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-pink-400 focus:shadow-[0_0_14px_rgba(236,72,153,0.28)] transition-all"
              />
              <p data-name-error class="hidden text-[11px] text-rose-400"></p>
            </div>

            <div class="flex items-center gap-2">
              <button
                type="button"
                data-save-btn
                class="btn-cyber-primary font-kr-display flex-1 h-9 px-3 rounded-lg text-sm tracking-wide whitespace-nowrap focus-visible:outline-2 focus-visible:outline-purple-300"
              >
                기록 저장
              </button>
              <button
                type="button"
                data-next-btn
                class="btn-cyber-ghost font-kr-ui h-9 px-3 rounded-lg font-semibold text-xs whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                다음 참가자
              </button>
            </div>
          </div>

          <!-- Combined Progress Ring + System Controls (Fits cleanly in 100vh) -->
          <div class="cyber-card rounded-xl p-3 md:flex-1 min-h-0 flex flex-col justify-between gap-2">
            <div class="hidden md:flex items-center gap-3">
              <div class="relative w-20 h-20 shrink-0 flex items-center justify-center">
                <svg class="w-20 h-20 -rotate-90" viewBox="0 0 84 84" aria-hidden="true">
                  <defs>
                    <linearGradient id="cupRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stop-color="#8b5cf6" />
                      <stop offset="50%" stop-color="#3b82f6" />
                      <stop offset="100%" stop-color="#ec4899" />
                    </linearGradient>
                  </defs>
                  <circle
                    cx="42"
                    cy="42"
                    r="${RING_RADIUS}"
                    fill="none"
                    stroke="rgba(139, 92, 246, 0.16)"
                    stroke-width="8"
                  />
                  <circle
                    data-ring-progress
                    cx="42"
                    cy="42"
                    r="${RING_RADIUS}"
                    fill="none"
                    stroke="url(#cupRingGrad)"
                    stroke-width="8"
                    stroke-linecap="round"
                    stroke-dasharray="${RING_CIRCUMFERENCE}"
                    stroke-dashoffset="${RING_CIRCUMFERENCE}"
                    class="transition-all duration-300 ease-out"
                  />
                </svg>
                <div class="absolute inset-0 flex flex-col items-center justify-center">
                  <span data-ring-count class="font-mono-tabular text-lg font-bold text-white leading-none">0</span>
                  <span class="text-[10px] text-slate-400 font-mono-tabular">/ 30</span>
                </div>
              </div>

              <div class="flex-1 min-w-0 flex flex-col gap-0.5">
                <span class="font-kr-display text-xs text-purple-200">라운드 달성률</span>
                <span data-ring-percent class="font-display text-2xl font-bold cyber-gradient-text leading-tight">0%</span>
                <span class="font-kr-ui text-[11px] text-slate-400 leading-tight">
                  쓰러진 컵 수 실시간 연동
                </span>
              </div>
            </div>

            <div class="pt-2 border-t border-purple-500/20 flex flex-col gap-2">
              <div class="flex items-center justify-between gap-2">
                <span data-sound-label class="font-kr-ui text-xs font-medium text-slate-200">사운드 켜짐</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked="true"
                  aria-label="사운드 효과 전환"
                  data-sound-switch
                  class="w-10 h-5 rounded-full p-0.5 bg-gradient-to-r from-purple-600 to-blue-500 transition-colors flex items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-purple-300"
                >
                  <span
                    data-sound-thumb
                    class="w-4 h-4 rounded-full bg-white shadow transition-transform translate-x-5"
                  ></span>
                </button>
              </div>

              <button
                type="button"
                data-reset-event-btn
                class="font-kr-ui w-full h-8 px-3 rounded-lg border border-pink-500/35 bg-pink-950/30 hover:bg-pink-900/45 hover:border-pink-400/60 text-xs font-semibold text-pink-200 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-pink-400"
              >
                새 행사 초기화
              </button>
            </div>
          </div>
        </aside>

        <!-- CENTER STAGE COLUMN: Compact Top Telemetry Strip + 3D Cyberpunk Arena -->
        <main class="flex-1 min-w-0 flex flex-col gap-2.5 min-h-0">
          <!-- Top Telemetry Row: Always 2 columns from sm(640px) upward so 3D viewport gets full vertical room -->
          <section aria-label="타이머 및 종이컵 카운터" class="grid grid-cols-1 sm:grid-cols-12 gap-2.5 shrink-0">
            <!-- Timer Module -->
            <div class="sm:col-span-6 cyber-card rounded-xl p-3 flex flex-col justify-between gap-2">
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-1.5 min-w-0">
                  <span class="font-kr-display text-sm text-purple-200 whitespace-nowrap">타이머</span>
                  <span aria-hidden="true" class="text-slate-600">·</span>
                  <span data-timer-lock-label class="font-kr-ui text-[11px] text-slate-400 truncate"></span>
                </div>
                <span data-timer-state-label class="font-kr-display text-xs text-sky-300 whitespace-nowrap">
                  대기 중
                </span>
              </div>

              <div class="flex items-center justify-between gap-2">
                <div
                  data-timer-readout
                  class="font-mono-tabular text-3xl lg:text-4xl font-bold tracking-tight text-white"
                >
                  30.0<span class="text-sm font-medium text-slate-400 ml-0.5">s</span>
                </div>

                <!-- Duration Adjuster -->
                <div data-duration-controls class="flex flex-col items-end gap-1">
                  <div class="flex items-center gap-1">
                    <button type="button" data-dur-delta="-5" class="px-1.5 py-0.5 rounded bg-[#080a1c] hover:bg-indigo-950 border border-purple-500/30 text-[11px] text-slate-200 font-mono-tabular">-5</button>
                    <span data-duration-value class="px-1 text-[11px] font-mono-tabular text-purple-200">30s</span>
                    <button type="button" data-dur-delta="5" class="px-1.5 py-0.5 rounded bg-[#080a1c] hover:bg-indigo-950 border border-purple-500/30 text-[11px] text-slate-200 font-mono-tabular">+5</button>
                  </div>
                  <div class="flex items-center gap-1">
                    <button type="button" data-dur-preset="15" class="px-1.5 py-0.5 rounded bg-[#080a1c] hover:bg-indigo-950 border border-slate-700 text-[10px] text-slate-300 font-mono-tabular">15s</button>
                    <button type="button" data-dur-preset="30" class="px-1.5 py-0.5 rounded bg-[#080a1c] hover:bg-indigo-950 border border-slate-700 text-[10px] text-slate-300 font-mono-tabular">30s</button>
                    <button type="button" data-dur-preset="60" class="px-1.5 py-0.5 rounded bg-[#080a1c] hover:bg-indigo-950 border border-slate-700 text-[10px] text-slate-300 font-mono-tabular">60s</button>
                  </div>
                </div>
              </div>

              <div class="h-1.5 w-full rounded-full bg-[#070919] overflow-hidden border border-purple-500/20">
                <div
                  data-timer-bar-fill
                  class="h-full w-full rounded-full bg-gradient-to-r from-purple-500 via-blue-500 to-pink-500 transition-[width] duration-75"
                ></div>
              </div>

              <div class="flex items-center gap-2">
                <button
                  type="button"
                  data-start-pause-btn
                  class="btn-cyber-primary font-kr-display flex-1 h-8 px-3 rounded-lg text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-purple-300"
                >
                  시작
                </button>
                <button
                  type="button"
                  data-round-reset-btn
                  class="btn-cyber-ghost font-kr-ui h-8 px-2.5 rounded-lg font-medium text-xs whitespace-nowrap shrink-0"
                >
                  초기화
                </button>
              </div>
            </div>

            <!-- Cup Counter + 30-Cup Neon Matrix Module -->
            <div class="sm:col-span-6 cyber-card rounded-xl p-3 flex flex-col justify-between gap-2">
              <div class="flex items-center justify-between gap-2">
                <span class="font-kr-display text-sm text-purple-200 whitespace-nowrap">종이컵 카운터</span>
                <span data-cup-locked-notice class="font-kr-ui text-[11px] text-slate-400 truncate">
                  3D 컵 · 매트릭스 · ↑/↓ 동기화
                </span>
              </div>

              <div class="flex items-center justify-between gap-3">
                <div class="flex items-baseline gap-1">
                  <span
                    data-cup-count
                    class="font-display text-3xl lg:text-4xl font-bold cyber-gradient-text"
                  >0</span>
                  <span class="font-mono-tabular text-sm text-slate-400">/ 30</span>
                </div>

                <div class="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-cup-up
                    aria-label="쓰러뜨린 컵 1개 증가"
                    class="btn-cyber-primary w-12 h-9 rounded-lg font-bold text-base flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-purple-300"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    data-cup-down
                    aria-label="쓰러뜨린 컵 1개 감소"
                    class="btn-cyber-ghost w-12 h-9 rounded-lg font-bold text-base flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-sky-300"
                  >
                    ▼
                  </button>
                </div>
              </div>

              <!-- 30-Cup Neon Status Matrix (10 x 3 matching 3-tier shelf) -->
              <div
                data-cup-matrix
                class="grid grid-cols-[repeat(10,minmax(0,1fr))] gap-1"
                aria-label="30개 종이컵 개별 상태 매트릭스"
              ></div>
            </div>
          </section>

          <!-- Center 3D Cyberpunk Arena Viewport -->
          <section
            aria-label="3D 종이컵 경기장"
            class="h-[175px] md:h-auto md:flex-1 min-h-0 cyber-card rounded-xl relative overflow-hidden shrink-0 md:shrink"
          >
            <div data-stage-mount class="absolute inset-0 w-full h-full"></div>

            <!-- Top Operator Sync Notice & Finished Lock Banner -->
            <div class="pointer-events-none absolute top-2.5 left-2.5 right-2.5 flex flex-wrap items-start justify-between gap-2 z-10">
              <div class="font-kr-ui px-2.5 py-1 rounded-lg bg-[#080a1d]/90 border border-purple-500/30 text-[11px] text-slate-300">
                실제 컵은 자동 감지되지 않으며 운영자 입력과 3D 컵(30개)이 동기화됩니다.
              </div>
              <div
                data-finished-banner
                class="hidden font-kr-ui px-3 py-1 rounded-lg bg-pink-950/95 border border-pink-400/70 text-xs font-semibold text-pink-100 shadow-[0_0_20px_rgba(236,72,153,0.45)]"
              >
                타이머 종료 · 점수 입력 잠금됨 · '기록 저장' 후 '다음 참가자' 진행
              </div>
            </div>

            <!-- WebGL Context Lost Fallback -->
            <div
              data-webgl-lost
              class="hidden absolute inset-0 z-20 flex items-center justify-center bg-[#060714]/95 p-4 text-center"
            >
              <div class="max-w-sm rounded-xl border border-purple-500/40 bg-[#0d1026] p-4">
                <p class="font-kr-display text-sm text-purple-300">3D 그래픽 컨텍스트 복구 중</p>
                <p class="mt-1 font-kr-ui text-xs text-slate-400">타이머, 카운터, 리더보드 기록 기능은 정상 작동합니다.</p>
              </div>
            </div>
          </section>
        </main>

        <!-- RIGHT RAIL: #1 Champion Spotlight + Real-Time Leaderboard (Internal Scroll Only) -->
        <aside
          aria-label="실시간 리더보드"
          class="w-full md:w-[260px] lg:w-[296px] xl:w-[336px] shrink-0 flex flex-col gap-2.5 min-h-0"
        >
          <!-- #1 Champion Spotlight Card -->
          <div data-champion-card class="cyber-card-featured rounded-xl p-3 shrink-0"></div>

          <!-- Real-Time Leaderboard List -->
          <div class="cyber-card rounded-xl flex-1 min-h-0 flex flex-col overflow-hidden">
            <div class="px-3.5 py-2.5 border-b border-purple-500/20 flex items-center justify-between gap-2 shrink-0">
              <div class="min-w-0">
                <h2 class="font-kr-display text-sm text-white tracking-wide">실시간 리더보드</h2>
                <p class="font-kr-ui text-[11px] text-slate-400 truncate">쓰러뜨린 컵 순 · 동점 시 선등록 우선</p>
              </div>
              <span data-leaderboard-count class="font-mono-tabular text-xs font-bold text-sky-300 whitespace-nowrap">
                0명
              </span>
            </div>

            <div
              data-leaderboard-list
              class="flex-1 min-h-0 overflow-y-auto cyber-scroll p-2.5 space-y-2"
            ></div>
          </div>
        </aside>
      </div>

      <!-- Confirmation Modal -->
      <div
        data-modal-backdrop
        class="hidden fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
      >
        <div class="w-full max-w-md cyber-card-featured rounded-2xl p-5 shadow-2xl">
          <h3 data-modal-title class="font-kr-display text-base text-white"></h3>
          <p data-modal-desc class="font-kr-ui mt-2 text-sm text-slate-300 leading-relaxed"></p>
          <div class="mt-5 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              data-modal-cancel
              class="btn-cyber-ghost font-kr-ui px-4 py-2 rounded-xl text-xs font-medium"
            >
              취소
            </button>
            <button
              type="button"
              data-modal-secondary
              class="font-kr-ui px-4 py-2 rounded-xl border border-pink-500/45 bg-pink-950/50 hover:bg-pink-900/60 text-xs font-semibold text-pink-200 transition-colors"
            ></button>
            <button
              type="button"
              data-modal-primary
              class="btn-cyber-primary font-kr-display px-4 py-2 rounded-xl text-xs"
            ></button>
          </div>
        </div>
      </div>
    `;

    this.stageMountEl = this.root.querySelector('[data-stage-mount]')!;
    this.nameInput = this.root.querySelector('[data-name-input]')!;
    this.nameErrorEl = this.root.querySelector('[data-name-error]')!;
    this.unsavedNoticeEl = this.root.querySelector('[data-unsaved-notice]')!;
    this.editingBannerEl = this.root.querySelector('[data-editing-banner]')!;
    this.saveBtn = this.root.querySelector('[data-save-btn]')!;
    this.nextBtn = this.root.querySelector('[data-next-btn]')!;

    this.ringProgressEl = this.root.querySelector('[data-ring-progress]')!;
    this.ringCountEl = this.root.querySelector('[data-ring-count]')!;
    this.ringPercentEl = this.root.querySelector('[data-ring-percent]')!;

    this.soundSwitchBtn = this.root.querySelector('[data-sound-switch]')!;
    this.soundThumbEl = this.root.querySelector('[data-sound-thumb]')!;
    this.soundLabelEl = this.root.querySelector('[data-sound-label]')!;
    this.resetEventBtn = this.root.querySelector('[data-reset-event-btn]')!;

    this.timerReadoutEl = this.root.querySelector('[data-timer-readout]')!;
    this.timerStateLabelEl = this.root.querySelector('[data-timer-state-label]')!;
    this.timerBarFillEl = this.root.querySelector('[data-timer-bar-fill]')!;
    this.timerLockLabelEl = this.root.querySelector('[data-timer-lock-label]')!;
    this.durationControlsEl = this.root.querySelector('[data-duration-controls]')!;
    this.durationValueEl = this.root.querySelector('[data-duration-value]')!;
    this.startPauseBtn = this.root.querySelector('[data-start-pause-btn]')!;
    this.roundResetBtn = this.root.querySelector('[data-round-reset-btn]')!;

    this.cupCountEl = this.root.querySelector('[data-cup-count]')!;
    this.cupUpBtn = this.root.querySelector('[data-cup-up]')!;
    this.cupDownBtn = this.root.querySelector('[data-cup-down]')!;
    this.cupMatrixEl = this.root.querySelector('[data-cup-matrix]')!;
    this.cupLockedNoticeEl = this.root.querySelector('[data-cup-locked-notice]')!;
    this.finishedBannerEl = this.root.querySelector('[data-finished-banner]')!;
    this.webglLostBannerEl = this.root.querySelector('[data-webgl-lost]')!;

    this.championCardEl = this.root.querySelector('[data-champion-card]')!;
    this.leaderboardListEl = this.root.querySelector('[data-leaderboard-list]')!;
    this.leaderboardCountEl = this.root.querySelector('[data-leaderboard-count]')!;

    this.modalBackdropEl = this.root.querySelector('[data-modal-backdrop]')!;
    this.modalTitleEl = this.root.querySelector('[data-modal-title]')!;
    this.modalDescEl = this.root.querySelector('[data-modal-desc]')!;
    this.modalPrimaryBtn = this.root.querySelector('[data-modal-primary]')!;
    this.modalSecondaryBtn = this.root.querySelector('[data-modal-secondary]')!;
    this.modalCancelBtn = this.root.querySelector('[data-modal-cancel]')!;
  }

  private bindEvents(): void {
    this.soundSwitchBtn.addEventListener('click', () => {
      const current = this.store.getState().soundEnabled;
      this.store.setSoundEnabled(!current);
    });

    this.resetEventBtn.addEventListener('click', () => {
      const state = this.store.getState();
      if (state.records.length === 0 && !state.hasUnsavedChanges && !state.timerLocked) {
        this.store.resetEvent();
        return;
      }
      this.openGuardModal({ type: 'resetEvent' });
    });

    this.nameInput.addEventListener('input', () => {
      this.nameErrorEl.classList.add('hidden');
      this.store.setDraftName(this.nameInput.value);
    });

    this.nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.handleSaveClick();
      }
    });

    this.saveBtn.addEventListener('click', () => this.handleSaveClick());

    this.nextBtn.addEventListener('click', () => {
      const state = this.store.getState();
      if (state.hasUnsavedChanges) {
        this.openGuardModal({ type: 'nextParticipant' });
      } else {
        this.store.nextParticipant();
      }
    });

    this.durationControlsEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const deltaBtn = target.closest('[data-dur-delta]') as HTMLElement | null;
      if (deltaBtn) {
        const delta = Number(deltaBtn.dataset.durDelta);
        const cur = this.store.getState().eventTimerDurationSec;
        this.store.setEventTimerDuration(
          Math.min(MAX_TIMER_DURATION_SEC, Math.max(MIN_TIMER_DURATION_SEC, cur + delta)),
        );
        return;
      }
      const presetBtn = target.closest('[data-dur-preset]') as HTMLElement | null;
      if (presetBtn) {
        const preset = Number(presetBtn.dataset.durPreset);
        this.store.setEventTimerDuration(preset);
      }
    });

    this.startPauseBtn.addEventListener('click', () => {
      const status = this.store.getState().timerStatus;
      if (status === 'running') {
        this.store.pauseTimer();
      } else if (status === 'idle' || status === 'paused') {
        this.store.startOrResumeTimer();
      }
    });

    this.roundResetBtn.addEventListener('click', () => {
      this.store.resetRoundTimer();
    });

    this.cupUpBtn.addEventListener('click', () => {
      this.store.knockNextCup();
    });

    this.cupDownBtn.addEventListener('click', () => {
      this.store.restoreLastCup();
    });

    this.cupMatrixEl.addEventListener('click', (e) => {
      const cell = (e.target as HTMLElement).closest('[data-cup-idx]') as HTMLElement | null;
      if (!cell) return;
      const idx = Number(cell.dataset.cupIdx);
      if (Number.isInteger(idx)) {
        this.store.toggleCup(idx);
      }
    });

    window.addEventListener('keydown', this.handleGlobalKeyDown);

    this.leaderboardListEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const deleteBtn = target.closest('[data-delete-id]') as HTMLElement | null;
      if (deleteBtn) {
        e.stopPropagation();
        const id = deleteBtn.dataset.deleteId!;
        this.openDeleteModal(id);
        return;
      }
      const row = target.closest('[data-record-id]') as HTMLElement | null;
      if (row) {
        const recordId = row.dataset.recordId!;
        const state = this.store.getState();
        if (state.editingRecordId === recordId) return;
        if (state.hasUnsavedChanges) {
          this.openGuardModal({ type: 'selectRecord', recordId });
        } else {
          this.store.selectRecord(recordId);
        }
      }
    });

    this.leaderboardListEl.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const target = e.target as HTMLElement;
      if (target.closest('[data-delete-id]')) return;
      const row = target.closest('[data-record-id]') as HTMLElement | null;
      if (!row) return;
      e.preventDefault();
      const recordId = row.dataset.recordId!;
      const state = this.store.getState();
      if (state.editingRecordId === recordId) return;
      if (state.hasUnsavedChanges) {
        this.openGuardModal({ type: 'selectRecord', recordId });
      } else {
        this.store.selectRecord(recordId);
      }
    });

    this.modalCancelBtn.addEventListener('click', () => this.closeModal());
    this.modalBackdropEl.addEventListener('click', (e) => {
      if (e.target === this.modalBackdropEl) this.closeModal();
    });

    this.modalPrimaryBtn.addEventListener('click', () => {
      if (this.confirmDeleteId) {
        this.store.deleteRecord(this.confirmDeleteId);
        this.closeModal();
        return;
      }
      if (!this.pendingAction) return;
      const action = this.pendingAction;
      if (action.type === 'resetEvent') {
        this.store.resetEvent();
        this.closeModal();
        return;
      }
      const res = this.store.saveRecord();
      if (!res.ok) {
        this.closeModal();
        this.showNameError(res.error ?? '참가자 이름을 입력해 주세요.');
        return;
      }
      this.executeGuardedAction(action);
      this.closeModal();
    });

    this.modalSecondaryBtn.addEventListener('click', () => {
      if (this.confirmDeleteId) {
        this.closeModal();
        return;
      }
      if (!this.pendingAction) return;
      const action = this.pendingAction;
      this.executeGuardedAction(action);
      this.closeModal();
    });
  }

  private handleGlobalKeyDown = (e: KeyboardEvent): void => {
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
      return;
    }
    if (!this.modalBackdropEl.classList.contains('hidden')) return;

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.store.knockNextCup();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.store.restoreLastCup();
    } else if (e.key === ' ') {
      e.preventDefault();
      const status = this.store.getState().timerStatus;
      if (status === 'running') {
        this.store.pauseTimer();
      } else if (status === 'idle' || status === 'paused') {
        this.store.startOrResumeTimer();
      }
    }
  };

  private handleSaveClick(): void {
    const res = this.store.saveRecord();
    if (!res.ok) {
      this.showNameError(res.error ?? '참가자 이름을 입력해 주세요.');
    } else {
      this.nameErrorEl.classList.add('hidden');
    }
  }

  private showNameError(msg: string): void {
    this.nameErrorEl.textContent = msg;
    this.nameErrorEl.classList.remove('hidden');
    this.nameInput.focus();
  }

  private executeGuardedAction(action: PendingGuardAction): void {
    if (action.type === 'selectRecord') {
      this.store.selectRecord(action.recordId);
    } else if (action.type === 'nextParticipant') {
      this.store.nextParticipant();
    } else if (action.type === 'resetEvent') {
      this.store.resetEvent();
    }
  }

  private openGuardModal(action: PendingGuardAction): void {
    this.confirmDeleteId = null;
    this.pendingAction = action;

    if (action.type === 'resetEvent') {
      this.modalTitleEl.textContent = '새 행사 초기화';
      this.modalDescEl.textContent =
        '모든 참가자 순위 기록을 삭제하고 행사 제한 시간 잠금을 해제합니다. 계속하시겠습니까?';
      this.modalPrimaryBtn.textContent = '모두 초기화';
      this.modalPrimaryBtn.className =
        'btn-cyber-pink font-kr-display px-4 py-2 rounded-xl text-xs';
      this.modalSecondaryBtn.classList.add('hidden');
    } else {
      this.modalTitleEl.textContent = '저장되지 않은 점수 변경';
      this.modalDescEl.textContent =
        '현재 참가자의 변경된 점수가 아직 저장되지 않았습니다. 저장한 뒤 이동할까요, 아니면 변경사항을 버릴까요?';
      this.modalPrimaryBtn.textContent = '저장 후 계속';
      this.modalPrimaryBtn.className =
        'btn-cyber-primary font-kr-display px-4 py-2 rounded-xl text-xs';
      this.modalSecondaryBtn.textContent = '변경 버리고 계속';
      this.modalSecondaryBtn.classList.remove('hidden');
    }

    this.modalBackdropEl.classList.remove('hidden');
  }

  private openDeleteModal(recordId: string): void {
    const rec = this.store.getState().records.find((r) => r.id === recordId);
    if (!rec) return;
    this.pendingAction = null;
    this.confirmDeleteId = recordId;
    this.modalTitleEl.textContent = '참가자 기록 삭제';
    this.modalDescEl.textContent = `"${rec.name}" (${rec.cupsKnocked}개) 기록을 리더보드에서 삭제하시겠습니까?`;
    this.modalPrimaryBtn.textContent = '삭제';
    this.modalPrimaryBtn.className =
      'btn-cyber-pink font-kr-display px-4 py-2 rounded-xl text-xs';
    this.modalSecondaryBtn.classList.add('hidden');
    this.modalBackdropEl.classList.remove('hidden');
  }

  private closeModal(): void {
    this.pendingAction = null;
    this.confirmDeleteId = null;
    this.modalBackdropEl.classList.add('hidden');
  }

  render(state: ArenaState): void {
    this.soundLabelEl.textContent = state.soundEnabled ? '사운드 켜짐' : '사운드 꺼짐';
    this.soundSwitchBtn.setAttribute('aria-checked', String(state.soundEnabled));
    this.soundSwitchBtn.className = state.soundEnabled
      ? 'w-10 h-5 rounded-full p-0.5 bg-gradient-to-r from-purple-600 to-blue-500 transition-colors flex items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-purple-300'
      : 'w-10 h-5 rounded-full p-0.5 bg-slate-700 transition-colors flex items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-purple-300';
    this.soundThumbEl.className = state.soundEnabled
      ? 'w-4 h-4 rounded-full bg-white shadow transition-transform translate-x-5'
      : 'w-4 h-4 rounded-full bg-slate-300 shadow transition-transform translate-x-0';

    if (this.nameInput.value !== state.draftName) {
      this.nameInput.value = state.draftName;
    }

    this.unsavedNoticeEl.classList.toggle('hidden', !state.hasUnsavedChanges);
    if (state.editingRecordId) {
      const rec = state.records.find((r) => r.id === state.editingRecordId);
      if (rec) {
        this.editingBannerEl.textContent = `수정 중: ${rec.name} (${rec.cupsKnocked}개 · 선등록 #${rec.registrationOrder})`;
        this.editingBannerEl.classList.remove('hidden');
      } else {
        this.editingBannerEl.classList.add('hidden');
      }
    } else {
      this.editingBannerEl.classList.add('hidden');
    }

    const saveHighlight =
      state.hasUnsavedChanges || state.timerStatus === 'finished';
    this.saveBtn.textContent = state.editingRecordId ? '수정 저장' : '기록 저장';
    this.saveBtn.className = saveHighlight
      ? 'btn-cyber-pink font-kr-display flex-1 h-9 px-3 rounded-lg text-sm tracking-wide whitespace-nowrap focus-visible:outline-2 focus-visible:outline-pink-300'
      : 'btn-cyber-primary font-kr-display flex-1 h-9 px-3 rounded-lg text-sm tracking-wide whitespace-nowrap focus-visible:outline-2 focus-visible:outline-purple-300';

    const secStr = formatSeconds(state.remainingMs);
    const totalMs = Math.max(1, state.eventTimerDurationSec * 1000);
    const ratio = Math.max(0, Math.min(1, state.remainingMs / totalMs));
    this.timerBarFillEl.style.width = `${(ratio * 100).toFixed(2)}%`;

    const isUrgent =
      state.timerStatus === 'running' && state.remainingMs <= 5000;
    const isFinished = state.timerStatus === 'finished';

    this.timerReadoutEl.innerHTML = `${secStr}<span class="text-sm font-medium text-slate-400 ml-0.5">s</span>`;
    this.timerReadoutEl.className = isFinished
      ? 'font-mono-tabular text-3xl lg:text-4xl font-bold tracking-tight text-pink-400'
      : isUrgent
        ? 'font-mono-tabular text-3xl lg:text-4xl font-bold tracking-tight text-amber-300'
        : 'font-mono-tabular text-3xl lg:text-4xl font-bold tracking-tight text-white';

    const stateLabels: Record<ArenaState['timerStatus'], string> = {
      idle: '대기 중',
      running: '진행 중',
      paused: '일시정지',
      finished: '시간 종료',
    };
    this.timerStateLabelEl.textContent = stateLabels[state.timerStatus];
    this.timerStateLabelEl.className = isFinished
      ? 'font-kr-display text-xs text-pink-400 whitespace-nowrap'
      : state.timerStatus === 'running'
        ? 'font-kr-display text-xs text-sky-300 whitespace-nowrap'
        : state.timerStatus === 'paused'
          ? 'font-kr-display text-xs text-amber-300 whitespace-nowrap'
          : 'font-kr-display text-xs text-purple-300 whitespace-nowrap';

    this.timerLockLabelEl.textContent = state.timerLocked
      ? `${state.eventTimerDurationSec}초 고정`
      : '시작 전 조절 가능';
    this.timerLockLabelEl.className = state.timerLocked
      ? 'font-kr-ui text-[11px] text-amber-300/90 truncate'
      : 'font-kr-ui text-[11px] text-slate-400 truncate';

    this.durationValueEl.textContent = `${state.eventTimerDurationSec}s`;
    const canEditDuration = !state.timerLocked && state.timerStatus === 'idle';
    this.durationControlsEl
      .querySelectorAll('button')
      .forEach((btn) => {
        (btn as HTMLButtonElement).disabled = !canEditDuration;
        btn.classList.toggle('opacity-35', !canEditDuration);
        btn.classList.toggle('cursor-not-allowed', !canEditDuration);
      });

    if (state.timerStatus === 'running') {
      this.startPauseBtn.textContent = '일시정지';
      this.startPauseBtn.disabled = false;
      this.startPauseBtn.className =
        'btn-cyber-pink font-kr-display flex-1 h-8 px-3 rounded-lg text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-pink-300';
    } else if (state.timerStatus === 'paused') {
      this.startPauseBtn.textContent = '재개';
      this.startPauseBtn.disabled = false;
      this.startPauseBtn.className =
        'btn-cyber-primary font-kr-display flex-1 h-8 px-3 rounded-lg text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-purple-300';
    } else if (state.timerStatus === 'finished') {
      this.startPauseBtn.textContent = '종료됨';
      this.startPauseBtn.disabled = true;
      this.startPauseBtn.className =
        'font-kr-display flex-1 h-8 px-3 rounded-lg bg-slate-800/80 border border-slate-700 text-slate-500 text-sm cursor-not-allowed whitespace-nowrap';
    } else {
      this.startPauseBtn.textContent = '시작';
      this.startPauseBtn.disabled = false;
      this.startPauseBtn.className =
        'btn-cyber-primary font-kr-display flex-1 h-8 px-3 rounded-lg text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-purple-300';
    }

    const cupsKnocked = countKnockedCups(state.draftCupStates);
    const pct = Math.round((cupsKnocked / TOTAL_CUPS) * 100);
    const dashOffset = RING_CIRCUMFERENCE * (1 - cupsKnocked / TOTAL_CUPS);
    this.ringProgressEl.style.strokeDashoffset = dashOffset.toFixed(2);
    this.ringCountEl.textContent = String(cupsKnocked);
    this.ringPercentEl.textContent = `${pct}%`;

    this.cupCountEl.textContent = String(cupsKnocked);
    this.cupUpBtn.disabled = isFinished || cupsKnocked >= TOTAL_CUPS;
    this.cupDownBtn.disabled = isFinished || cupsKnocked <= 0;

    this.finishedBannerEl.classList.toggle('hidden', !isFinished);
    this.cupLockedNoticeEl.textContent = isFinished
      ? '타이머 종료: 점수 수정 잠김'
      : '3D 컵 · 매트릭스 · ↑/↓ 동기화';
    this.cupLockedNoticeEl.className = isFinished
      ? 'font-kr-ui text-[11px] font-semibold text-pink-300 truncate'
      : 'font-kr-ui text-[11px] text-slate-400 truncate';

    const matrixSig = `${isFinished}|${state.draftCupStates.map((b) => (b ? '1' : '0')).join('')}`;
    if (matrixSig !== this.prevCupMatrixSig) {
      this.prevCupMatrixSig = matrixSig;
      this.renderCupMatrix(state.draftCupStates, isFinished);
    }

    const signature = JSON.stringify({
      records: state.records.map((r) => [r.id, r.name, r.cupsKnocked, r.updatedAt]),
      editingRecordId: state.editingRecordId,
      lastSavedId: state.lastSavedId,
    });
    if (signature !== this.prevRecordSignature) {
      this.prevRecordSignature = signature;
      this.renderChampionSpotlight(state.records[0]);
      this.renderLeaderboard(state);
    }
  }

  private renderCupMatrix(cupStates: boolean[], locked: boolean): void {
    this.cupMatrixEl.innerHTML = cupStates
      .map((knocked, idx) => {
        const num = idx + 1;
        const cls = knocked
          ? 'bg-gradient-to-br from-purple-500 to-pink-500 border-pink-300/70 text-white shadow-[0_0_8px_rgba(236,72,153,0.45)]'
          : 'bg-[#080a1c] border-indigo-500/30 text-slate-400 hover:border-sky-400/70 hover:text-sky-200';
        const disabledAttr = locked ? 'disabled' : '';
        return `
          <button
            type="button"
            data-cup-idx="${idx}"
            ${disabledAttr}
            title="컵 #${num} (${knocked ? '쓰러짐' : '서 있음'})"
            class="h-[18px] rounded text-[10px] leading-none font-mono-tabular font-semibold border transition-all flex items-center justify-center ${cls} disabled:opacity-55 disabled:cursor-not-allowed"
          >
            ${num}
          </button>
        `;
      })
      .join('');
  }

  private renderChampionSpotlight(top?: PlayerRecord): void {
    if (!top) {
      this.championCardEl.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <div>
            <span class="font-kr-display text-xs text-pink-300">현재 1위 챔피언</span>
            <p class="mt-0.5 font-kr-ui text-sm font-semibold text-slate-300">첫 번째 기록 대기 중</p>
          </div>
          <span class="font-display text-2xl font-bold text-slate-500">--</span>
        </div>
      `;
      return;
    }

    const pct = Math.round((top.cupsKnocked / TOTAL_CUPS) * 100);
    this.championCardEl.innerHTML = `
      <div class="flex items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="flex items-center gap-2 text-[11px] text-amber-300">
            <span class="font-kr-display">현재 1위 챔피언</span>
            <span aria-hidden="true">·</span>
            <span class="font-kr-ui text-slate-400">제한 ${top.timerDurationSec}초</span>
          </div>
          <p class="mt-0.5 font-kr-display text-lg text-white truncate">${escapeHtml(top.name)}</p>
        </div>
        <div class="text-right shrink-0">
          <span class="font-display text-3xl font-bold cyber-gradient-text">${top.cupsKnocked}</span>
          <span class="font-kr-ui text-xs text-slate-300 ml-0.5">개</span>
        </div>
      </div>
      <div class="mt-2 h-1.5 w-full rounded-full bg-[#070919] overflow-hidden border border-pink-500/25">
        <div
          class="h-full rounded-full bg-gradient-to-r from-amber-400 via-pink-500 to-purple-500"
          style="width: ${pct}%"
        ></div>
      </div>
    `;
  }

  private renderLeaderboard(state: ArenaState): void {
    this.leaderboardCountEl.textContent = `${state.records.length}명`;

    this.prevRowTops.clear();
    this.leaderboardListEl
      .querySelectorAll<HTMLElement>('[data-record-id]')
      .forEach((el) => {
        const id = el.dataset.recordId;
        if (id) this.prevRowTops.set(id, el.getBoundingClientRect().top);
      });

    if (state.records.length === 0) {
      this.leaderboardListEl.innerHTML = `
        <div class="rounded-xl border border-dashed border-purple-500/30 bg-[#080a1c]/70 p-4 text-center">
          <p class="font-kr-display text-sm text-slate-200">등록된 기록이 없습니다</p>
          <p class="mt-1 font-kr-ui text-xs text-slate-400 leading-relaxed">
            왼쪽에서 참가자 이름을 입력하고 점수를 맞춘 뒤 <strong class="text-purple-300">기록 저장</strong>을 누르세요.
          </p>
        </div>
      `;
      return;
    }

    this.leaderboardListEl.innerHTML = state.records
      .map((rec: PlayerRecord, index: number) => {
        const rank = index + 1;
        const isEditing = state.editingRecordId === rec.id;
        const isJustSaved = state.lastSavedId === rec.id;
        const delta = state.rankDeltas[rec.id] ?? 0;
        const barPct = Math.round((rec.cupsKnocked / TOTAL_CUPS) * 100);

        const rankColor =
          rank === 1
            ? 'text-amber-300'
            : rank === 2
              ? 'text-sky-300'
              : rank === 3
                ? 'text-pink-300'
                : 'text-slate-400';

        const cardStyle = isEditing
          ? 'border-pink-400/80 bg-[#1a163d] shadow-[0_0_16px_rgba(236,72,153,0.25)]'
          : rank === 1
            ? 'border-amber-400/45 bg-[#131433] hover:border-amber-300/70'
            : 'border-purple-500/25 bg-[#0b0e24] hover:border-sky-400/55';

        const promoClass = isJustSaved && delta >= 0 ? 'rank-promoted' : '';
        const deltaLabel =
          delta > 0
            ? `<span class="text-[11px] font-mono-tabular font-semibold text-sky-300">▲${delta}</span>`
            : delta < 0
              ? `<span class="text-[11px] font-mono-tabular font-semibold text-rose-400">▼${Math.abs(delta)}</span>`
              : '';

        return `
          <div
            data-record-id="${escapeHtml(rec.id)}"
            role="button"
            tabindex="0"
            class="group rounded-xl border ${cardStyle} ${promoClass} px-3 py-2 cursor-pointer transition-all"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span class="font-display text-sm font-bold w-6 shrink-0 ${rankColor}">
                  #${rank}
                </span>
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 min-w-0">
                    <span class="font-kr-ui text-sm font-semibold text-white truncate">${escapeHtml(rec.name)}</span>
                    ${deltaLabel}
                  </div>
                  <div class="font-kr-ui text-[10px] text-slate-400 truncate">
                    제한 ${rec.timerDurationSec}초 · 선등록 #${rec.registrationOrder}
                  </div>
                </div>
              </div>

              <div class="flex items-center gap-1.5 shrink-0">
                <div class="text-right">
                  <span class="font-display text-lg font-bold ${rank === 1 ? 'text-amber-300' : 'text-sky-300'}">
                    ${rec.cupsKnocked}
                  </span>
                  <span class="font-kr-ui text-[11px] text-slate-400 ml-0.5">개</span>
                </div>
                <button
                  type="button"
                  data-delete-id="${escapeHtml(rec.id)}"
                  aria-label="${escapeHtml(rec.name)} 기록 삭제"
                  class="w-6 h-6 rounded-md text-slate-500 hover:text-rose-300 hover:bg-rose-950/50 flex items-center justify-center transition-colors opacity-70 group-hover:opacity-100"
                >
                  ×
                </button>
              </div>
            </div>

            <div class="mt-1.5 h-1 w-full rounded-full bg-[#060714] overflow-hidden">
              <div
                class="h-full rounded-full bg-gradient-to-r from-purple-500 via-blue-500 to-pink-500"
                style="width: ${barPct}%"
              ></div>
            </div>
          </div>
        `;
      })
      .join('');

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduceMotion && this.prevRowTops.size > 0) {
      this.leaderboardListEl
        .querySelectorAll<HTMLElement>('[data-record-id]')
        .forEach((el) => {
          const id = el.dataset.recordId;
          if (!id) return;
          const oldTop = this.prevRowTops.get(id);
          if (oldTop === undefined) return;
          const newTop = el.getBoundingClientRect().top;
          const dy = oldTop - newTop;
          if (Math.abs(dy) > 1) {
            el.style.transform = `translateY(${dy}px)`;
            el.style.transition = 'transform 0s';
            requestAnimationFrame(() => {
              el.style.transition = 'transform 340ms cubic-bezier(0.16, 1, 0.3, 1)';
              el.style.transform = 'translateY(0)';
            });
          }
        });
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleGlobalKeyDown);
  }
}
