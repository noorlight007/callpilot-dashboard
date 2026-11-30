/** Owns every Sales music player, including interrupted crossfades and stings. */
export interface SalesAudioPlayer {
  play(): Promise<void>;
  pause(): void;
  volume: number;
  currentTime: number;
  loop: boolean;
  preload: string;
  onended: ((event: Event) => void) | null;
}
interface AudioTimers {
  every(callback: () => void, delay: number): ReturnType<typeof setInterval>;
  clear(timer: ReturnType<typeof setInterval>): void;
}
export class SalesAudioController {
  private allowed = false;
  private revision = 0;
  private players: SalesAudioPlayer[] = [];
  private current: SalesAudioPlayer | null = null;
  private currentName = '';
  private fade: ReturnType<typeof setInterval> | null = null;
  constructor(
    private readonly createPlayer: (url: string) => SalesAudioPlayer = url => new Audio(url),
    private readonly timers: AudioTimers = { every: (callback, delay) => setInterval(callback, delay), clear: timer => clearInterval(timer) },
  ) {}
  setAllowed(value: boolean) {
    this.allowed = value;
    if (!value) this.stop();
  }
  private retain(keep: SalesAudioPlayer | null) {
    for (const player of this.players) {
      if (player !== keep) { player.onended = null; player.pause(); player.currentTime = 0; }
    }
    this.players = keep ? this.players.filter(player => player === keep) : [];
  }
  private clearFade() {
    if (this.fade !== null) this.timers.clear(this.fade);
    this.fade = null;
  }
  async playTrack(name: string): Promise<'playing' | 'superseded' | 'blocked'> {
    if (!this.allowed) return 'superseded';
    if (this.currentName === name) return 'playing';
    const revision = ++this.revision;
    this.clearFade();
    const previous = this.current, previousVolume = previous?.volume || 0;
    // A third navigation must not strand the first crossfade's older player.
    this.retain(previous);
    const next = this.createPlayer(`/ai-sales/audio/${name}.mp3`);
    next.loop = true; next.preload = 'none'; next.volume = 0;
    this.players.push(next); this.current = next; this.currentName = name;
    try { await next.play(); }
    catch {
      next.pause();
      if (revision !== this.revision) return 'superseded';
      this.stop();
      return 'blocked';
    }
    if (!this.allowed || revision !== this.revision || this.current !== next) {
      next.pause();
      return 'superseded';
    }
    let progress = 0;
    const timer = this.timers.every(() => {
      if (!this.allowed || revision !== this.revision || this.current !== next) {
        this.timers.clear(timer);
        return;
      }
      progress = Math.min(1, progress + .1);
      next.volume = .12 * progress;
      if (previous) previous.volume = previousVolume * (1 - progress);
      if (progress >= 1) {
        this.timers.clear(timer);
        if (this.fade === timer) this.fade = null;
        this.retain(next);
      }
    }, 40);
    this.fade = timer;
    return 'playing';
  }
  sting() {
    if (!this.allowed) return;
    const player = this.createPlayer('/ai-sales/audio/diesirae.mp3');
    player.volume = .2; player.loop = false; player.preload = 'none'; this.players.push(player);
    if (this.current) this.current.volume = .025;
    const ended = () => {
      player.pause(); this.players = this.players.filter(item => item !== player);
      if (this.current && this.allowed) this.current.volume = .12;
    };
    player.onended = ended;
    const revision = this.revision;
    void player.play().then(() => {
      if (!this.allowed || revision !== this.revision || !this.players.includes(player)) player.pause();
    }).catch(ended);
  }
  stop() {
    ++this.revision; this.clearFade(); this.retain(null); this.current = null; this.currentName = '';
  }
}
