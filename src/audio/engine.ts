import type { StrokeTelemetry } from "../rakes/types.ts";
import type { AudioMix, MoodId } from "../state/types.ts";
import { Ambience } from "./ambience.ts";
import { FoleyNode } from "./foley.ts";
import { Music } from "./music.ts";
import { playRakeClack, playStoneThud, playSweepWhoosh, rampGain } from "./voices.ts";

const DEFAULT_MIX: AudioMix = { master: 5, music: 4, foley: 6, ambience: 4, muted: false };
const MIX_RAMP_SECONDS = 0.08;
const FIRST_FADE_SECONDS = 8;
const MOOD_FADE_SECONDS = 3;

export function mixGain(step: number, muted = false): number {
  return muted ? 0 : (Math.max(0, Math.min(7, step)) / 7) ** 2;
}

export interface AudioEngineOptions {
  mood?: MoodId;
  mix?: AudioMix;
  rain?: boolean;
  onBambooTip?: (audioTime: number) => void;
}

export class AudioEngine {
  private readonly onBambooTip: AudioEngineOptions["onBambooTip"];
  private mood: MoodId;
  private mix: AudioMix;
  private rain: boolean;
  private breath = 0;
  private disposed = false;
  private graph: ReturnType<AudioEngine["createGraph"]> | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(options: AudioEngineOptions = {}) {
    this.mood = options.mood ?? "morning";
    this.mix = { ...(options.mix ?? DEFAULT_MIX) };
    this.rain = options.rain ?? false;
    this.onBambooTip = options.onBambooTip;
  }

  private createGraph(context: AudioContext) {
    const master = new GainNode(context, { gain: 0 });
    const music = new GainNode(context, { gain: mixGain(this.mix.music) });
    const foleyBus = new GainNode(context, { gain: mixGain(this.mix.foley) });
    const ambienceBus = new GainNode(context, { gain: mixGain(this.mix.ambience) });
    const swell = new GainNode(context, { gain: 1 + 0.16 * this.breath });
    const lowpass = new BiquadFilterNode(context, { type: "lowpass", frequency: 9000 });
    const compressor = new DynamicsCompressorNode(context);
    swell.connect(music).connect(master);
    foleyBus.connect(master);
    ambienceBus.connect(master);
    master.connect(lowpass).connect(compressor).connect(context.destination);
    return {
      context, master, music, foleyBus, ambienceBus, swell, lowpass, compressor,
      tracks: new Music(swell),
      foley: new FoleyNode(foleyBus),
      ambience: new Ambience(ambienceBus, this.onBambooTip),
    };
  }

  async unlock(): Promise<void> {
    if (this.disposed) return;
    if (!this.graph) {
      const context = new AudioContext();
      this.graph = this.createGraph(context);
      void this.graph.tracks.play(this.mood, FIRST_FADE_SECONDS);
      this.applyMix();
      this.graph.ambience.setRain(this.rain);
      document.addEventListener("visibilitychange", this.schedule);
      this.timer = setInterval(this.schedule, 40);
    }
    const { context } = this.graph;
    if (context.state !== "running") await context.resume();
    this.schedule();
  }

  private schedule = (): void => {
    const graph = this.graph;
    if (!graph || graph.context.state !== "running") return;
    const now = graph.context.currentTime;
    const horizon = now + (document.hidden ? 2 : 0.2);
    graph.ambience.tick(now, horizon, this.mood);
  };

  private applyMix(): void {
    const graph = this.graph;
    if (!graph) return;
    const now = graph.context.currentTime;
    rampGain(graph.master.gain, mixGain(this.mix.master, this.mix.muted), now, MIX_RAMP_SECONDS);
    rampGain(graph.music.gain, mixGain(this.mix.music), now, MIX_RAMP_SECONDS);
    rampGain(graph.foleyBus.gain, mixGain(this.mix.foley), now, MIX_RAMP_SECONDS);
    rampGain(graph.ambienceBus.gain, mixGain(this.mix.ambience), now, MIX_RAMP_SECONDS);
  }

  setMix(mix: AudioMix): void {
    this.mix = { ...mix };
    this.applyMix();
  }

  setMute(muted: boolean): void {
    this.mix.muted = muted;
    this.applyMix();
  }

  setMood(mood: MoodId): void {
    if (mood === this.mood) return;
    this.mood = mood;
    void this.graph?.tracks.play(mood, MOOD_FADE_SECONDS);
  }

  setBreathAmplitude(amplitude: number): void {
    this.breath = Math.max(0, Math.min(1, amplitude));
    const graph = this.graph;
    if (graph) graph.swell.gain.setTargetAtTime(1 + 0.16 * this.breath, graph.context.currentTime, 0.15);
  }

  setRain(on: boolean): void {
    this.rain = on;
    this.graph?.ambience.setRain(on);
  }

  updateFoley(telemetry: StrokeTelemetry | null, screenX = 0.5): void {
    this.graph?.foley.update(telemetry, screenX);
  }

  playRakeClack(): void {
    const graph = this.graph;
    if (graph) playRakeClack(graph.foleyBus, graph.context.currentTime);
  }

  playStoneThud(): void {
    const graph = this.graph;
    if (graph) playStoneThud(graph.foleyBus, graph.context.currentTime);
  }

  playSweepWhoosh(duration?: number): void {
    const graph = this.graph;
    if (graph) playSweepWhoosh(graph.foleyBus, graph.context.currentTime, duration);
  }

  getDebugState(): { state: AudioContextState | "locked"; masterGain: number } {
    return {
      state: this.disposed ? "closed" : this.graph?.context.state ?? "locked",
      masterGain: this.graph?.master.gain.value ?? 0,
    };
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    if (this.timer !== undefined) clearInterval(this.timer);
    const graph = this.graph;
    if (!graph) return;
    this.graph = undefined;
    document.removeEventListener("visibilitychange", this.schedule);
    graph.foley.dispose();
    graph.ambience.dispose();
    graph.tracks.stop();
    for (const node of [graph.swell, graph.music, graph.foleyBus, graph.ambienceBus,
      graph.master, graph.lowpass, graph.compressor]) node.disconnect();
    await graph.context.close();
  }
}
