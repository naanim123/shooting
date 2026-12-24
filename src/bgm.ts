const BGM_STORAGE_KEY = 'reaction_arena_bgm_v1';

export type BgmStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'error';

export interface BgmState {
  status: BgmStatus;
  url: string;
  videoId: string | null;
  title: string;
  volume: number;
  loop: boolean;
  errorMessage: string | null;
}

interface PersistedBgm {
  url: string;
  volume: number;
  loop: boolean;
}

interface YTPlayerInstance {
  loadVideoById(videoId: string): void;
  cueVideoById(videoId: string): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  setVolume(volume: number): void;
  getVideoData?(): { title?: string; video_id?: string };
  destroy(): void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    config: {
      width?: string | number;
      height?: string | number;
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: (event: { data: number }) => void;
      };
    },
  ) => YTPlayerInstance;
  PlayerState: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export function extractYouTubeVideoId(rawInput: string): string | null {
  const input = rawInput.trim();
  if (!input) return null;

  // Allow raw 11-character video ID directly
  if (/^[a-zA-Z0-9_-]{11}$/.test(input)) {
    return input;
  }

  let parsed: URL;
  try {
    const withProtocol = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    parsed = new URL(withProtocol);
  } catch {
    return null;
  }

  const host = parsed.hostname.replace(/^(www|m)\./i, '').toLowerCase();

  if (host === 'youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0];
    return seg && /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
  }

  if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    const vParam = parsed.searchParams.get('v');
    if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
      return vParam;
    }

    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live')) {
      const candidate = parts[1];
      return /^[a-zA-Z0-9_-]{11}$/.test(candidate) ? candidate : null;
    }
  }

  return null;
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('No window'));
  }
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existingPrev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof existingPrev === 'function') {
        try {
          existingPrev();
        } catch {
          // Ignore previous handler errors
        }
      }
      if (window.YT && typeof window.YT.Player === 'function') {
        resolve(window.YT);
      } else {
        ytApiPromise = null;
        reject(new Error('YouTube API unavailable'));
      }
    };

    const existingScript = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]',
    );
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error('Failed to load YouTube API'));
      };
      document.head.appendChild(script);
    }

    window.setTimeout(() => {
      if (!(window.YT && typeof window.YT.Player === 'function')) {
        ytApiPromise = null;
        reject(new Error('YouTube API load timeout'));
      }
    }, 12000);
  });

  return ytApiPromise;
}

type BgmListener = (state: BgmState) => void;

export class YouTubeBgmPlayer {
  private mountEl: HTMLElement;
  private state: BgmState;
  private player: YTPlayerInstance | null = null;
  private listeners = new Set<BgmListener>();
  private disposed = false;
  private loadRequestId = 0;

  constructor(mountEl: HTMLElement) {
    this.mountEl = mountEl;
    const saved = this.loadPersisted();
    this.state = {
      status: 'idle',
      url: saved.url,
      videoId: extractYouTubeVideoId(saved.url),
      title: '',
      volume: saved.volume,
      loop: saved.loop,
      errorMessage: null,
    };
  }

  getState(): BgmState {
    return this.state;
  }

  subscribe(listener: BgmListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private loadPersisted(): PersistedBgm {
    try {
      const raw = localStorage.getItem(BGM_STORAGE_KEY);
      if (!raw) {
        return { url: '', volume: 65, loop: true };
      }
      const parsed = JSON.parse(raw) as Partial<PersistedBgm>;
      const vol =
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(100, Math.round(parsed.volume)))
          : 65;
      return {
        url: typeof parsed.url === 'string' ? parsed.url : '',
        volume: vol,
        loop: parsed.loop !== false,
      };
    } catch {
      return { url: '', volume: 65, loop: true };
    }
  }

  private persist(): void {
    try {
      const payload: PersistedBgm = {
        url: this.state.url,
        volume: this.state.volume,
        loop: this.state.loop,
      };
      localStorage.setItem(BGM_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }

  async load(rawUrl: string, autoplay = true): Promise<void> {
    const trimmed = rawUrl.trim();
    const videoId = extractYouTubeVideoId(trimmed);

    if (!videoId) {
      this.state = {
        ...this.state,
        url: trimmed,
        videoId: null,
        status: 'error',
        errorMessage: '올바른 유튜브 영상 링크를 입력해 주세요.',
      };
      this.emit();
      return;
    }

    const reqId = ++this.loadRequestId;
    this.state = {
      ...this.state,
      url: trimmed,
      videoId,
      title: '',
      status: 'loading',
      errorMessage: null,
    };
    this.persist();
    this.emit();

    let YT: YTNamespace;
    try {
      YT = await loadYouTubeIframeApi();
    } catch {
      if (this.disposed || reqId !== this.loadRequestId) return;
      this.state = {
        ...this.state,
        status: 'error',
        errorMessage: '유튜브 플레이어를 불러오지 못했습니다. 네트워크를 확인해 주세요.',
      };
      this.emit();
      return;
    }

    if (this.disposed || reqId !== this.loadRequestId) return;

    if (this.player) {
      try {
        this.player.setVolume(this.state.volume);
        if (autoplay) {
          this.player.loadVideoById(videoId);
        } else {
          this.player.cueVideoById(videoId);
        }
        return;
      } catch {
        this.destroyPlayer();
      }
    }

    this.mountEl.innerHTML = '';
    const inner = document.createElement('div');
    this.mountEl.appendChild(inner);

    this.player = new YT.Player(inner, {
      width: '200',
      height: '112',
      videoId,
      playerVars: {
        autoplay: autoplay ? 1 : 0,
        controls: 1,
        rel: 0,
        playsinline: 1,
        modestbranding: 1,
        origin: window.location.origin,
      },
      events: {
        onReady: (evt) => {
          if (this.disposed || reqId !== this.loadRequestId) return;
          evt.target.setVolume(this.state.volume);
          const fetchedTitle = evt.target.getVideoData?.()?.title ?? '';
          this.state = {
            ...this.state,
            status: autoplay ? 'playing' : 'ready',
            title: fetchedTitle || `YouTube (${videoId})`,
            errorMessage: null,
          };
          if (autoplay) {
            try {
              evt.target.playVideo();
            } catch {
              // Browser autoplay policy may require another user gesture
            }
          }
          this.emit();
        },
        onStateChange: (evt) => {
          if (this.disposed) return;
          const fetchedTitle = evt.target.getVideoData?.()?.title ?? '';
          const nextTitle = fetchedTitle || this.state.title;

          if (evt.data === YT.PlayerState.PLAYING) {
            this.state = {
              ...this.state,
              status: 'playing',
              title: nextTitle,
              errorMessage: null,
            };
            this.emit();
          } else if (evt.data === YT.PlayerState.PAUSED) {
            this.state = {
              ...this.state,
              status: 'paused',
              title: nextTitle,
            };
            this.emit();
          } else if (evt.data === YT.PlayerState.ENDED) {
            if (this.state.loop && this.player) {
              this.player.playVideo();
            } else {
              this.state = {
                ...this.state,
                status: 'paused',
                title: nextTitle,
              };
              this.emit();
            }
          } else if (evt.data === YT.PlayerState.CUED) {
            this.state = {
              ...this.state,
              status: 'ready',
              title: nextTitle,
            };
            this.emit();
          }
        },
        onError: (evt) => {
          if (this.disposed) return;
          let msg = '영상을 재생할 수 없습니다.';
          if (evt.data === 2) {
            msg = '유효하지 않은 유튜브 영상 ID입니다.';
          } else if (evt.data === 100) {
            msg = '삭제되었거나 비공개 영상입니다.';
          } else if (evt.data === 101 || evt.data === 150) {
            msg = '저작권 설정으로 외부 재생이 차단된 영상입니다. 다른 가사/음원 링크를 시도해 주세요.';
          }
          this.state = {
            ...this.state,
            status: 'error',
            errorMessage: msg,
          };
          this.emit();
        },
      },
    });
  }

  togglePlay(): void {
    if (!this.player) {
      if (this.state.url.trim()) {
        void this.load(this.state.url, true);
      }
      return;
    }

    if (this.state.status === 'playing') {
      this.player.pauseVideo();
    } else {
      this.player.playVideo();
    }
  }

  setVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(volume)));
    this.state = { ...this.state, volume: clamped };
    this.persist();
    if (this.player) {
      try {
        this.player.setVolume(clamped);
      } catch {
        // Ignore if player not ready
      }
    }
    this.emit();
  }

  setLoop(loop: boolean): void {
    this.state = { ...this.state, loop };
    this.persist();
    this.emit();
  }

  clear(): void {
    this.loadRequestId++;
    this.destroyPlayer();
    this.state = {
      ...this.state,
      status: 'idle',
      url: '',
      videoId: null,
      title: '',
      errorMessage: null,
    };
    this.persist();
    this.emit();
  }

  private destroyPlayer(): void {
    if (this.player) {
      try {
        this.player.destroy();
      } catch {
        // Ignore destroy errors
      }
      this.player = null;
    }
    this.mountEl.innerHTML = '';
  }

  dispose(): void {
    this.disposed = true;
    this.destroyPlayer();
    this.listeners.clear();
  }
}
