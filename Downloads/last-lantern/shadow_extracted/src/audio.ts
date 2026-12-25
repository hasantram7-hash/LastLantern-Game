import { createAudio, type AudioManager } from '@pillowfort/web-kit/audio';
import type { WorldBiome } from './types';

export type SfxKey =
  | 'jump'
  | 'double_jump'
  | 'slide'
  | 'lane'
  | 'slash'
  | 'shatter'
  | 'coin'
  | 'stumble'
  | 'gameover'
  | 'ui_click';

const AUDIO_TRACKS: Record<string, string> = {
  bgm_bamboo: 'assets/audio/bgm_bamboo.mp3',
  bgm_frozen: 'assets/audio/bgm_frozen.mp3',
  bgm_lava: 'assets/audio/bgm_lava.mp3',
  bgm_moonlit: 'assets/audio/bgm_moonlit.mp3',
  jump: 'assets/audio/jump.wav',
  double_jump: 'assets/audio/double_jump.wav',
  slide: 'assets/audio/slide.wav',
  lane: 'assets/audio/lane.wav',
  slash: 'assets/audio/slash.wav',
  shatter: 'assets/audio/shatter.wav',
  coin: 'assets/audio/coin.wav',
  stumble: 'assets/audio/stumble.wav',
  gameover: 'assets/audio/gameover.wav',
  ui_click: 'assets/audio/ui_click.wav',
};

const BIOME_BGM_MAP: Record<WorldBiome, string> = {
  bamboo: 'bgm_bamboo',
  frozen: 'bgm_frozen',
  lava: 'bgm_lava',
  moonlit: 'bgm_moonlit',
};

export class GameAudio {
  private mgr: AudioManager;
  private loaded = false;
  private bgmStarted = false;
  private currentBiome: WorldBiome = 'bamboo';
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windHumGain: GainNode | null = null;
  private windSrc: AudioBufferSourceNode | null = null;
  private windOsc: OscillatorNode | null = null;
  private windLastUpdate = 0;

  constructor() {
    this.mgr = createAudio({
      bgmVolume: 0.36,
      sfxVolume: 0.72,
      muteStorageKey: 'shadow_run_muted',
      defaultSfxMinGapMs: 45,
    });
  }

  async preload(): Promise<void> {
    if (this.loaded) return;
    await this.mgr.load(AUDIO_TRACKS);
    this.loaded = true;
  }

  unlockAndStartBgm(): void {
    this.mgr.unlock();
    if (!this.bgmStarted) {
      this.bgmStarted = true;
      const track = BIOME_BGM_MAP[this.currentBiome];
      this.mgr.playBgm(track, { loop: true, volume: 0.36, fadeMs: 600 });
    }
  }

  setWorldMood(biome: WorldBiome): void {
    if (this.currentBiome === biome) return;
    this.currentBiome = biome;
    if (this.bgmStarted) {
      const track = BIOME_BGM_MAP[biome];
      this.mgr.playBgm(track, { loop: true, volume: 0.36, fadeMs: 900 });
    }
  }

  private ensureWindNodes(): boolean {
    if (this.windGain) return true;
    const ctx = this.mgr.context;
    const out = this.mgr.sfxGain;
    if (!ctx || !out) return false;

    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 420;
    filter.Q.value = 1.5;

    const hum = ctx.createOscillator();
    hum.type = 'triangle';
    hum.frequency.value = 340;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.0001;

    const master = ctx.createGain();
    master.gain.value = 0.0001;

    noise.connect(filter);
    filter.connect(master);
    hum.connect(humGain);
    humGain.connect(master);
    master.connect(out);

    noise.start();
    hum.start();
    this.windSrc = noise;
    this.windFilter = filter;
    this.windOsc = hum;
    this.windHumGain = humGain;
    this.windGain = master;
    return true;
  }

  updateDynamicWind(speed: number, biome: WorldBiome, ziplineActive: boolean, active: boolean): void {
    const ctx = this.mgr.context;
    if (!ctx) return;
    if (!active) {
      if (this.windGain && this.windHumGain) {
        const now = ctx.currentTime;
        this.windGain.gain.cancelScheduledValues(now);
        this.windGain.gain.setTargetAtTime(0.0001, now, 0.12);
        this.windHumGain.gain.setTargetAtTime(0.0001, now, 0.08);
      }
      return;
    }

    // Throttle per-frame AudioParam updates (~15Hz) for smooth mobile performance
    const now = ctx.currentTime;
    if (now - this.windLastUpdate < 0.065) return;
    this.windLastUpdate = now;

    if (!this.ensureWindNodes() || !this.windGain || !this.windFilter || !this.windHumGain || !this.windOsc) {
      return;
    }

    const speedRatio = Math.max(0, Math.min(1, (speed - 15) / 18));
    const isFrozen = biome === 'frozen';

    // Pitch (filter center freq) rises with speed, Frozen Mountain Fortress howl, and zipline rush
    const targetFreq =
      360 +
      speedRatio * 480 +
      (isFrozen ? 260 : 0) +
      (ziplineActive ? 340 : 0);

    // Volume rises smoothly with speed, boosts in Frozen Fortress, peaks on zipline
    const targetVol = Math.min(
      0.38,
      0.03 + speedRatio * 0.11 + (isFrozen ? 0.12 : 0) + (ziplineActive ? 0.16 : 0),
    );

    const targetQ = isFrozen ? 2.4 : ziplineActive ? 1.8 : 1.3;
    const humVol = ziplineActive ? 0.09 : 0.0001;
    const humFreq = 310 + speedRatio * 140;

    this.windFilter.frequency.setTargetAtTime(targetFreq, now, 0.12);
    this.windFilter.Q.setTargetAtTime(targetQ, now, 0.15);
    this.windGain.gain.setTargetAtTime(targetVol, now, 0.12);
    this.windHumGain.gain.setTargetAtTime(humVol, now, 0.08);
    this.windOsc.frequency.setTargetAtTime(humFreq, now, 0.1);
  }

  playSfx(key: SfxKey, opts?: { volume?: number; rate?: number; jitter?: number }): void {
    this.mgr.playSfx(key, opts);
  }

  toggleMute(): boolean {
    return this.mgr.toggleMute();
  }

  isMuted(): boolean {
    return this.mgr.isMuted();
  }

  setPaused(paused: boolean): void {
    if (paused) this.updateDynamicWind(0, this.currentBiome, false, false);
    if (!this.mgr.context) return;
    if (paused && this.mgr.context.state === 'running') {
      void this.mgr.context.suspend();
    } else if (!paused && this.mgr.context.state === 'suspended' && !this.mgr.isMuted()) {
      void this.mgr.context.resume();
    }
  }

  dispose(): void {
    try {
      this.windSrc?.stop();
      this.windOsc?.stop();
    } catch {
      // ignore if already stopped
    }
    this.windSrc = null;
    this.windOsc = null;
    this.windFilter = null;
    this.windHumGain = null;
    this.windGain = null;
    this.mgr.dispose();
  }
}
