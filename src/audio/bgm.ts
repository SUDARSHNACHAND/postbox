// Gentle, copyright-free procedural New Year 2027 Ambient Music Box BGM
// Zero external MP3 fetches — warm celesta/music-box notes over a soft pad!

class NewYearBGM {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private stepTimer: number | null = null;
  private isPlaying = false;
  private stepIdx = 0;

  // Gentle Fmaj7 -> Dm7 -> Bbmaj7 -> C6 New Year midnight lullaby motif
  private readonly chords: number[][] = [
    [174.61, 220.0, 261.63, 329.63], // Fmaj7
    [146.83, 220.0, 261.63, 349.23], // Dm7
    [233.08, 293.66, 349.23, 440.0], // Bbmaj7
    [196.0, 246.94, 293.66, 392.0],  // G/C warm lift
  ];

  private readonly melody: (number | null)[] = [
    523.25, 659.25, 698.46, null,
    587.33, 523.25, 440.0, null,
    466.16, 523.25, 587.33, 698.46,
    659.25, 587.33, 523.25, null,
    698.46, 880.0, 783.99, null,
    659.25, 587.33, 523.25, null,
    440.0, 523.25, 587.33, 659.25,
    523.25, null, null, null,
  ];

  public get playing(): boolean {
    return this.isPlaying;
  }

  public start(): boolean {
    if (this.isPlaying) return true;
    if (typeof window === "undefined") return false;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;
    this.masterGain!.gain.cancelScheduledValues(now);
    this.masterGain!.gain.linearRampToValueAtTime(0.11, now + 1.2);
    this.isPlaying = true;
    this.scheduleNext();
    return true;
  }

  public stop() {
    if (!this.isPlaying || !this.ctx || !this.masterGain) return;
    this.isPlaying = false;
    if (this.stepTimer !== null) {
      window.clearTimeout(this.stepTimer);
      this.stepTimer = null;
    }
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.6);
  }

  public toggle(): boolean {
    if (this.isPlaying) {
      this.stop();
      return false;
    }
    return this.start();
  }

  private scheduleNext() {
    if (!this.isPlaying || !this.ctx || !this.masterGain) return;
    const i = this.stepIdx;
    const now = this.ctx.currentTime;

    // Warm soft pad swell every 8 beats
    if (i % 8 === 0) {
      const chord = this.chords[Math.floor(i / 8) % this.chords.length];
      chord.forEach((freq) => {
        const osc = this.ctx!.createOscillator();
        const g = this.ctx!.createGain();
        const lp = this.ctx!.createBiquadFilter();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now);
        lp.type = "lowpass";
        lp.frequency.setValueAtTime(900, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.065, now + 1.4);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 5.1);
        osc.connect(lp);
        lp.connect(g);
        g.connect(this.masterGain!);
        osc.start(now);
        osc.stop(now + 5.3);
      });
    }

    // Delicate music-box sparkle note
    const note = this.melody[i % this.melody.length];
    if (note) {
      const osc = this.ctx.createOscillator();
      const overtone = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(note, now);
      overtone.type = "triangle";
      overtone.frequency.setValueAtTime(note * 2, now);

      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.18, now);

      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.22, now + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.55);

      osc.connect(g);
      overtone.connect(og);
      og.connect(g);
      g.connect(this.masterGain);

      osc.start(now);
      overtone.start(now);
      osc.stop(now + 1.65);
      overtone.stop(now + 1.65);
    }

    this.stepIdx = (this.stepIdx + 1) % this.melody.length;
    this.stepTimer = window.setTimeout(() => this.scheduleNext(), 640);
  }
}

export const bgm = new NewYearBGM();
