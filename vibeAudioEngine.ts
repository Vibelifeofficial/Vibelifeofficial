import type { VibeSoundTrack } from '../types/vibe';

class VibeAudioEngine {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private step = 0;
  private muted = false;
  private currentTrackId: string | null = null;
  private visibilityAttached = false;
  private hiddenPaused = false;

  private readonly handleVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      if (this.ctx && this.ctx.state === 'running') {
        this.hiddenPaused = true;
        void this.ctx.suspend().catch(() => {});
      }
    } else if (document.visibilityState === 'visible' && this.hiddenPaused) {
      this.hiddenPaused = false;
      if (!this.muted && this.timer !== null && this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    }
  };

  private ensureVisibilityListener(): void {
    if (this.visibilityAttached || typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityAttached = true;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx && this.ctx.state === 'closed') {
      this.ctx = null;
    }
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended' && !this.hiddenPaused) {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playNote(freq: number, durationSec: number, type: OscillatorType, gainVal: number) {
    if (this.muted || this.hiddenPaused) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state === 'closed') return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.002, gainVal), now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch {
      // Ignore Web Audio scheduling errors when context closes mid-tick
    }
  }

  private playKick(gainVal = 0.2) {
    if (this.muted || this.hiddenPaused) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state === 'closed') return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(130, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);

      gain.gain.setValueAtTime(gainVal, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.18);
    } catch {
      // Ignore Web Audio scheduling errors when context closes mid-tick
    }
  }

  startTrack(track: VibeSoundTrack): void {
    if (this.currentTrackId === track.id && this.timer !== null) {
      return;
    }
    this.stop();
    this.ensureVisibilityListener();
    this.currentTrackId = track.id;
    this.step = 0;

    if (this.muted) return;

    const stepMs = Math.max(115, Math.round((60 / track.bpm / 2) * 1000));
    const patterns: Record<VibeSoundTrack['synthPreset'], number[]> = {
      amapiano: [220, 0, 261.63, 293.66, 0, 329.63, 261.63, 196],
      afropop: [261.63, 329.63, 392, 0, 440, 392, 329.63, 293.66],
      lofi: [196, 246.94, 293.66, 0, 220, 261.63, 293.66, 0],
      acoustic: [293.66, 369.99, 440, 293.66, 329.63, 392, 440, 0],
      trap: [146.83, 146.83, 0, 174.61, 146.83, 220, 0, 196],
    };
    const notes = patterns[track.synthPreset] || patterns.amapiano;

    this.timer = window.setInterval(() => {
      if (this.muted || this.hiddenPaused) return;
      const idx = this.step % 8;
      if (idx % 2 === 0) {
        this.playKick(track.synthPreset === 'lofi' ? 0.11 : 0.16);
      }
      const freq = notes[idx];
      if (freq > 0) {
        const oscType: OscillatorType =
          track.synthPreset === 'amapiano'
            ? 'triangle'
            : track.synthPreset === 'trap'
              ? 'sawtooth'
              : 'sine';
        this.playNote(freq, 0.22, oscType, track.synthPreset === 'trap' ? 0.05 : 0.08);
      }
      this.step += 1;
    }, stepMs);
  }

  setMuted(muted: boolean, activeTrack?: VibeSoundTrack): void {
    this.muted = muted;
    if (muted) {
      if (this.timer !== null) {
        window.clearInterval(this.timer);
        this.timer = null;
      }
      if (this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    } else if (activeTrack) {
      this.currentTrackId = null;
      this.startTrack(activeTrack);
    }
  }

  stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    this.currentTrackId = null;
    this.hiddenPaused = false;
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  dispose(): void {
    this.stop();
    if (this.visibilityAttached && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      this.visibilityAttached = false;
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }
}

export const vibeAudioEngine = new VibeAudioEngine();
