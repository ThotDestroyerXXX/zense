/**
 * Zense sound, synthesised live with the Web Audio API. No audio files.
 *
 * Two layers, crossfaded by journey time:
 * - the island: wind (filtered brown noise), two detuned sine drones, and
 *   chimes (additive bells with inharmonic partials on a Japanese in-sen
 *   scale) through a procedurally generated reverb;
 * - the storm: rain beds (filtered white and brown noise), droplet ticks,
 *   wind whistling through bamboo, thunder (a crack and a lowpass-swept
 *   rumble, delayed by distance) and footsteps in mud;
 * - the pass: a howling wind (resonant noise, slowly wandering) over a low
 *   roar, and the swell of the gust that clears the whiteout;
 * - the fire: a flickering roar, crackles, the whoosh of stirred embers;
 * - the ash: a low drone and almost nothing else; the ring of the katana;
 * - the shore: slow waves breaking and drawing back over the sand, and then
 *   the island again, its wind, its drones and its chimes.
 *
 * Footsteps change with the ground: mud, snow, dry earth, ash, sand, water.
 *
 * The context is only created from a user gesture (autoplay policy).
 */

/** The phrase the wordmark's letters ring as they rise (indices into IN_SEN). */
const LETTER_NOTES = [0, 2, 3, 4, 6];

// D in-sen: 1, b2, 4, 5, b7 across two octaves.
const IN_SEN = [587.33, 622.25, 783.99, 880.0, 1046.5, 1174.66, 1244.51, 1567.98];
// Bell partials: ratio, relative gain, decay seconds.
const PARTIALS: [number, number, number][] = [
  [1, 1, 4.8],
  [2.76, 0.42, 2.6],
  [5.4, 0.2, 1.3],
  [8.93, 0.09, 0.7],
];

function brownNoiseBuffer(ctx: AudioContext, seconds: number) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    // Crossfade the tail into the head so the loop point is seamless.
    const fade = Math.floor(ctx.sampleRate * 0.25);
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      data[length - fade + i] = data[length - fade + i] * (1 - t) + data[i] * t;
    }
  }
  return buffer;
}

function whiteNoiseBuffer(ctx: AudioContext, seconds: number) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

const smoothBand = (j: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (j - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function reverbImpulse(ctx: AudioContext, seconds: number, decay: number) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
    }
  }
  return buffer;
}

export class ZenAudio {
  private ctx: AudioContext;
  private master: GainNode;
  private lowpass: BiquadFilterNode;
  private windGain: GainNode;
  private windFilter: BiquadFilterNode;
  private reverbSend: GainNode;
  private islandBus: GainNode;
  private stormBus: GainNode;
  private bambooGain: GainNode;
  private snowBus: GainNode;
  private fireBus: GainNode;
  private ashBus: GainNode;
  private shoreBus: GainNode;
  private snow = 0;
  private fire = 0;
  private ash = 0;
  private shore = 0;
  private white: AudioBuffer;
  private brown: AudioBuffer;
  private sources: AudioScheduledSourceNode[] = [];
  private chimeTimer: ReturnType<typeof setTimeout> | null = null;
  private dropTimer: ReturnType<typeof setTimeout> | null = null;
  private suspendTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private disposed = false;
  private island = 1;
  private storm = 0;
  private lastJourney = -1;

  constructor() {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new Ctor({ latencyHint: "playback" });
    const ctx = this.ctx;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.ratio.value = 3;

    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = "lowpass";
    this.lowpass.frequency.value = 16000;
    this.lowpass.Q.value = 0.4;

    this.master = ctx.createGain();
    this.master.gain.value = 0;

    this.master.connect(this.lowpass).connect(compressor).connect(ctx.destination);

    const reverb = ctx.createConvolver();
    reverb.buffer = reverbImpulse(ctx, 4.2, 2.6);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.55;
    this.reverbSend.connect(reverb).connect(this.master);

    this.islandBus = ctx.createGain();
    this.islandBus.connect(this.master);
    this.stormBus = ctx.createGain();
    this.stormBus.gain.value = 0;
    this.stormBus.connect(this.master);

    this.white = whiteNoiseBuffer(ctx, 2.5);
    this.brown = brownNoiseBuffer(ctx, 6);

    // Wind: looping brown noise through a slowly breathing band-pass.
    const noise = ctx.createBufferSource();
    noise.buffer = this.brown;
    noise.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = "bandpass";
    this.windFilter.frequency.value = 420;
    this.windFilter.Q.value = 0.8;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 160;
    lfo.connect(lfoDepth).connect(this.windFilter.frequency);
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.16;
    noise.connect(this.windFilter).connect(this.windGain).connect(this.islandBus);

    // Bed: two quiet detuned drones a fifth apart, with slow tremolo.
    const bedGain = ctx.createGain();
    bedGain.gain.value = 0.022;
    const tremolo = ctx.createOscillator();
    tremolo.frequency.value = 0.11;
    const tremoloDepth = ctx.createGain();
    tremoloDepth.gain.value = 0.008;
    tremolo.connect(tremoloDepth).connect(bedGain.gain);
    for (const [freq, detune] of [
      [146.83, -4],
      [220.0, 5],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.detune.value = detune;
      osc.connect(bedGain);
      this.sources.push(osc);
    }
    bedGain.connect(this.islandBus);
    bedGain.connect(this.reverbSend);

    // Storm: a hiss of rain on leaves over a low roar of heavy rain.
    const rainHiss = ctx.createBufferSource();
    rainHiss.buffer = this.white;
    rainHiss.loop = true;
    const hissHp = ctx.createBiquadFilter();
    hissHp.type = "highpass";
    hissHp.frequency.value = 1100;
    const hissLp = ctx.createBiquadFilter();
    hissLp.type = "lowpass";
    hissLp.frequency.value = 7200;
    const hissGain = ctx.createGain();
    hissGain.gain.value = 0.1;
    rainHiss.connect(hissHp).connect(hissLp).connect(hissGain).connect(this.stormBus);

    const rainRoar = ctx.createBufferSource();
    rainRoar.buffer = this.brown;
    rainRoar.loop = true;
    rainRoar.playbackRate.value = 1.6;
    const roarLp = ctx.createBiquadFilter();
    roarLp.type = "lowpass";
    roarLp.frequency.value = 520;
    const roarGain = ctx.createGain();
    roarGain.gain.value = 0.22;
    rainRoar.connect(roarLp).connect(roarGain).connect(this.stormBus);

    // Wind through the bamboo: narrow, wandering whistles.
    this.bambooGain = ctx.createGain();
    this.bambooGain.gain.value = 0.05;
    this.bambooGain.connect(this.stormBus);
    for (const [freq, rate, depth] of [
      [640, 0.11, 220],
      [1040, 0.07, 300],
    ] as const) {
      const src = ctx.createBufferSource();
      src.buffer = this.white;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = freq;
      bp.Q.value = 9;
      const sweep = ctx.createOscillator();
      sweep.frequency.value = rate;
      const sweepDepth = ctx.createGain();
      sweepDepth.gain.value = depth;
      sweep.connect(sweepDepth).connect(bp.frequency);
      src.connect(bp).connect(this.bambooGain);
      this.sources.push(src, sweep);
    }

    // The pass: two resonant howls wandering slowly over a low roar.
    this.snowBus = ctx.createGain();
    this.snowBus.gain.value = 0;
    this.snowBus.connect(this.master);
    for (const [freq, rate, depth, gain] of [
      [380, 0.05, 140, 0.11],
      [720, 0.083, 230, 0.07],
    ] as const) {
      const src = ctx.createBufferSource();
      src.buffer = this.white;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = freq;
      bp.Q.value = 5;
      const wander = ctx.createOscillator();
      wander.frequency.value = rate;
      const wanderDepth = ctx.createGain();
      wanderDepth.gain.value = depth;
      wander.connect(wanderDepth).connect(bp.frequency);
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(bp).connect(g).connect(this.snowBus);
      this.sources.push(src, wander);
    }
    const snowRoar = ctx.createBufferSource();
    snowRoar.buffer = this.brown;
    snowRoar.loop = true;
    const snowLp = ctx.createBiquadFilter();
    snowLp.type = "lowpass";
    snowLp.frequency.value = 260;
    const snowRoarGain = ctx.createGain();
    snowRoarGain.gain.value = 0.2;
    snowRoar.connect(snowLp).connect(snowRoarGain).connect(this.snowBus);

    // The fire: a low roar that flickers.
    this.fireBus = ctx.createGain();
    this.fireBus.gain.value = 0;
    this.fireBus.connect(this.master);
    const fireRoar = ctx.createBufferSource();
    fireRoar.buffer = this.brown;
    fireRoar.loop = true;
    fireRoar.playbackRate.value = 0.8;
    const fireLp = ctx.createBiquadFilter();
    fireLp.type = "lowpass";
    fireLp.frequency.value = 190;
    const fireGain = ctx.createGain();
    fireGain.gain.value = 0.26;
    const flicker = ctx.createOscillator();
    flicker.frequency.value = 0.37;
    const flickerDepth = ctx.createGain();
    flickerDepth.gain.value = 0.07;
    flicker.connect(flickerDepth).connect(fireGain.gain);
    fireRoar.connect(fireLp).connect(fireGain).connect(this.fireBus);

    // The ash: a low, still drone and a breath of wind.
    this.ashBus = ctx.createGain();
    this.ashBus.gain.value = 0;
    this.ashBus.connect(this.master);
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.03;
    for (const freq of [55, 82.4]) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.connect(droneGain);
      this.sources.push(osc);
    }
    droneGain.connect(this.ashBus);
    droneGain.connect(this.reverbSend);
    const ashWind = ctx.createBufferSource();
    ashWind.buffer = this.brown;
    ashWind.loop = true;
    const ashLp = ctx.createBiquadFilter();
    ashLp.type = "lowpass";
    ashLp.frequency.value = 380;
    const ashWindGain = ctx.createGain();
    ashWindGain.gain.value = 0.06;
    ashWind.connect(ashLp).connect(ashWindGain).connect(this.ashBus);

    // The shore: waves swelling and breaking every few seconds, the hiss of
    // the wash drawing back over the sand.
    this.shoreBus = ctx.createGain();
    this.shoreBus.gain.value = 0;
    this.shoreBus.connect(this.master);
    const swell = ctx.createOscillator();
    swell.frequency.value = 0.12;
    const surf = ctx.createBufferSource();
    surf.buffer = this.brown;
    surf.loop = true;
    const surfLp = ctx.createBiquadFilter();
    surfLp.type = "lowpass";
    surfLp.frequency.value = 520;
    const surfGain = ctx.createGain();
    surfGain.gain.value = 0.1;
    const surfDepth = ctx.createGain();
    surfDepth.gain.value = 0.08;
    swell.connect(surfDepth).connect(surfGain.gain);
    surf.connect(surfLp).connect(surfGain).connect(this.shoreBus);
    const wash = ctx.createBufferSource();
    wash.buffer = this.white;
    wash.loop = true;
    const washHp = ctx.createBiquadFilter();
    washHp.type = "highpass";
    washHp.frequency.value = 2400;
    const washGain = ctx.createGain();
    washGain.gain.value = 0.018;
    const washDepth = ctx.createGain();
    washDepth.gain.value = 0.016;
    swell.connect(washDepth).connect(washGain.gain);
    wash.connect(washHp).connect(washGain).connect(this.shoreBus);
    washGain.connect(this.reverbSend);

    this.sources.push(noise, lfo, tremolo, rainHiss, rainRoar, snowRoar, fireRoar, flicker, ashWind, swell, surf, wash);
    for (const s of this.sources) s.start();
  }

  async start() {
    if (this.disposed) return;
    if (this.suspendTimer) clearTimeout(this.suspendTimer);
    await this.ctx.resume();
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(0.85, now + 1.6);
    this.running = true;
    this.lastJourney = -1;
    this.scheduleAmbientChime(1.2);
    this.scheduleDrops();
  }

  stop() {
    if (this.disposed) return;
    this.running = false;
    if (this.chimeTimer) clearTimeout(this.chimeTimer);
    if (this.dropTimer) clearTimeout(this.dropTimer);
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(0, now + 0.9);
    this.suspendTimer = setTimeout(() => {
      if (!this.running && !this.disposed) void this.ctx.suspend();
    }, 1000);
  }

  /** 0..1 pointer-driven gust strength. */
  setWind(strength: number) {
    if (!this.running) return;
    const now = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(0.14 + strength * 0.32, now, 0.25);
    this.windFilter.frequency.setTargetAtTime(380 + strength * 520, now, 0.4);
    this.bambooGain.gain.setTargetAtTime(0.045 + strength * 0.09, now, 0.3);
  }

  /**
   * Journey time (see src/lib/journey.ts): the island fades as the camera
   * pulls back, everything muffles inside the cloud veil, and the storm rises
   * as the camera comes down into the rain. At the end the ash gives way to
   * the sea, and the island (with its chimes) returns at dawn.
   */
  setJourney(j: number) {
    if (!this.running || Math.abs(j - this.lastJourney) < 0.002) return;
    this.lastJourney = j;
    const now = this.ctx.currentTime;
    this.island = 1 - smoothBand(j, 0.5, 1.35) + smoothBand(j, 6.1, 6.45);
    this.storm = smoothBand(j, 1.18, 1.75) * (1 - smoothBand(j, 2.86, 3.06));
    this.snow = smoothBand(j, 2.86, 3.06) * (1 - smoothBand(j, 3.88, 4.06));
    this.fire = smoothBand(j, 3.88, 4.06) * (1 - smoothBand(j, 4.88, 5.06));
    this.ash = smoothBand(j, 4.88, 5.06) * (1 - smoothBand(j, 5.9, 6.15));
    this.shore = smoothBand(j, 5.82, 6.08) * (1 - smoothBand(j, 6.5, 6.8) * 0.55);
    this.islandBus.gain.setTargetAtTime(this.island, now, 0.3);
    this.stormBus.gain.setTargetAtTime(this.storm, now, 0.3);
    this.snowBus.gain.setTargetAtTime(this.snow, now, 0.4);
    this.fireBus.gain.setTargetAtTime(this.fire, now, 0.4);
    this.ashBus.gain.setTargetAtTime(this.ash, now, 0.5);
    this.shoreBus.gain.setTargetAtTime(this.shore, now, 0.5);
    const veil = smoothBand(j, 1.12, 1.47) * (1 - smoothBand(j, 1.47, 1.7));
    const cutoff = 16000 * Math.pow(1500 / 16000, veil);
    this.lowpass.frequency.setTargetAtTime(cutoff, now, 0.25);
  }

  /** Thunder after a lightning strike `distance` units away. */
  thunder(distance: number, strength: number) {
    if (!this.running || this.storm < 0.05) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + 0.15 + distance / 170;
    const loud = strength * Math.min(1, 1.2 / (1 + distance / 110)) * this.storm;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.2 - 0.6;
    pan.connect(this.master);
    pan.connect(this.reverbSend);

    // The crack (only when close).
    if (distance < 90) {
      const crack = ctx.createBufferSource();
      crack.buffer = this.white;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 1800;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.35 * loud, t0 + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
      crack.connect(hp).connect(g).connect(pan);
      crack.start(t0, Math.random() * 1.5, 0.5);
      crack.onended = () => {
        crack.disconnect();
        g.disconnect();
      };
    }

    // The rumble rolling away.
    const rumble = ctx.createBufferSource();
    rumble.buffer = this.brown;
    rumble.playbackRate.value = 0.7;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(900, t0);
    lp.frequency.exponentialRampToValueAtTime(70, t0 + 3.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(1.1 * loud, t0 + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 4.4);
    rumble.connect(lp).connect(g).connect(pan);
    rumble.start(t0, Math.random() * 2, 4.6);
    rumble.onended = () => {
      rumble.disconnect();
      lp.disconnect();
      g.disconnect();
      pan.disconnect();
    };
  }

  /** A short burst of noise through a filter: the building block of footsteps and crackles. */
  private burst(type: BiquadFilterType, freq: number, q: number, gain: number, length: number, delay = 0, pan = 0) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.white;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(Math.max(gain, 0.0002), t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(f).connect(g).connect(p).connect(this.master);
    src.start(t0, Math.random() * 2, length + 0.05);
    src.onended = () => {
      src.disconnect();
      f.disconnect();
      g.disconnect();
      p.disconnect();
    };
  }

  /** One footstep; its sound follows the ground underfoot (`depth`: water above his feet). */
  footstep(strength: number, depth = 0) {
    if (!this.running) return;
    const k = strength;
    if (depth > 0.04) {
      // Wading: a slosh and the splash of the leg coming through.
      const deep = Math.min(1, depth / 0.4);
      this.burst("lowpass", 600 + Math.random() * 200, 0.8, 0.12 * k * deep, 0.3);
      this.burst("bandpass", 1600 + Math.random() * 900, 1.4, 0.06 * k * deep, 0.22, 0.05);
      this.burst("highpass", 3200, 0.7, 0.025 * k * deep, 0.4, 0.09);
      return;
    }
    if (this.shore > 0.3 && this.ash < 0.3) {
      // Sand: a soft, fine crunch.
      this.burst("bandpass", 2400 + Math.random() * 1200, 0.9, 0.035 * k, 0.09);
      this.burst("lowpass", 340, 0.7, 0.05 * k, 0.12);
      return;
    }
    if (this.storm > 0.3) {
      // Mud: a soft thud and a wet squelch.
      this.burst("lowpass", 420 + Math.random() * 160, 0.7, 0.16 * k * this.storm, 0.16);
      this.burst("bandpass", 1300 + Math.random() * 500, 2, 0.05 * k * this.storm, 0.12);
    }
    if (this.snow > 0.3) {
      // Snow: a dry, granular crunch.
      for (let i = 0; i < 3; i++) {
        this.burst("highpass", 1400 + Math.random() * 1600, 0.8, 0.05 * k * this.snow, 0.05, i * 0.022);
      }
      this.burst("lowpass", 300, 0.7, 0.08 * k * this.snow, 0.12);
    }
    if (this.fire > 0.3) {
      // Scorched earth: a dry scuff.
      this.burst("bandpass", 700 + Math.random() * 300, 1.2, 0.09 * k * this.fire, 0.1);
    }
    if (this.ash > 0.3) {
      // Ash: almost nothing, a muffled press.
      this.burst("lowpass", 280, 0.7, 0.07 * k * this.ash, 0.18);
    }
  }

  /** The lands' moments. */
  cue(cue: "gust" | "flare" | "draw" | "rise", strength = 1) {
    if (!this.running) return;
    if (cue === "rise") {
      // The in-sen phrase of the intro, one note per letter of ZENSE.
      this.chime(0.24, 0, LETTER_NOTES[Math.round(strength)] ?? 0);
      return;
    }
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    if (cue === "gust" && this.snow > 0.2) {
      // The wind swells, roars past and dies away.
      const src = ctx.createBufferSource();
      src.buffer = this.brown;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 1.4;
      bp.frequency.setValueAtTime(260, t0);
      bp.frequency.exponentialRampToValueAtTime(1100, t0 + 1.2);
      bp.frequency.exponentialRampToValueAtTime(320, t0 + 4.2);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.9 * strength * this.snow, t0 + 0.9);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 4.6);
      src.connect(bp).connect(g).connect(this.master);
      src.start(t0, Math.random() * 1.5, 4.8);
      src.onended = () => {
        src.disconnect();
        bp.disconnect();
        g.disconnect();
      };
    } else if (cue === "flare" && this.fire > 0.2) {
      // A whoosh, a low thump, a shower of crackles.
      const src = ctx.createBufferSource();
      src.buffer = this.white;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 0.9;
      bp.frequency.setValueAtTime(220, t0);
      bp.frequency.exponentialRampToValueAtTime(2400, t0 + 0.55);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.32 * strength * this.fire, t0 + 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.1);
      src.connect(bp).connect(g).connect(this.master);
      src.start(t0, Math.random() * 1.5, 1.2);
      src.onended = () => {
        src.disconnect();
        bp.disconnect();
        g.disconnect();
      };
      this.burst("lowpass", 90, 0.7, 0.4 * this.fire, 0.5);
      for (let i = 0; i < 14; i++) {
        this.burst(
          "bandpass",
          1500 + Math.random() * 3500,
          4,
          0.06 * this.fire,
          0.03,
          0.15 + Math.random() * 1.1,
          Math.random() * 1.4 - 0.7,
        );
      }
    } else if (cue === "draw" && this.ash > 0.2) {
      // Steel leaving the scabbard: a bright rasp and a long, clean ring.
      const src = ctx.createBufferSource();
      src.buffer = this.white;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 6;
      bp.frequency.setValueAtTime(2200, t0);
      bp.frequency.exponentialRampToValueAtTime(7200, t0 + 0.2);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.16 * strength, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
      src.connect(bp).connect(g).connect(this.master);
      src.start(t0, Math.random() * 1.5, 0.35);
      src.onended = () => {
        src.disconnect();
        bp.disconnect();
        g.disconnect();
      };
      for (const [freq, gain] of [
        [2820, 0.05],
        [4630, 0.03],
        [6110, 0.015],
      ] as const) {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = freq;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, t0 + 0.12);
        env.gain.linearRampToValueAtTime(gain * strength, t0 + 0.13);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.4);
        osc.connect(env);
        env.connect(this.master);
        env.connect(this.reverbSend);
        osc.start(t0 + 0.12);
        osc.stop(t0 + 1.5);
        osc.onended = () => {
          osc.disconnect();
          env.disconnect();
        };
      }
    }
  }

  /** Single drops ticking on leaves and puddles, near and scattered. */
  private scheduleDrops() {
    if (this.dropTimer) clearTimeout(this.dropTimer);
    this.dropTimer = setTimeout(
      () => {
        if (!this.running) return;
        // The fire crackles now and then.
        if (this.fire > 0.05 && Math.random() < 0.35) {
          this.burst("bandpass", 1200 + Math.random() * 4000, 3, 0.07 * this.fire * Math.random(), 0.025, 0, Math.random() * 1.6 - 0.8);
        }
        if (this.storm > 0.05) {
          const ctx = this.ctx;
          const t0 = ctx.currentTime;
          const src = ctx.createBufferSource();
          src.buffer = this.white;
          const bp = ctx.createBiquadFilter();
          bp.type = "bandpass";
          bp.frequency.value = 2200 + Math.random() * 4200;
          bp.Q.value = 6;
          const pan = ctx.createStereoPanner();
          pan.pan.value = Math.random() * 1.8 - 0.9;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.09 * this.storm * (0.3 + Math.random()), t0);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.05);
          src.connect(bp).connect(g).connect(pan).connect(this.master);
          src.start(t0, Math.random() * 2, 0.06);
          src.onended = () => {
            src.disconnect();
            bp.disconnect();
            g.disconnect();
            pan.disconnect();
          };
        }
        this.scheduleDrops();
      },
      25 + Math.random() * 90,
    );
  }

  chime(velocity = 0.4, delay = 0, noteIndex?: number) {
    if (!this.running) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const base = IN_SEN[noteIndex ?? Math.floor(Math.random() * IN_SEN.length)];
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.2 - 0.6;
    const out = ctx.createGain();
    out.gain.value = velocity * 0.22;
    out.connect(pan);
    pan.connect(this.islandBus);
    pan.connect(this.reverbSend);

    let longest = 0;
    for (const [ratio, gain, decay] of PARTIALS) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = base * ratio * (1 + (Math.random() - 0.5) * 0.002);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t0);
      env.gain.linearRampToValueAtTime(gain, t0 + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
      osc.connect(env).connect(out);
      osc.start(t0);
      osc.stop(t0 + decay + 0.05);
      longest = Math.max(longest, decay);
      osc.onended = () => {
        osc.disconnect();
        env.disconnect();
      };
    }
    setTimeout(
      () => {
        out.disconnect();
        pan.disconnect();
      },
      (delay + longest + 0.2) * 1000,
    );
  }

  /** A falling cascade for petal bursts. */
  cascade() {
    const count = 5 + Math.floor(Math.random() * 3);
    let note = 4 + Math.floor(Math.random() * 4);
    for (let i = 0; i < count; i++) {
      this.chime(0.55 - i * 0.05, i * (0.09 + Math.random() * 0.09), note);
      note = Math.max(0, note - 1 - Math.floor(Math.random() * 2));
    }
  }

  private scheduleAmbientChime(minDelay = 3.5) {
    if (this.chimeTimer) clearTimeout(this.chimeTimer);
    const wait = (minDelay + Math.random() * 5.5) * 1000;
    this.chimeTimer = setTimeout(() => {
      if (!this.running) return;
      // The chimes belong to the island; they fall silent on the journey.
      if (this.island > 0.5) {
        this.chime(0.22 + Math.random() * 0.22);
        if (Math.random() < 0.35) this.chime(0.16, 0.35 + Math.random() * 0.5);
      }
      this.scheduleAmbientChime();
    }, wait);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;
    if (this.chimeTimer) clearTimeout(this.chimeTimer);
    if (this.dropTimer) clearTimeout(this.dropTimer);
    if (this.suspendTimer) clearTimeout(this.suspendTimer);
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    void this.ctx.close();
  }
}
