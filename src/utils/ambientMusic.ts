/**
 * Calm, atmospheric Web Audio ambient background music generator for Console Mode.
 * Produces a serene, slow-evolving stereo warm pad progression with gentle breathing
 * low-pass filtering and sparse crystalline bell harmonics — zero external audio files.
 */
class AmbientMusicEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private padBus: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private lfoOsc: OscillatorNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;

  private chordTimer: number | null = null;
  private shimmerTimer: number | null = null;
  private activeOscs: Set<OscillatorNode> = new Set();

  private enabled = true;
  private volume = 0.35;
  private ducked = false; // True while launching/playing a game
  private started = false;
  private chordIdx = 0;

  // Dreamy, peaceful living-room console chord progression (Hz)
  // Cmaj9 -> Am9 -> Fmaj9 -> G6add9
  private readonly chords: number[][] = [
    [130.81, 196.0, 246.94, 293.66, 329.63], // C3 G3 B3 D4 E4
    [110.0, 164.81, 220.0, 246.94, 329.63], // A2 E3 A3 B3 E4
    [87.31, 174.61, 220.0, 261.63, 329.63], // F2 F3 A3 C4 E4
    [98.0, 196.0, 246.94, 293.66, 329.63], // G2 G3 B3 D4 E4
  ];

  // Soft C major pentatonic bell shimmer frequencies
  private readonly shimmerNotes: number[] = [
    523.25, // C5
    587.33, // D5
    659.25, // E5
    783.99, // G5
    880.0, // A5
    1046.5, // C6
  ];

  configure(enabled: boolean, volume: number): void {
    this.enabled = enabled;
    this.volume = Math.max(0, Math.min(1, volume));

    if (!this.enabled) {
      this.fadeToTarget(0, 0.7);
      return;
    }

    if (!this.started) {
      this.start();
    } else {
      this.fadeToTarget(this.ducked ? 0 : this.getEffectiveGain(), 0.8);
    }
  }

  /** Smoothly ducks ambient music when a game launches, or restores it upon return */
  setDucked(ducked: boolean): void {
    this.ducked = ducked;
    if (!this.ctx || !this.masterGain) return;
    if (!this.enabled) {
      this.fadeToTarget(0, 0.5);
      return;
    }
    this.fadeToTarget(ducked ? 0 : this.getEffectiveGain(), ducked ? 0.7 : 1.8);
  }

  private getEffectiveGain(): number {
    // Keep ambient music genuinely calm & non-intrusive
    return this.volume * 0.28;
  }

  private fadeToTarget(target: number, durationSec: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    try {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(Math.max(0, target), now + durationSec);
    } catch {
      // Ignore scheduling edge cases
    }
  }

  start(): void {
    if (this.started || !this.enabled) return;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      masterGain.connect(ctx.destination);
      this.masterGain = masterGain;

      // Warm breathing lowpass filter
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(520, ctx.currentTime);
      filter.Q.setValueAtTime(0.65, ctx.currentTime);
      this.filter = filter;

      // Slow LFO breathing the filter cutoff gently between 380Hz and 680Hz
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.075, ctx.currentTime);
      lfoGain.gain.setValueAtTime(150, ctx.currentTime);
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      this.lfoOsc = lfo;

      // Soft ambient echo / spatial delay
      const delay = ctx.createDelay(1.5);
      delay.delayTime.setValueAtTime(0.55, ctx.currentTime);
      const feedback = ctx.createGain();
      feedback.gain.setValueAtTime(0.32, ctx.currentTime);
      const delayFilter = ctx.createBiquadFilter();
      delayFilter.type = 'lowpass';
      delayFilter.frequency.setValueAtTime(900, ctx.currentTime);

      delay.connect(delayFilter);
      delayFilter.connect(feedback);
      feedback.connect(delay);
      delayFilter.connect(masterGain);

      this.delayNode = delay;
      this.delayFeedback = feedback;

      const padBus = ctx.createGain();
      padBus.gain.setValueAtTime(0.75, ctx.currentTime);
      padBus.connect(filter);
      filter.connect(masterGain);
      filter.connect(delay);
      this.padBus = padBus;

      this.started = true;

      if (ctx.state === 'suspended') {
        void ctx.resume();
      }

      // Gentle 2.4s startup fade-in
      if (!this.ducked) {
        this.fadeToTarget(this.getEffectiveGain(), 2.4);
      }

      // Trigger first warm chord right away, then evolve every 8.5s
      this.playNextChord();
      this.chordTimer = window.setInterval(() => {
        if (this.enabled && !this.ducked) {
          this.playNextChord();
        }
      }, 8500);

      // Gentle floating crystalline shimmer notes every ~5.5s
      this.shimmerTimer = window.setInterval(() => {
        if (this.enabled && !this.ducked && Math.random() < 0.72) {
          this.playShimmerNote();
        }
      }, 5400);
    } catch {
      // AudioContext unavailable
    }
  }

  /** Ensures AudioContext resumes on first user gesture if OS/browser suspended it */
  resumeIfNeeded(): void {
    if (!this.enabled) return;
    if (!this.started) {
      this.start();
      return;
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private playNextChord(): void {
    if (!this.ctx || !this.padBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const freqs = this.chords[this.chordIdx % this.chords.length];
    this.chordIdx++;

    const duration = 10.2; // Overlaps smoothly with next chord at 8.5s

    freqs.forEach((freq, i) => {
      // Pair of slightly detuned oscillators for lush stereo chorus warmth
      const detunes = i === 0 ? [0] : [-4.5, 4.5];
      detunes.forEach((detuneCents) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        osc.detune.setValueAtTime(detuneCents, now);

        const voicePeak = i === 0 ? 0.22 : 0.085;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(voicePeak, now + 3.2);
        gain.gain.setValueAtTime(voicePeak, now + duration - 3.6);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

        osc.connect(gain);
        gain.connect(this.padBus!);

        this.activeOscs.add(osc);
        osc.onended = () => {
          this.activeOscs.delete(osc);
          gain.disconnect();
        };

        osc.start(now);
        osc.stop(now + duration + 0.15);
      });
    });
  }

  private playShimmerNote(): void {
    if (!this.ctx || !this.masterGain || !this.delayNode) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const freq = this.shimmerNotes[Math.floor(Math.random() * this.shimmerNotes.length)];

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);

    osc.connect(gain);
    gain.connect(this.delayNode);
    gain.connect(this.masterGain);

    this.activeOscs.add(osc);
    osc.onended = () => {
      this.activeOscs.delete(osc);
      gain.disconnect();
    };

    osc.start(now);
    osc.stop(now + 2.9);
  }

  stop(): void {
    if (this.chordTimer !== null) {
      clearInterval(this.chordTimer);
      this.chordTimer = null;
    }
    if (this.shimmerTimer !== null) {
      clearInterval(this.shimmerTimer);
      this.shimmerTimer = null;
    }
    for (const osc of this.activeOscs) {
      try {
        osc.stop();
      } catch {
        // Ignore
      }
    }
    this.activeOscs.clear();
    try {
      this.lfoOsc?.stop();
    } catch {
      // Ignore
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.started = false;
  }
}

export const ambientMusic = new AmbientMusicEngine();
