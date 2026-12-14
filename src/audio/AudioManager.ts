/**
 * Procedural Anime Web Audio Synthesizer for USTC《膜 · 赶课》.
 * Generates clean, responsive game audio with zero external asset failures:
 *  - USTC campus class bell (melodic Westminster-style anime chimes)
 *  - Textbook skill cast SFX tailored to subject (math chime, mechanics thud, EM hum, chem fizz, firewall beep)
 *  - Membrane worship bounce, hit thud, defeat chime, GPA level-up fanfare, campus cat meow/purr
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  muted = false;
  volume = 0.55;

  private ensureCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainPeak = 0.22,
    delay = 0,
    freqEnd?: number,
  ): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, gainPeak * this.volume), t0 + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  playClassBell(): void {
    // Classic melodic 4-note school chime (E5 - C5 - D5 - G4)
    const notes = [659.25, 523.25, 587.33, 392.0];
    notes.forEach((f, i) => this.tone(f, 0.52, 'triangle', 0.26, i * 0.28));
  }

  playGpaLevelUp(): void {
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((f, i) => this.tone(f, 0.36, 'triangle', 0.24, i * 0.08));
  }

  playQuestComplete(): void {
    const melody = [523.25, 659.25, 783.99, 987.77, 1046.5];
    melody.forEach((f, i) => this.tone(f, 0.42, 'triangle', 0.28, i * 0.095));
  }

  playSkillCast(bookId: string): void {
    switch (bookId) {
      case 'mechanics':
        this.tone(180, 0.16, 'square', 0.2, 0, 75);
        break;
      case 'mathanalysis':
        this.tone(740, 0.12, 'sine', 0.18, 0, 1120);
        break;
      case 'linearalgebra':
        this.tone(320, 0.22, 'sawtooth', 0.14, 0, 620);
        break;
      case 'electromagnetism':
        this.tone(240, 0.28, 'sawtooth', 0.15, 0, 480);
        this.tone(480, 0.22, 'sine', 0.12, 0.05, 720);
        break;
      case 'chemistry':
        this.tone(420, 0.2, 'triangle', 0.18, 0, 260);
        break;
      case 'programming':
        this.tone(880, 0.09, 'square', 0.14, 0);
        this.tone(1174, 0.12, 'square', 0.14, 0.07);
        break;
      case 'biology':
        this.tone(310, 0.24, 'sine', 0.18, 0, 190);
        break;
      case 'novel':
        this.tone(587.33, 0.22, 'sine', 0.14, 0, 659.25);
        break;
      default:
        this.tone(520, 0.14, 'triangle', 0.18);
    }
  }

  playHitPlayer(): void {
    this.tone(150, 0.24, 'sawtooth', 0.3, 0, 58);
  }

  playMembraneDefeat(): void {
    this.tone(440, 0.18, 'triangle', 0.22, 0, 660);
    this.tone(660, 0.26, 'triangle', 0.22, 0.1, 880);
  }

  playCatMeow(): void {
    this.tone(720, 0.18, 'sine', 0.2, 0, 980);
    this.tone(960, 0.22, 'sine', 0.16, 0.14, 620);
  }

  playUiClick(): void {
    this.tone(680, 0.06, 'sine', 0.12, 0, 820);
  }

  playElevatorDing(): void {
    // Classic crisp campus/anime two-tone elevator arrival chime (G5 -> E5)
    this.tone(783.99, 0.36, 'triangle', 0.28, 0);
    this.tone(659.25, 0.55, 'triangle', 0.26, 0.22);
  }

  playElevatorDoor(): void {
    // Subtle smooth mechanical door slide hum
    this.tone(190, 0.42, 'sine', 0.09, 0, 240);
  }

  playSquadHorn(): void {
    // Cheeky twin-beep USTC e-bike squad horn ("嘀—嘀！")
    this.tone(520, 0.11, 'square', 0.16, 0, 540);
    this.tone(660, 0.16, 'square', 0.18, 0.14, 680);
  }

  playMechanicsMegaPush(): void {
    // Heavy anime Mechanics radial repulsion boom!
    this.tone(165, 0.34, 'sawtooth', 0.32, 0, 48);
    this.tone(320, 0.24, 'triangle', 0.24, 0.03, 92);
  }

  dispose(): void {
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
