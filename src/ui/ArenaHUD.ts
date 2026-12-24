import { BgmState, YouTubeBgmPlayer } from '../bgm';
import { ArenaStore, countKnockedCups } from '../store';
import {
  ArenaState,
  CUPS_PER_SHELF,
  MAX_TIMER_DURATION_SEC,
  MIN_TIMER_DURATION_SEC,
  PendingGuardAction,
  PlayerRecord,
  TOTAL_CUPS,
  VERSUS_TARGET_SCORE_OPTIONS,
  VersusMatchRecord,
  VersusPlayer,
} from '../types';

export interface ArenaHUDCallbacks {
  onVersusCupAction?: (result: 'hit' | 'miss', cupIndex: number) => void;
  onVersusPointAwarded?: (player: VersusPlayer, cupIndex: number) => void;
}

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

function formatReactionSeconds(ms: number): string {
  const clamped = Math.max(0, ms);
  return (clamped / 1000).toFixed(2);
}

function getCupShelfLocation(index: number): string {
  const floor = Math.floor(index / CUPS_PER_SHELF) + 1;
  const col = (index % CUPS_PER_SHELF) + 1;
  return `${floor}층 ${col}번`;
}

const RING_RADIUS = 34;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export class ArenaHUD {
  private root: HTMLElement;
  private store: ArenaStore;
  private callbacks: ArenaHUDCallbacks;
  private stageMountEl!: HTMLDivElement;

  private modeSoloBtn!: HTMLButtonElement;
  private modeVersusBtn!: HTMLButtonElement;

  // Solo sections
  private soloRegCardEl!: HTMLDivElement;
  private soloRingWrapEl!: HTMLDivElement;
  private soloTopSectionEl!: HTMLElement;
  private soloChampionCardEl!: HTMLDivElement;
  private soloLeaderboardCardEl!: HTMLDivElement;
  private stageNoticeEl!: HTMLDivElement;

  // Versus sections
  private vsSetupCardEl!: HTMLDivElement;
  private vsGuideWrapEl!: HTMLDivElement;
  private vsTopSectionEl!: HTMLElement;
  private vsMatrixWrapEl!: HTMLDivElement;
  private vsMatrixEl!: HTMLDivElement;
  private vsP1Input!: HTMLInputElement;
  private vsP2Input!: HTMLInputElement;
  private vsTargetGroupEl!: HTMLDivElement;
  private vsP1NameLabelEl!: HTMLSpanElement;
  private vsP2NameLabelEl!: HTMLSpanElement;
  private vsP1ScoreEl!: HTMLSpanElement;
  private vsP2ScoreEl!: HTMLSpanElement;
  private vsP1AwardBtn!: HTMLButtonElement;
  private vsP2AwardBtn!: HTMLButtonElement;
  private vsRoundLabelEl!: HTMLSpanElement;
  private vsTargetNumberEl!: HTMLDivElement;
  private vsTargetLocEl!: HTMLSpanElement;
  private vsStopwatchEl!: HTMLDivElement;
  private vsPrimaryBtn!: HTMLButtonElement;
  private vsRerollBtn!: HTMLButtonElement;
  private vsResetMatchBtn!: HTMLButtonElement;
  private vsOverlayBannerEl!: HTMLDivElement;
  private vsSummaryCardEl!: HTMLDivElement;
  private vsHistoryCardEl!: HTMLDivElement;
  private vsHistoryCountEl!: HTMLSpanElement;
  private vsHistoryListEl!: HTMLDivElement;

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

  private bgm!: YouTubeBgmPlayer;
  private bgmUnsub: (() => void) | null = null;
  private bgmShowVideo = false;
  private bgmMountWrapEl!: HTMLDivElement;
  private bgmMountEl!: HTMLDivElement;
  private bgmUrlInput!: HTMLInputElement;
  private bgmLoadBtn!: HTMLButtonElement;
  private bgmPlayBtn!: HTMLButtonElement;
  private bgmLoopBtn!: HTMLButtonElement;
  private bgmVideoToggleBtn!: HTMLButtonElement;
  private bgmClearBtn!: HTMLButtonElement;
  private bgmVolumeInput!: HTMLInputElement;
  private bgmVolumeLabelEl!: HTMLSpanElement;
  private bgmStatusEl!: HTMLParagraphElement;

  private pendingAction: PendingGuardAction | null = null;
  private confirmDeleteId: string | null = null;
  private confirmDeleteVersusId: string | null = null;
  private prevRecordSignature = '';
  private prevCupMatrixSig = '';
  private prevVsMatrixSig = '';
  private prevVsHistorySig = '';
  private prevVsSummarySig = '';
  private prevVsOverlaySig = '';
  private prevRowTops = new Map<string, number>();

  constructor(root: HTMLElement, store: ArenaStore, callbacks: ArenaHUDCallbacks = {}) {
    this.root = root;
    this.store = store;
    this.callbacks = callbacks;
    this.buildShell();
    this.bgm = new YouTubeBgmPlayer(this.bgmMountEl);
    this.bgmUnsub = this.bgm.subscribe((bgmState) => this.renderBgm(bgmState));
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

          <!-- Mode Switcher -->
          <div class="cyber-card rounded-xl p-1 grid grid-cols-2 gap-1 shrink-0" role="tablist" aria-label="게임 모드 선택">
            <button
              type="button"
              role="tab"
              data-mode-btn="solo"
              aria-selected="true"
              class="h-8 rounded-lg font-kr-display text-xs transition-all cursor-pointer whitespace-nowrap"
            >
              개인 기록
            </button>
            <button
              type="button"
              role="tab"
              data-mode-btn="versus"
              aria-selected="false"
              class="h-8 rounded-lg font-kr-display text-xs transition-all cursor-pointer whitespace-nowrap"
            >
              1대1 대결
            </button>
          </div>

          <!-- SOLO: Participant Registration & Save Card -->
          <div data-solo-reg-card class="cyber-card rounded-xl p-3 flex flex-col gap-2 shrink-0">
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

          <!-- VERSUS: Player Setup Card -->
          <div data-vs-setup-card class="hidden cyber-card rounded-xl p-3 flex flex-col gap-2 shrink-0">
            <div class="flex items-center justify-between gap-2">
              <h2 class="font-kr-display text-sm text-purple-200">1대1 대결 설정</h2>
              <span class="font-kr-ui text-[10px] text-amber-300">선착순 정확 명중</span>
            </div>

            <div class="flex flex-col gap-1.5">
              <div class="flex items-center gap-1.5">
                <span class="w-7 text-center font-display text-[11px] font-bold text-sky-300 shrink-0">P1</span>
                <input
                  type="text"
                  data-vs-p1-input
                  maxlength="20"
                  placeholder="PLAYER 1"
                  aria-label="플레이어 1 이름"
                  class="font-kr-ui flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#070919] border border-sky-500/45 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-300 focus:shadow-[0_0_12px_rgba(56,189,248,0.28)] transition-all"
                />
              </div>
              <div class="flex items-center gap-1.5">
                <span class="w-7 text-center font-display text-[11px] font-bold text-pink-300 shrink-0">P2</span>
                <input
                  type="text"
                  data-vs-p2-input
                  maxlength="20"
                  placeholder="PLAYER 2"
                  aria-label="플레이어 2 이름"
                  class="font-kr-ui flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#070919] border border-pink-500/45 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-pink-300 focus:shadow-[0_0_12px_rgba(244,114,182,0.28)] transition-all"
                />
              </div>
            </div>

            <div class="flex items-center justify-between gap-2 pt-0.5">
              <span class="font-kr-ui text-[11px] text-slate-400 whitespace-nowrap">목표 점수</span>
              <div data-vs-target-group class="flex items-center gap-1">
                ${VERSUS_TARGET_SCORE_OPTIONS.map(
                  (score) =>
                    `<button type="button" data-vs-target="${score}" class="h-7 px-2 rounded-md border font-mono-tabular text-[11px] font-semibold transition-all cursor-pointer">${score}점</button>`,
                ).join('')}
              </div>
            </div>
          </div>

          <!-- Combined Progress Ring / Versus Guide + System Controls (Fits cleanly in 100vh) -->
          <div class="cyber-card rounded-xl p-3 md:flex-1 min-h-0 flex flex-col justify-between gap-2">
            <div data-solo-ring-wrap class="hidden md:flex items-center gap-3">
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
                  <span class="text-[10px] text-slate-400 font-mono-tabular">/ ${TOTAL_CUPS}</span>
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

            <div data-vs-guide-wrap class="hidden md:flex flex-col gap-1.5 text-[11px] font-kr-ui text-slate-300 leading-snug">
              <span class="font-kr-display text-xs text-purple-200">진행 규칙 · 단축키</span>
              <p class="text-slate-400">황금빛 목표 컵을 먼저 정확하게 맞춘 선수에게 +1점이 부여됩니다. 오답 컵은 점수가 오르지 않습니다.</p>
              <div class="grid grid-cols-3 gap-1 pt-0.5 text-center font-mono-tabular text-[10px]">
                <div class="rounded bg-[#070919] border border-sky-500/35 py-1 text-sky-300">Q · P1</div>
                <div class="rounded bg-[#070919] border border-pink-500/35 py-1 text-pink-300">P · P2</div>
                <div class="rounded bg-[#070919] border border-purple-500/35 py-1 text-purple-200">Space · 시작</div>
              </div>
            </div>

            <div class="pt-2 border-t border-purple-500/20 flex flex-col gap-1.5">
              <div class="flex items-center justify-between gap-2">
                <span class="font-kr-display text-xs text-purple-200 whitespace-nowrap">배경음악 · YouTube</span>
                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    data-bgm-video-toggle
                    class="px-1.5 py-0.5 rounded border border-purple-500/30 bg-[#070919] hover:border-sky-400/60 text-[10px] font-kr-ui text-slate-300 cursor-pointer transition-colors"
                  >
                    영상 보기
                  </button>
                  <button
                    type="button"
                    data-bgm-clear
                    title="링크 지우기"
                    class="w-5 h-5 rounded border border-purple-500/25 bg-[#070919] hover:border-rose-400/60 hover:text-rose-300 text-[11px] text-slate-400 flex items-center justify-center cursor-pointer transition-colors"
                  >
                    ×
                  </button>
                </div>
              </div>

              <div class="flex items-center gap-1">
                <input
                  type="text"
                  data-bgm-url-input
                  placeholder="유튜브 링크 붙여넣기..."
                  aria-label="유튜브 배경음악 링크"
                  class="font-kr-ui flex-1 min-w-0 h-7 px-2 rounded-md bg-[#070919] border border-purple-500/35 text-[11px] text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400 transition-all"
                />
                <button
                  type="button"
                  data-bgm-load
                  class="btn-cyber-primary font-kr-display h-7 px-2.5 rounded-md text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  재생
                </button>
              </div>

              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  data-bgm-play
                  class="btn-cyber-ghost font-kr-ui h-6 px-2 rounded text-[10px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  재생
                </button>
                <button
                  type="button"
                  data-bgm-loop
                  class="h-6 px-2 rounded border text-[10px] font-kr-ui font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  반복
                </button>
                <input
                  type="range"
                  data-bgm-volume
                  min="0"
                  max="100"
                  value="65"
                  aria-label="배경음악 볼륨"
                  class="flex-1 min-w-0 accent-pink-500 h-1 cursor-pointer"
                />
                <span data-bgm-volume-label class="font-mono-tabular text-[10px] text-slate-400 w-7 text-right shrink-0">65%</span>
              </div>

              <p data-bgm-status class="font-kr-ui text-[10px] text-slate-400 truncate leading-tight">
                링크를 넣고 재생하면 오디오만 흘러나옵니다.
              </p>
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
          <!-- SOLO Top Telemetry Row: Always 2 columns from sm(640px) upward so 3D viewport gets full vertical room -->
          <section data-solo-top-section aria-label="타이머 및 종이컵 카운터" class="grid grid-cols-1 sm:grid-cols-12 gap-2.5 shrink-0">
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
                  <span class="font-mono-tabular text-sm text-slate-400">/ ${TOTAL_CUPS}</span>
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

              <!-- ${TOTAL_CUPS}-Cup Neon Status Matrix (5 x 3 matching 3-tier shelf) -->
              <div
                data-cup-matrix
                class="grid grid-cols-[repeat(5,minmax(0,1fr))] gap-1"
                aria-label="${TOTAL_CUPS}개 종이컵 개별 상태 매트릭스"
              ></div>
            </div>
          </section>

          <!-- VERSUS Top Scoreboard & Target Strip -->
          <section data-vs-top-section aria-label="1대1 대결 스코어보드" class="hidden flex-col gap-2 shrink-0">
            <div class="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <!-- P1 Scoreboard -->
              <div class="sm:col-span-4 cyber-card rounded-xl p-2.5 border border-sky-400/40 flex flex-col justify-between gap-1.5">
                <div class="flex items-center justify-between gap-1.5">
                  <span data-vs-p1-name class="font-kr-display text-sm text-sky-300 truncate">PLAYER 1</span>
                  <span class="font-mono-tabular text-[10px] text-sky-300/80 shrink-0">P1 · Q</span>
                </div>
                <div class="flex items-center justify-between gap-2">
                  <span data-vs-p1-score class="font-display text-4xl font-bold text-sky-300 leading-none">0</span>
                  <button
                    type="button"
                    data-vs-p1-award
                    class="h-9 px-3 rounded-lg bg-gradient-to-br from-sky-500 to-blue-600 hover:brightness-110 active:scale-[0.98] border border-sky-300/50 font-kr-display text-xs text-white shadow-[0_0_16px_rgba(56,189,248,0.38)] disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap transition-all cursor-pointer"
                  >
                    P1 득점
                  </button>
                </div>
              </div>

              <!-- Target Cup & Stopwatch -->
              <div class="sm:col-span-4 cyber-card-featured rounded-xl p-2.5 flex flex-col justify-between gap-1.5 text-center">
                <div class="flex items-center justify-between gap-1 text-[11px]">
                  <span data-vs-round-label class="font-display font-bold text-purple-200 tracking-wider">READY</span>
                  <span data-vs-stopwatch class="font-mono-tabular font-bold text-amber-300">0.00s</span>
                </div>
                <div class="flex items-center justify-center gap-2">
                  <span class="font-kr-ui text-[11px] text-slate-400">목표</span>
                  <div data-vs-target-number class="font-display text-3xl font-bold text-amber-300 leading-none">--</div>
                  <span data-vs-target-loc class="font-kr-ui text-xs font-semibold text-amber-200/90">--</span>
                </div>
                <div class="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-vs-primary-btn
                    class="btn-cyber-primary font-kr-display flex-1 h-7 px-2 rounded-lg text-xs whitespace-nowrap cursor-pointer"
                  >
                    라운드 시작
                  </button>
                  <button
                    type="button"
                    data-vs-reroll-btn
                    title="목표 컵 다시 뽑기"
                    class="btn-cyber-ghost font-kr-ui h-7 px-2 rounded-lg text-[11px] whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                  >
                    재추첨
                  </button>
                  <button
                    type="button"
                    data-vs-reset-match-btn
                    title="현재 매치 점수 초기화"
                    class="btn-cyber-ghost font-kr-ui h-7 px-2 rounded-lg text-[11px] whitespace-nowrap cursor-pointer"
                  >
                    초기화
                  </button>
                </div>
              </div>

              <!-- P2 Scoreboard -->
              <div class="sm:col-span-4 cyber-card rounded-xl p-2.5 border border-pink-400/40 flex flex-col justify-between gap-1.5">
                <div class="flex items-center justify-between gap-1.5">
                  <span data-vs-p2-name class="font-kr-display text-sm text-pink-300 truncate">PLAYER 2</span>
                  <span class="font-mono-tabular text-[10px] text-pink-300/80 shrink-0">P2 · P</span>
                </div>
                <div class="flex items-center justify-between gap-2">
                  <span data-vs-p2-score class="font-display text-4xl font-bold text-pink-300 leading-none">0</span>
                  <button
                    type="button"
                    data-vs-p2-award
                    class="h-9 px-3 rounded-lg bg-gradient-to-br from-pink-500 to-rose-600 hover:brightness-110 active:scale-[0.98] border border-pink-300/50 font-kr-display text-xs text-white shadow-[0_0_16px_rgba(244,114,182,0.38)] disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap transition-all cursor-pointer"
                  >
                    P2 득점
                  </button>
                </div>
              </div>
            </div>

            <!-- Compact 5x3 Target Accuracy Matrix -->
            <div data-vs-matrix-wrap class="cyber-card rounded-xl px-2.5 py-2">
              <div
                data-vs-matrix
                class="grid grid-cols-[repeat(5,minmax(0,1fr))] gap-1"
                aria-label="1대1 대결 ${TOTAL_CUPS}개 종이컵 정확도 매트릭스"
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
              <div data-stage-notice class="font-kr-ui px-2.5 py-1 rounded-lg bg-[#080a1d]/90 border border-purple-500/30 text-[11px] text-slate-300">
                실제 컵은 자동 감지되지 않으며 운영자 입력과 3D 컵(${TOTAL_CUPS}개)이 동기화됩니다.
              </div>
              <div
                data-finished-banner
                class="hidden font-kr-ui px-3 py-1 rounded-lg bg-pink-950/95 border border-pink-400/70 text-xs font-semibold text-pink-100 shadow-[0_0_20px_rgba(236,72,153,0.45)]"
              >
                타이머 종료 · 점수 입력 잠금됨 · '기록 저장' 후 '다음 참가자' 진행
              </div>
            </div>

            <!-- 1v1 Versus Dynamic Overlay Banner (Bottom Center) -->
            <div data-vs-overlay-banner class="hidden absolute bottom-2.5 left-1/2 -translate-x-1/2 z-10 max-w-[94%]"></div>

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

        <!-- RIGHT RAIL: #1 Champion / Live Duel + Leaderboard / Match History (Internal Scroll Only) -->
        <aside
          aria-label="실시간 리더보드 및 대전 전적"
          class="w-full md:w-[260px] lg:w-[296px] xl:w-[336px] shrink-0 flex flex-col gap-2.5 min-h-0"
        >
          <!-- SOLO: #1 Champion Spotlight Card -->
          <div data-solo-champion-card class="cyber-card-featured rounded-xl p-3 shrink-0"></div>

          <!-- SOLO: Real-Time Leaderboard List -->
          <div data-solo-leaderboard-card class="cyber-card rounded-xl flex-1 min-h-0 flex flex-col overflow-hidden">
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

          <!-- VERSUS: Live Head-to-Head Card -->
          <div data-vs-summary-card class="hidden cyber-card-featured rounded-xl p-3 shrink-0"></div>

          <!-- VERSUS: Match History List -->
          <div data-vs-history-card class="hidden cyber-card rounded-xl flex-1 min-h-0 flex flex-col overflow-hidden">
            <div class="px-3.5 py-2.5 border-b border-purple-500/20 flex items-center justify-between gap-2 shrink-0">
              <div class="min-w-0">
                <h2 class="font-kr-display text-sm text-white tracking-wide">1대1 대전 전적</h2>
                <p class="font-kr-ui text-[11px] text-slate-400 truncate">최근 경기 결과 · 평균 반응속도</p>
              </div>
              <span data-vs-history-count class="font-mono-tabular text-xs font-bold text-pink-300 whitespace-nowrap">
                0경기
              </span>
            </div>

            <div
              data-vs-history-list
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

      <!-- YouTube BGM Hidden/Mini IFrame Container (keeps player alive across modes) -->
      <div
        data-bgm-mount-wrap
        class="fixed bottom-1 right-1 w-[200px] h-[112px] opacity-[0.002] pointer-events-none z-0 overflow-hidden"
      >
        <div data-bgm-mount class="w-full h-full"></div>
      </div>
    `;

    this.stageMountEl = this.root.querySelector('[data-stage-mount]')!;
    this.modeSoloBtn = this.root.querySelector('[data-mode-btn="solo"]')!;
    this.modeVersusBtn = this.root.querySelector('[data-mode-btn="versus"]')!;

    this.soloRegCardEl = this.root.querySelector('[data-solo-reg-card]')!;
    this.soloRingWrapEl = this.root.querySelector('[data-solo-ring-wrap]')!;
    this.soloTopSectionEl = this.root.querySelector('[data-solo-top-section]')!;
    this.soloChampionCardEl = this.root.querySelector('[data-solo-champion-card]')!;
    this.soloLeaderboardCardEl = this.root.querySelector('[data-solo-leaderboard-card]')!;
    this.stageNoticeEl = this.root.querySelector('[data-stage-notice]')!;

    this.vsSetupCardEl = this.root.querySelector('[data-vs-setup-card]')!;
    this.vsGuideWrapEl = this.root.querySelector('[data-vs-guide-wrap]')!;
    this.vsTopSectionEl = this.root.querySelector('[data-vs-top-section]')!;
    this.vsMatrixWrapEl = this.root.querySelector('[data-vs-matrix-wrap]')!;
    this.vsMatrixEl = this.root.querySelector('[data-vs-matrix]')!;
    this.vsP1Input = this.root.querySelector('[data-vs-p1-input]')!;
    this.vsP2Input = this.root.querySelector('[data-vs-p2-input]')!;
    this.vsTargetGroupEl = this.root.querySelector('[data-vs-target-group]')!;
    this.vsP1NameLabelEl = this.root.querySelector('[data-vs-p1-name]')!;
    this.vsP2NameLabelEl = this.root.querySelector('[data-vs-p2-name]')!;
    this.vsP1ScoreEl = this.root.querySelector('[data-vs-p1-score]')!;
    this.vsP2ScoreEl = this.root.querySelector('[data-vs-p2-score]')!;
    this.vsP1AwardBtn = this.root.querySelector('[data-vs-p1-award]')!;
    this.vsP2AwardBtn = this.root.querySelector('[data-vs-p2-award]')!;
    this.vsRoundLabelEl = this.root.querySelector('[data-vs-round-label]')!;
    this.vsTargetNumberEl = this.root.querySelector('[data-vs-target-number]')!;
    this.vsTargetLocEl = this.root.querySelector('[data-vs-target-loc]')!;
    this.vsStopwatchEl = this.root.querySelector('[data-vs-stopwatch]')!;
    this.vsPrimaryBtn = this.root.querySelector('[data-vs-primary-btn]')!;
    this.vsRerollBtn = this.root.querySelector('[data-vs-reroll-btn]')!;
    this.vsResetMatchBtn = this.root.querySelector('[data-vs-reset-match-btn]')!;
    this.vsOverlayBannerEl = this.root.querySelector('[data-vs-overlay-banner]')!;
    this.vsSummaryCardEl = this.root.querySelector('[data-vs-summary-card]')!;
    this.vsHistoryCardEl = this.root.querySelector('[data-vs-history-card]')!;
    this.vsHistoryCountEl = this.root.querySelector('[data-vs-history-count]')!;
    this.vsHistoryListEl = this.root.querySelector('[data-vs-history-list]')!;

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

    this.championCardEl = this.soloChampionCardEl;
    this.leaderboardListEl = this.root.querySelector('[data-leaderboard-list]')!;
    this.leaderboardCountEl = this.root.querySelector('[data-leaderboard-count]')!;

    this.modalBackdropEl = this.root.querySelector('[data-modal-backdrop]')!;
    this.modalTitleEl = this.root.querySelector('[data-modal-title]')!;
    this.modalDescEl = this.root.querySelector('[data-modal-desc]')!;
    this.modalPrimaryBtn = this.root.querySelector('[data-modal-primary]')!;
    this.modalSecondaryBtn = this.root.querySelector('[data-modal-secondary]')!;
    this.modalCancelBtn = this.root.querySelector('[data-modal-cancel]')!;

    this.bgmMountWrapEl = this.root.querySelector('[data-bgm-mount-wrap]')!;
    this.bgmMountEl = this.root.querySelector('[data-bgm-mount]')!;
    this.bgmUrlInput = this.root.querySelector('[data-bgm-url-input]')!;
    this.bgmLoadBtn = this.root.querySelector('[data-bgm-load]')!;
    this.bgmPlayBtn = this.root.querySelector('[data-bgm-play]')!;
    this.bgmLoopBtn = this.root.querySelector('[data-bgm-loop]')!;
    this.bgmVideoToggleBtn = this.root.querySelector('[data-bgm-video-toggle]')!;
    this.bgmClearBtn = this.root.querySelector('[data-bgm-clear]')!;
    this.bgmVolumeInput = this.root.querySelector('[data-bgm-volume]')!;
    this.bgmVolumeLabelEl = this.root.querySelector('[data-bgm-volume-label]')!;
    this.bgmStatusEl = this.root.querySelector('[data-bgm-status]')!;
  }

  private bindEvents(): void {
    this.modeSoloBtn.addEventListener('click', () => {
      this.store.setMode('solo');
    });

    this.modeVersusBtn.addEventListener('click', () => {
      this.store.setMode('versus');
    });

    this.bgmLoadBtn.addEventListener('click', () => {
      void this.bgm.load(this.bgmUrlInput.value, true);
    });

    this.bgmUrlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.bgm.load(this.bgmUrlInput.value, true);
      }
    });

    this.bgmPlayBtn.addEventListener('click', () => {
      this.bgm.togglePlay();
    });

    this.bgmLoopBtn.addEventListener('click', () => {
      this.bgm.setLoop(!this.bgm.getState().loop);
    });

    this.bgmVolumeInput.addEventListener('input', () => {
      this.bgm.setVolume(Number(this.bgmVolumeInput.value));
    });

    this.bgmClearBtn.addEventListener('click', () => {
      this.bgmShowVideo = false;
      this.updateBgmVideoVisibility();
      this.bgm.clear();
    });

    this.bgmVideoToggleBtn.addEventListener('click', () => {
      this.bgmShowVideo = !this.bgmShowVideo;
      this.updateBgmVideoVisibility();
    });

    this.soundSwitchBtn.addEventListener('click', () => {
      const current = this.store.getState().soundEnabled;
      this.store.setSoundEnabled(!current);
    });

    this.resetEventBtn.addEventListener('click', () => {
      const state = this.store.getState();
      if (state.mode === 'versus') {
        if (state.versus.matchHistory.length === 0) return;
        this.openGuardModal({ type: 'clearVersusHistory' });
        return;
      }
      if (state.records.length === 0 && !state.hasUnsavedChanges && !state.timerLocked) {
        this.store.resetEvent();
        return;
      }
      this.openGuardModal({ type: 'resetEvent' });
    });

    // Versus Mode event handlers
    this.vsP1Input.addEventListener('input', () => {
      this.store.setVersusPlayerName(1, this.vsP1Input.value);
    });

    this.vsP2Input.addEventListener('input', () => {
      this.store.setVersusPlayerName(2, this.vsP2Input.value);
    });

    this.vsTargetGroupEl.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('[data-vs-target]') as HTMLElement | null;
      if (!btn) return;
      const val = Number(btn.dataset.vsTarget);
      if (Number.isInteger(val)) {
        this.store.setVersusTargetScore(val);
      }
    });

    this.vsPrimaryBtn.addEventListener('click', () => {
      this.store.startVersusRound();
    });

    this.vsRerollBtn.addEventListener('click', () => {
      this.store.rerollVersusTarget();
    });

    this.vsResetMatchBtn.addEventListener('click', () => {
      this.store.resetVersusMatch();
    });

    this.vsP1AwardBtn.addEventListener('click', () => {
      this.awardVersusWithFX(1);
    });

    this.vsP2AwardBtn.addEventListener('click', () => {
      this.awardVersusWithFX(2);
    });

    this.vsMatrixEl.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('[data-vs-cup-idx]') as HTMLElement | null;
      if (!btn) return;
      const idx = Number(btn.dataset.vsCupIdx);
      if (Number.isInteger(idx)) {
        this.triggerVersusCupHit(idx);
      }
    });

    this.vsOverlayBannerEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('[data-vs-ov-p1]')) {
        this.awardVersusWithFX(1);
      } else if (target.closest('[data-vs-ov-p2]')) {
        this.awardVersusWithFX(2);
      } else if (target.closest('[data-vs-ov-next]')) {
        this.store.startVersusRound();
      }
    });

    this.vsHistoryListEl.addEventListener('click', (e) => {
      const delBtn = (e.target as HTMLElement).closest('[data-vs-del-id]') as HTMLElement | null;
      if (!delBtn) return;
      const id = delBtn.dataset.vsDelId!;
      this.openDeleteVersusModal(id);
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
      if (this.confirmDeleteVersusId) {
        this.store.deleteVersusMatch(this.confirmDeleteVersusId);
        this.closeModal();
        return;
      }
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
      if (action.type === 'clearVersusHistory') {
        this.store.clearVersusHistory();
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
      if (this.confirmDeleteId || this.confirmDeleteVersusId) {
        this.closeModal();
        return;
      }
      if (!this.pendingAction) return;
      const action = this.pendingAction;
      this.executeGuardedAction(action);
      this.closeModal();
    });
  }

  private triggerVersusCupHit(cupIndex: number): void {
    const result = this.store.handleVersusCupHit(cupIndex);
    if (result === 'hit' || result === 'miss') {
      this.callbacks.onVersusCupAction?.(result, cupIndex);
    }
  }

  private awardVersusWithFX(player: VersusPlayer): void {
    const targetIdx = this.store.getState().versus.targetCupIndex;
    const ok = this.store.awardVersusPoint(player);
    if (ok && targetIdx !== null) {
      this.callbacks.onVersusPointAwarded?.(player, targetIdx);
    }
  }

  private handleGlobalKeyDown = (e: KeyboardEvent): void => {
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
      return;
    }
    if (!this.modalBackdropEl.classList.contains('hidden')) return;

    const state = this.store.getState();
    if (state.mode === 'versus') {
      const key = e.key.toLowerCase();
      if (key === 'q') {
        e.preventDefault();
        this.awardVersusWithFX(1);
      } else if (key === 'p') {
        e.preventDefault();
        this.awardVersusWithFX(2);
      } else if (e.key === ' ') {
        e.preventDefault();
        const phase = state.versus.phase;
        if (phase === 'idle' || phase === 'roundEnd' || phase === 'matchEnd') {
          this.store.startVersusRound();
        }
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.store.knockNextCup();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.store.restoreLastCup();
    } else if (e.key === ' ') {
      e.preventDefault();
      const status = state.timerStatus;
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
    this.confirmDeleteVersusId = null;
    this.pendingAction = action;

    if (action.type === 'resetEvent') {
      this.modalTitleEl.textContent = '새 행사 초기화';
      this.modalDescEl.textContent =
        '모든 참가자 순위 기록을 삭제하고 행사 제한 시간 잠금을 해제합니다. 계속하시겠습니까?';
      this.modalPrimaryBtn.textContent = '모두 초기화';
      this.modalPrimaryBtn.className =
        'btn-cyber-pink font-kr-display px-4 py-2 rounded-xl text-xs';
      this.modalSecondaryBtn.classList.add('hidden');
    } else if (action.type === 'clearVersusHistory') {
      this.modalTitleEl.textContent = '대전 전적 초기화';
      this.modalDescEl.textContent =
        '저장된 모든 1대1 대전 전적을 삭제합니다. 계속하시겠습니까?';
      this.modalPrimaryBtn.textContent = '전적 삭제';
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
    this.confirmDeleteVersusId = null;
    this.confirmDeleteId = recordId;
    this.modalTitleEl.textContent = '참가자 기록 삭제';
    this.modalDescEl.textContent = `"${rec.name}" (${rec.cupsKnocked}개) 기록을 리더보드에서 삭제하시겠습니까?`;
    this.modalPrimaryBtn.textContent = '삭제';
    this.modalPrimaryBtn.className =
      'btn-cyber-pink font-kr-display px-4 py-2 rounded-xl text-xs';
    this.modalSecondaryBtn.classList.add('hidden');
    this.modalBackdropEl.classList.remove('hidden');
  }

  private openDeleteVersusModal(matchId: string): void {
    const rec = this.store.getState().versus.matchHistory.find((m) => m.id === matchId);
    if (!rec) return;
    this.pendingAction = null;
    this.confirmDeleteId = null;
    this.confirmDeleteVersusId = matchId;
    this.modalTitleEl.textContent = '대전 기록 삭제';
    this.modalDescEl.textContent = `"${rec.p1Name}" (${rec.p1Score}) vs "${rec.p2Name}" (${rec.p2Score}) 전적을 삭제하시겠습니까?`;
    this.modalPrimaryBtn.textContent = '삭제';
    this.modalPrimaryBtn.className =
      'btn-cyber-pink font-kr-display px-4 py-2 rounded-xl text-xs';
    this.modalSecondaryBtn.classList.add('hidden');
    this.modalBackdropEl.classList.remove('hidden');
  }

  private closeModal(): void {
    this.pendingAction = null;
    this.confirmDeleteId = null;
    this.confirmDeleteVersusId = null;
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

    const isVersus = state.mode === 'versus';
    this.modeSoloBtn.setAttribute('aria-selected', String(!isVersus));
    this.modeVersusBtn.setAttribute('aria-selected', String(isVersus));
    this.modeSoloBtn.className = !isVersus
      ? 'h-8 rounded-lg font-kr-display text-xs bg-gradient-to-r from-purple-600 to-blue-500 text-white shadow-[0_0_14px_rgba(139,92,246,0.45)] transition-all cursor-pointer whitespace-nowrap'
      : 'h-8 rounded-lg font-kr-display text-xs text-slate-400 hover:text-slate-200 transition-all cursor-pointer whitespace-nowrap';
    this.modeVersusBtn.className = isVersus
      ? 'h-8 rounded-lg font-kr-display text-xs bg-gradient-to-r from-sky-500 via-purple-500 to-pink-500 text-white shadow-[0_0_14px_rgba(236,72,153,0.45)] transition-all cursor-pointer whitespace-nowrap'
      : 'h-8 rounded-lg font-kr-display text-xs text-slate-400 hover:text-slate-200 transition-all cursor-pointer whitespace-nowrap';

    this.soloRegCardEl.classList.toggle('hidden', isVersus);
    this.soloRingWrapEl.classList.toggle('md:flex', !isVersus);
    this.soloTopSectionEl.classList.toggle('hidden', isVersus);
    this.soloChampionCardEl.classList.toggle('hidden', isVersus);
    this.soloLeaderboardCardEl.classList.toggle('hidden', isVersus);

    this.vsSetupCardEl.classList.toggle('hidden', !isVersus);
    this.vsGuideWrapEl.classList.toggle('md:flex', isVersus);
    this.vsTopSectionEl.classList.toggle('hidden', !isVersus);
    this.vsTopSectionEl.classList.toggle('flex', isVersus);
    this.vsSummaryCardEl.classList.toggle('hidden', !isVersus);
    this.vsHistoryCardEl.classList.toggle('hidden', !isVersus);

    this.resetEventBtn.textContent = isVersus ? '대전 전적 초기화' : '새 행사 초기화';
    this.stageNoticeEl.textContent = isVersus
      ? '황금빛 목표 컵을 먼저 정확히 맞춘 선수에게 득점 버튼을 누르거나 3D 컵을 클릭하세요.'
      : `실제 컵은 자동 감지되지 않으며 운영자 입력과 3D 컵(${TOTAL_CUPS}개)이 동기화됩니다.`;

    if (isVersus) {
      this.finishedBannerEl.classList.add('hidden');
      this.renderVersus(state);
      return;
    }

    this.vsOverlayBannerEl.classList.add('hidden');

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

  private renderVersus(state: ArenaState): void {
    const v = state.versus;
    const p1Label = v.p1Name.trim() || 'PLAYER 1';
    const p2Label = v.p2Name.trim() || 'PLAYER 2';

    if (this.vsP1Input.value !== v.p1Name) {
      this.vsP1Input.value = v.p1Name;
    }
    if (this.vsP2Input.value !== v.p2Name) {
      this.vsP2Input.value = v.p2Name;
    }

    const canChangeTarget = v.phase !== 'active' && v.phase !== 'awaitingWinner';
    this.vsTargetGroupEl.querySelectorAll<HTMLButtonElement>('[data-vs-target]').forEach((btn) => {
      const score = Number(btn.dataset.vsTarget);
      const active = score === v.targetScore;
      btn.disabled = !canChangeTarget;
      btn.className = active
        ? 'h-7 px-2 rounded-md border border-amber-300/70 bg-amber-500/20 text-amber-200 font-mono-tabular text-[11px] font-bold transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed'
        : 'h-7 px-2 rounded-md border border-purple-500/25 bg-[#070919] text-slate-400 hover:border-purple-400/60 hover:text-slate-200 font-mono-tabular text-[11px] font-semibold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';
    });

    this.vsP1NameLabelEl.textContent = p1Label;
    this.vsP2NameLabelEl.textContent = p2Label;
    this.vsP1ScoreEl.textContent = String(v.p1Score);
    this.vsP2ScoreEl.textContent = String(v.p2Score);

    const canAward = v.phase === 'active' || v.phase === 'awaitingWinner';
    this.vsP1AwardBtn.disabled = !canAward;
    this.vsP2AwardBtn.disabled = !canAward;
    this.vsRerollBtn.disabled = !canAward;

    if (v.phase === 'idle') {
      this.vsRoundLabelEl.textContent = `READY · ${v.targetScore}점 선취`;
      this.vsTargetNumberEl.textContent = '--';
      this.vsTargetLocEl.textContent = '대기 중';
      this.vsStopwatchEl.textContent = '0.00s';
      this.vsPrimaryBtn.textContent = '라운드 시작';
      this.vsPrimaryBtn.disabled = false;
      this.vsPrimaryBtn.className =
        'btn-cyber-primary font-kr-display flex-1 h-7 px-2 rounded-lg text-xs whitespace-nowrap cursor-pointer';
    } else if (v.phase === 'active') {
      this.vsRoundLabelEl.textContent = `ROUND ${v.roundNumber}`;
      this.vsTargetNumberEl.textContent =
        v.targetCupIndex !== null ? `#${v.targetCupIndex + 1}` : '--';
      this.vsTargetLocEl.textContent =
        v.targetCupIndex !== null ? getCupShelfLocation(v.targetCupIndex) : '--';
      this.vsStopwatchEl.textContent = `${formatReactionSeconds(v.elapsedMs)}s`;
      this.vsPrimaryBtn.textContent = '진행 중';
      this.vsPrimaryBtn.disabled = true;
      this.vsPrimaryBtn.className =
        'font-kr-display flex-1 h-7 px-2 rounded-lg bg-slate-800/80 border border-slate-700 text-slate-500 text-xs cursor-not-allowed whitespace-nowrap';
    } else if (v.phase === 'awaitingWinner') {
      this.vsRoundLabelEl.textContent = `ROUND ${v.roundNumber} · 명중!`;
      this.vsTargetNumberEl.textContent =
        v.targetCupIndex !== null ? `#${v.targetCupIndex + 1}` : '--';
      this.vsTargetLocEl.textContent = '승자 선택';
      this.vsStopwatchEl.textContent = `${formatReactionSeconds(v.elapsedMs)}s`;
      this.vsPrimaryBtn.textContent = '판정 대기';
      this.vsPrimaryBtn.disabled = true;
      this.vsPrimaryBtn.className =
        'font-kr-display flex-1 h-7 px-2 rounded-lg bg-amber-950/60 border border-amber-400/50 text-amber-200 text-xs cursor-not-allowed whitespace-nowrap';
    } else if (v.phase === 'roundEnd') {
      this.vsRoundLabelEl.textContent = `ROUND ${v.roundNumber} 종료`;
      this.vsTargetNumberEl.textContent =
        v.targetCupIndex !== null ? `#${v.targetCupIndex + 1}` : '--';
      this.vsTargetLocEl.textContent =
        v.lastRoundResult?.winner === 1 ? 'P1 득점' : 'P2 득점';
      this.vsStopwatchEl.textContent = `${formatReactionSeconds(v.elapsedMs)}s`;
      this.vsPrimaryBtn.textContent = '다음 라운드';
      this.vsPrimaryBtn.disabled = false;
      this.vsPrimaryBtn.className =
        'btn-cyber-pink font-kr-display flex-1 h-7 px-2 rounded-lg text-xs whitespace-nowrap cursor-pointer';
    } else {
      this.vsRoundLabelEl.textContent = 'MATCH OVER';
      this.vsTargetNumberEl.textContent = v.matchWinner === 1 ? 'P1 WIN' : 'P2 WIN';
      this.vsTargetLocEl.textContent = `${v.p1Score}:${v.p2Score}`;
      this.vsStopwatchEl.textContent = `${formatReactionSeconds(v.elapsedMs)}s`;
      this.vsPrimaryBtn.textContent = '재대결';
      this.vsPrimaryBtn.disabled = false;
      this.vsPrimaryBtn.className =
        'btn-cyber-pink font-kr-display flex-1 h-7 px-2 rounded-lg text-xs whitespace-nowrap cursor-pointer';
    }

    const matrixSig = `${v.phase}|${v.targetCupIndex}|${v.lastRoundResult?.winner ?? 0}|${v.roundMisses.join(',')}`;
    if (matrixSig !== this.prevVsMatrixSig) {
      this.prevVsMatrixSig = matrixSig;
      this.renderVersusMatrix(state);
    }

    const overlaySig = `${v.phase}|${p1Label}|${p2Label}|${v.p1Score}|${v.p2Score}|${Math.round(v.elapsedMs / 10)}|${v.lastRoundResult?.winner ?? 0}|${v.matchWinner ?? 0}`;
    if (overlaySig !== this.prevVsOverlaySig) {
      this.prevVsOverlaySig = overlaySig;
      this.renderVersusOverlay(state, p1Label, p2Label);
    }

    const summarySig = `${v.p1Score}|${v.p2Score}|${v.targetScore}|${p1Label}|${p2Label}|${v.roundLogs.length}`;
    if (summarySig !== this.prevVsSummarySig) {
      this.prevVsSummarySig = summarySig;
      this.renderVersusSummary(state, p1Label, p2Label);
    }

    const historySig = JSON.stringify(v.matchHistory.map((m) => [m.id, m.p1Score, m.p2Score, m.createdAt]));
    if (historySig !== this.prevVsHistorySig) {
      this.prevVsHistorySig = historySig;
      this.renderVersusHistory(v.matchHistory);
    }
  }

  private renderVersusMatrix(state: ArenaState): void {
    const v = state.versus;
    const missSet = new Set(v.roundMisses);
    const disabled = v.phase !== 'active';

    this.vsMatrixEl.innerHTML = Array.from({ length: TOTAL_CUPS }, (_, idx) => {
      const num = idx + 1;
      const isTarget = v.targetCupIndex === idx;
      const isMiss = missSet.has(idx);
      let cls =
        'bg-[#080a1c] border-indigo-500/25 text-slate-400 hover:border-sky-400/70 hover:text-sky-200';
      if (isTarget) {
        if (v.phase === 'roundEnd' || v.phase === 'matchEnd') {
          cls =
            v.lastRoundResult?.winner === 1
              ? 'bg-sky-500 border-sky-200 text-white shadow-[0_0_10px_rgba(56,189,248,0.6)]'
              : 'bg-pink-500 border-pink-200 text-white shadow-[0_0_10px_rgba(244,114,182,0.6)]';
        } else {
          cls =
            'bg-amber-400 border-amber-100 text-[#090b1d] font-bold shadow-[0_0_12px_rgba(251,191,36,0.75)]';
        }
      } else if (isMiss) {
        cls = 'bg-rose-950/90 border-rose-500/70 text-rose-300';
      }

      return `
        <button
          type="button"
          data-vs-cup-idx="${idx}"
          ${disabled ? 'disabled' : ''}
          title="컵 #${num} (${getCupShelfLocation(idx)})"
          class="h-[18px] rounded text-[10px] leading-none font-mono-tabular font-semibold border transition-all flex items-center justify-center ${cls} disabled:opacity-75 disabled:cursor-default cursor-pointer"
        >
          ${num}
        </button>
      `;
    }).join('');
  }

  private renderVersusOverlay(state: ArenaState, p1Label: string, p2Label: string): void {
    const v = state.versus;
    if (v.phase === 'awaitingWinner') {
      this.vsOverlayBannerEl.className =
        'absolute bottom-2.5 left-1/2 -translate-x-1/2 z-10 cyber-card-featured rounded-xl px-3 py-2 flex items-center gap-2 border border-amber-400/75 shadow-[0_0_24px_rgba(251,191,36,0.35)] whitespace-nowrap';
      this.vsOverlayBannerEl.innerHTML = `
        <span class="font-kr-display text-xs text-amber-200">목표 명중! ${formatReactionSeconds(v.elapsedMs)}s</span>
        <button type="button" data-vs-ov-p1 class="h-7 px-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-kr-display text-xs cursor-pointer">${escapeHtml(p1Label)} +1</button>
        <button type="button" data-vs-ov-p2 class="h-7 px-2.5 rounded-lg bg-pink-500 hover:bg-pink-400 text-white font-kr-display text-xs cursor-pointer">${escapeHtml(p2Label)} +1</button>
      `;
      return;
    }

    if (v.phase === 'roundEnd' && v.lastRoundResult) {
      const winnerName = v.lastRoundResult.winner === 1 ? p1Label : p2Label;
      const winColor = v.lastRoundResult.winner === 1 ? 'text-sky-300 border-sky-400/60' : 'text-pink-300 border-pink-400/60';
      this.vsOverlayBannerEl.className =
        `absolute bottom-2.5 left-1/2 -translate-x-1/2 z-10 cyber-card rounded-xl px-3 py-2 flex items-center gap-2.5 border ${winColor} shadow-xl whitespace-nowrap`;
      this.vsOverlayBannerEl.innerHTML = `
        <span class="font-kr-display text-xs ${v.lastRoundResult.winner === 1 ? 'text-sky-300' : 'text-pink-300'}">${escapeHtml(winnerName)} +1점</span>
        <span class="font-mono-tabular text-[11px] text-slate-300">${formatReactionSeconds(v.lastRoundResult.reactionMs)}s</span>
        <button type="button" data-vs-ov-next class="btn-cyber-primary h-7 px-3 rounded-lg font-kr-display text-xs cursor-pointer">다음 라운드</button>
      `;
      return;
    }

    if (v.phase === 'matchEnd' && v.matchWinner) {
      const winnerName = v.matchWinner === 1 ? p1Label : p2Label;
      const borderCol = v.matchWinner === 1 ? 'border-sky-300/80' : 'border-pink-300/80';
      const textCol = v.matchWinner === 1 ? 'text-sky-300' : 'text-pink-300';
      this.vsOverlayBannerEl.className =
        `absolute bottom-2.5 left-1/2 -translate-x-1/2 z-10 cyber-card-featured rounded-xl px-4 py-2.5 flex items-center gap-3 border ${borderCol} shadow-[0_0_28px_rgba(236,72,153,0.45)] whitespace-nowrap`;
      this.vsOverlayBannerEl.innerHTML = `
        <span class="font-kr-display text-sm ${textCol}">${escapeHtml(winnerName)} 최종 승리! (${v.p1Score} : ${v.p2Score})</span>
        <button type="button" data-vs-ov-next class="btn-cyber-pink h-7 px-3 rounded-lg font-kr-display text-xs cursor-pointer">재대결</button>
      `;
      return;
    }

    this.vsOverlayBannerEl.className = 'hidden';
    this.vsOverlayBannerEl.innerHTML = '';
  }

  private renderVersusSummary(state: ArenaState, p1Label: string, p2Label: string): void {
    const v = state.versus;
    const p1Pct = Math.min(100, Math.round((v.p1Score / Math.max(1, v.targetScore)) * 100));
    const p2Pct = Math.min(100, Math.round((v.p2Score / Math.max(1, v.targetScore)) * 100));
    const p1Wins = v.roundLogs.filter((l) => l.winner === 1);
    const p2Wins = v.roundLogs.filter((l) => l.winner === 2);
    const p1Avg =
      p1Wins.length > 0
        ? `${formatReactionSeconds(p1Wins.reduce((s, r) => s + r.reactionMs, 0) / p1Wins.length)}s`
        : '--';
    const p2Avg =
      p2Wins.length > 0
        ? `${formatReactionSeconds(p2Wins.reduce((s, r) => s + r.reactionMs, 0) / p2Wins.length)}s`
        : '--';

    this.vsSummaryCardEl.innerHTML = `
      <div class="flex items-center justify-between gap-2 mb-2">
        <span class="font-kr-display text-xs text-purple-200">실시간 매치 현황</span>
        <span class="font-mono-tabular text-[11px] text-amber-300">${v.targetScore}점 선취</span>
      </div>
      <div class="space-y-2">
        <div>
          <div class="flex items-center justify-between text-[11px] mb-1">
            <span class="font-kr-ui font-semibold text-sky-300 truncate">${escapeHtml(p1Label)}</span>
            <span class="font-mono-tabular text-slate-300">${v.p1Score}점 · 평균 ${p1Avg}</span>
          </div>
          <div class="h-1.5 rounded-full bg-[#070919] overflow-hidden border border-sky-500/25">
            <div class="h-full bg-gradient-to-r from-blue-600 to-sky-400 transition-all duration-300" style="width:${p1Pct}%"></div>
          </div>
        </div>
        <div>
          <div class="flex items-center justify-between text-[11px] mb-1">
            <span class="font-kr-ui font-semibold text-pink-300 truncate">${escapeHtml(p2Label)}</span>
            <span class="font-mono-tabular text-slate-300">${v.p2Score}점 · 평균 ${p2Avg}</span>
          </div>
          <div class="h-1.5 rounded-full bg-[#070919] overflow-hidden border border-pink-500/25">
            <div class="h-full bg-gradient-to-r from-purple-500 to-pink-400 transition-all duration-300" style="width:${p2Pct}%"></div>
          </div>
        </div>
      </div>
    `;
  }

  private renderVersusHistory(history: VersusMatchRecord[]): void {
    this.vsHistoryCountEl.textContent = `${history.length}경기`;
    if (history.length === 0) {
      this.vsHistoryListEl.innerHTML = `
        <div class="rounded-xl border border-dashed border-purple-500/30 bg-[#080a1c]/70 p-4 text-center">
          <p class="font-kr-display text-sm text-slate-200">완료된 대전 기록이 없습니다</p>
          <p class="mt-1 font-kr-ui text-xs text-slate-400 leading-relaxed">
            목표 점수를 먼저 달성하면 승패와 평균 반응속도가 자동 저장됩니다.
          </p>
        </div>
      `;
      return;
    }

    this.vsHistoryListEl.innerHTML = history
      .map((m) => {
        const p1Win = m.winner === 1;
        const winnerName = p1Win ? m.p1Name : m.p2Name;
        const avgMs = p1Win ? m.p1AvgMs : m.p2AvgMs;
        const avgLabel = avgMs !== null ? `${formatReactionSeconds(avgMs)}s` : '--';
        return `
          <div class="group rounded-xl border ${p1Win ? 'border-sky-500/35' : 'border-pink-500/35'} bg-[#0b0e24] px-3 py-2">
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 text-xs font-kr-ui font-semibold truncate">
                  <span class="${p1Win ? 'text-sky-300' : 'text-slate-400'} truncate">${escapeHtml(m.p1Name)}</span>
                  <span class="text-slate-500 font-display text-[10px]">VS</span>
                  <span class="${!p1Win ? 'text-pink-300' : 'text-slate-400'} truncate">${escapeHtml(m.p2Name)}</span>
                </div>
                <div class="mt-0.5 font-kr-ui text-[10px] text-slate-400">
                  승자 <span class="${p1Win ? 'text-sky-300' : 'text-pink-300'} font-semibold">${escapeHtml(winnerName)}</span> · 평균 ${avgLabel}
                </div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <span class="font-display text-base font-bold text-white">${m.p1Score}:${m.p2Score}</span>
                <button
                  type="button"
                  data-vs-del-id="${escapeHtml(m.id)}"
                  aria-label="대전 기록 삭제"
                  class="w-6 h-6 rounded-md text-slate-500 hover:text-rose-300 hover:bg-rose-950/50 flex items-center justify-center transition-colors opacity-70 group-hover:opacity-100 cursor-pointer"
                >
                  ×
                </button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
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

  private updateBgmVideoVisibility(): void {
    this.bgmVideoToggleBtn.textContent = this.bgmShowVideo ? '영상 숨김' : '영상 보기';
    this.bgmMountWrapEl.className = this.bgmShowVideo
      ? 'fixed bottom-3 right-3 w-[240px] h-[135px] z-40 rounded-xl overflow-hidden border border-purple-400/70 bg-[#070919] shadow-[0_12px_36px_rgba(0,0,0,0.75)]'
      : 'fixed bottom-1 right-1 w-[200px] h-[112px] opacity-[0.002] pointer-events-none z-0 overflow-hidden';
  }

  private renderBgm(bgmState: BgmState): void {
    if (document.activeElement !== this.bgmUrlInput && this.bgmUrlInput.value !== bgmState.url) {
      this.bgmUrlInput.value = bgmState.url;
    }

    this.bgmVolumeInput.value = String(bgmState.volume);
    this.bgmVolumeLabelEl.textContent = `${bgmState.volume}%`;

    const hasTrack = Boolean(bgmState.videoId);
    this.bgmPlayBtn.disabled = !hasTrack && !bgmState.url.trim();
    this.bgmPlayBtn.textContent = bgmState.status === 'playing' ? '일시정지' : '재생';

    this.bgmLoopBtn.className = bgmState.loop
      ? 'h-6 px-2 rounded border border-pink-400/70 bg-pink-500/20 text-pink-200 text-[10px] font-kr-ui font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors'
      : 'h-6 px-2 rounded border border-purple-500/25 bg-[#070919] text-slate-400 text-[10px] font-kr-ui font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors';

    this.bgmLoadBtn.textContent = bgmState.status === 'loading' ? '로딩...' : '불러오기';

    if (bgmState.status === 'error' && bgmState.errorMessage) {
      this.bgmStatusEl.textContent = bgmState.errorMessage;
      this.bgmStatusEl.className = 'font-kr-ui text-[10px] text-rose-400 leading-tight';
    } else if (bgmState.status === 'loading') {
      this.bgmStatusEl.textContent = '유튜브 음원 불러오는 중...';
      this.bgmStatusEl.className = 'font-kr-ui text-[10px] text-sky-300 truncate leading-tight';
    } else if (bgmState.status === 'playing') {
      this.bgmStatusEl.textContent = `재생 중 · ${bgmState.title || 'YouTube 오디오'}`;
      this.bgmStatusEl.className = 'font-kr-ui text-[10px] text-sky-300 truncate leading-tight';
    } else if (bgmState.status === 'paused' && hasTrack) {
      this.bgmStatusEl.textContent = `일시정지 · ${bgmState.title || 'YouTube 오디오'}`;
      this.bgmStatusEl.className = 'font-kr-ui text-[10px] text-purple-200 truncate leading-tight';
    } else if (bgmState.status === 'ready' && hasTrack) {
      this.bgmStatusEl.textContent = `준비됨 · ${bgmState.title || '재생 버튼을 누르세요'}`;
      this.bgmStatusEl.className = 'font-kr-ui text-[10px] text-purple-200 truncate leading-tight';
    } else {
      this.bgmStatusEl.textContent = '링크를 넣고 재생하면 오디오만 흘러나옵니다.';
      this.bgmStatusEl.className = 'font-kr-ui text-[10px] text-slate-400 truncate leading-tight';
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleGlobalKeyDown);
    this.bgmUnsub?.();
    this.bgm.dispose();
  }
}
