import type { MoodId } from "../state/types.ts";
import { rampGain } from "./voices.ts";

const FADE_OUT_SECONDS = 2;
/** Silence between plays: rest is part of the piece. */
const REST_SECONDS = 12;

/** Every mood has this many tunes, numbered from 1. */
export const TUNES_PER_MOOD = 2;

interface Track { url: string; buffer: AudioBuffer }

export function musicUrl(mood: MoodId, tune: number, baseUrl: string = import.meta.env.BASE_URL): string {
  return `${baseUrl.replace(/\/?$/, "/")}assets/music/${mood}-${tune}.mp3`;
}

/** Plays the mood's tunes with a rest between plays, picking one at random each time. Holds one tune between plays. */
export class Music {
  /** Bumped by every play and stop, so a slow load or a pending repeat for an earlier mood is dropped. */
  private request = 0;
  private current: { source: AudioBufferSourceNode; gain: GainNode } | undefined;

  constructor(private readonly output: AudioNode) {}

  async play(mood: MoodId, fadeInSeconds: number): Promise<void> {
    this.stop();
    await this.next(mood, 0, fadeInSeconds);
  }

  /** Starts a random tune no earlier than `at`. If it cannot be loaded, `last` plays again. */
  private async next(mood: MoodId, at: number, fadeInSeconds: number, last?: Track): Promise<void> {
    const request = this.request;
    const url = musicUrl(mood, 1 + Math.floor(Math.random() * TUNES_PER_MOOD));
    const track = url === last?.url ? last : await this.load(url) ?? last;
    if (!track || request !== this.request) return;
    this.start(mood, track, Math.max(at, this.output.context.currentTime), fadeInSeconds);
  }

  private async load(url: string): Promise<Track | undefined> {
    const request = this.request;
    try {
      const response = await fetch(url);
      if (!response.ok) return undefined;
      const bytes = await response.arrayBuffer();
      if (request !== this.request) return undefined;
      return { url, buffer: await this.output.context.decodeAudioData(bytes) };
    } catch {
      // Offline, or the context closed mid-decode: the garden carries on with foley and ambience.
      return undefined;
    }
  }

  private start(mood: MoodId, track: Track, at: number, fadeInSeconds: number): void {
    const { context } = this.output;
    const source = new AudioBufferSourceNode(context, { buffer: track.buffer });
    const gain = new GainNode(context, { gain: 0 });
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(1, at + fadeInSeconds);
    source.connect(gain).connect(this.output);
    const request = this.request;
    source.addEventListener("ended", () => {
      source.disconnect();
      gain.disconnect();
      if (request === this.request) void this.next(mood, context.currentTime + REST_SECONDS, 0.05, track);
    }, { once: true });
    source.start(at);
    this.current = { source, gain };
  }

  stop(): void {
    this.request++;
    if (!this.current) return;
    const { source, gain } = this.current;
    this.current = undefined;
    const now = this.output.context.currentTime;
    rampGain(gain.gain, 0, now, FADE_OUT_SECONDS);
    source.stop(now + FADE_OUT_SECONDS);
  }
}
