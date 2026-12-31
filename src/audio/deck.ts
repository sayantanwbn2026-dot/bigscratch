/* Stand-in "tape deck": a lo-fi groove (pad, kick, snare, hats) whose key
   follows the release and track in play, with an analyser the UI reacts to.
   To use real tracks later, route an <audio> element through
   ctx.createMediaElementSource(...) into `bus` and keep the same analyser. */

const BPM = 88;
const PAD = [110, 164.81, 220, 261.63, 329.63]; /* A2 E3 A3 C4 E4 */
const RELEASE_KEYS = [0, 3, -2, 5, -4, 2, 7]; /* semitones per release */
const TRACK_STEPS = [0, 2, -3, 5, -5, 7]; /* extra semitones per track */

class Deck {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private master: GainNode | null = null; /* after the analyser, so muting leaves the visuals running */
  private hiss: GainNode | null = null; /* tape rubbing past the head while the reel is scratched */
  private hissTone: BiquadFilterNode | null = null;
  private hissSrc: AudioBufferSourceNode | null = null;
  private noise: AudioBuffer | null = null;
  private pad: OscillatorNode[] = []; /* one per PAD note, index-aligned for retuning */
  private lfo: OscillatorNode | null = null;
  private timer = 0;
  private nextStep = 0;
  private step = 0;
  private semis = 0;
  private freq = new Uint8Array(64);
  private wave = new Uint8Array(256);
  playing = false;
  muted = false;

  /** which release / track is selected; retunes live if playing */
  setTone(release: number, track = 0) {
    this.semis = RELEASE_KEYS[release % RELEASE_KEYS.length] + TRACK_STEPS[track % TRACK_STEPS.length];
    if (!this.ctx || !this.playing) return;
    const t = this.ctx.currentTime;
    this.pad.forEach((o, i) => o.frequency.setTargetAtTime(PAD[i] * 2 ** (this.semis / 12), t, 0.22));
  }

  play() {
    if (this.playing) return;
    const ctx = (this.ctx ??= new AudioContext());
    void ctx.resume();
    if (!this.noise) {
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }

    const bus = (this.bus = ctx.createGain());
    bus.gain.value = 0;
    bus.gain.linearRampToValueAtTime(0.55, ctx.currentTime + 1);
    const tone = ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 2400;
    const analyser = (this.analyser = ctx.createAnalyser());
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.78;
    const master = (this.master = ctx.createGain());
    master.gain.value = this.muted ? 0 : 1;
    bus.connect(tone).connect(analyser).connect(master).connect(ctx.destination);

    const src = (this.hissSrc = ctx.createBufferSource());
    src.buffer = this.noise;
    src.loop = true;
    const hissTone = (this.hissTone = ctx.createBiquadFilter());
    hissTone.type = "bandpass";
    hissTone.Q.value = 2.4;
    const hiss = (this.hiss = ctx.createGain());
    hiss.gain.value = 0;
    src.connect(hissTone).connect(hiss).connect(bus);
    src.start();

    /* pad, gently detuned, breathing on a slow LFO */
    const padBus = ctx.createGain();
    padBus.gain.value = 0.1;
    padBus.connect(bus);
    const lfo = (this.lfo = ctx.createOscillator());
    const lfoDepth = ctx.createGain();
    lfo.frequency.value = 0.08;
    lfoDepth.gain.value = 0.03;
    lfo.connect(lfoDepth).connect(padBus.gain);
    lfo.start();
    this.pad = PAD.map((f, i) => {
      const o = ctx.createOscillator();
      o.type = i % 2 ? "sine" : "triangle";
      o.frequency.value = f * 2 ** (this.semis / 12);
      o.detune.value = (i - 2) * 5;
      const g = ctx.createGain();
      g.gain.value = 0.22 - i * 0.025;
      o.connect(g).connect(padBus);
      o.start();
      return o;
    });

    this.step = 0;
    this.nextStep = ctx.currentTime + 0.08;
    this.timer = window.setInterval(() => this.schedule(), 25);
    this.playing = true;
  }

  stop() {
    if (!this.playing || !this.ctx || !this.bus) return;
    const t = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setValueAtTime(this.bus.gain.value, t);
    this.bus.gain.linearRampToValueAtTime(0, t + 0.5);
    window.clearInterval(this.timer);
    const oscs = [...this.pad, this.lfo, this.hissSrc];
    window.setTimeout(() => oscs.forEach((o) => o?.stop()), 600);
    this.pad = [];
    this.lfo = this.hissSrc = null;
    this.hiss = null;
    this.playing = false;
  }

  setMuted(on: boolean) {
    this.muted = on;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.06);
  }

  /** varispeed: bends the pads by `cents`; `rub` (0..1) brings up the sound of tape scratched past the head */
  bend(cents: number, rub = 0) {
    if (!this.ctx || !this.playing) return;
    const t = this.ctx.currentTime;
    this.pad.forEach((o, i) => o.detune.setTargetAtTime((i - 2) * 5 + cents, t, 0.04));
    this.hiss?.gain.setTargetAtTime(rub * 0.5, t, 0.02);
    this.hissTone?.frequency.setTargetAtTime(500 + rub * 2600, t, 0.02);
  }

  /** 0..1 loudness for visuals */
  level() {
    if (!this.analyser || !this.playing) return 0;
    this.analyser.getByteTimeDomainData(this.wave);
    let sum = 0;
    for (const v of this.wave) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / this.wave.length) * 1.9); /* headroom so beats pulse, not pin at 1 */
  }

  /** 64 frequency bins, 0..255 */
  spectrum() {
    if (this.analyser && this.playing) this.analyser.getByteFrequencyData(this.freq);
    else this.freq.fill(0);
    return this.freq;
  }

  /* eighth-note step sequencer, scheduled slightly ahead of the clock */
  private schedule() {
    const ctx = this.ctx!;
    const eighth = 60 / BPM / 2;
    while (this.nextStep < ctx.currentTime + 0.12) {
      const s = this.step % 16;
      if (s === 0 || s === 6 || s === 8 || s === 11) this.kick(this.nextStep);
      if (s === 4 || s === 12) this.snare(this.nextStep);
      if (s % 2 === 1) this.hat(this.nextStep, s === 7 || s === 15 ? 0.16 : 0.09);
      this.nextStep += eighth;
      this.step++;
    }
  }

  private kick(t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.14);
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    o.connect(g).connect(this.bus!);
    o.start(t);
    o.stop(t + 0.4);
  }

  private snare(t: number) {
    const ctx = this.ctx!;
    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    n.connect(bp).connect(g).connect(this.bus!);
    n.start(t);
    n.stop(t + 0.22);
  }

  private hat(t: number, gain: number) {
    const ctx = this.ctx!;
    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 7200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    n.connect(hp).connect(g).connect(this.bus!);
    n.start(t);
    n.stop(t + 0.06);
  }
}

export const deck = new Deck();
