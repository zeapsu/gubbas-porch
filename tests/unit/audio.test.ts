import fs from "node:fs";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioEngine, mixGain } from "../../src/audio/engine.ts";
import { computeFoleyParams } from "../../src/audio/foley.ts";
import { Music, musicUrl, TUNES_PER_MOOD } from "../../src/audio/music.ts";
import { rampGain } from "../../src/audio/voices.ts";

const moods = ["morning", "afternoon", "dusk", "moonlit"] as const;

describe("music tracks", () => {
  it("ships exactly the tunes the player can pick, for every mood and under either base path", () => {
    const urls = moods.flatMap((mood) =>
      Array.from({ length: TUNES_PER_MOOD }, (_, index) => musicUrl(mood, index + 1, "/")));
    expect(fs.readdirSync("public/assets/music").map((file) => `/assets/music/${file}`).sort()).toEqual(urls.sort());
    expect(musicUrl("dusk", 2, "/gubbas-porch/")).toBe("/gubbas-porch/assets/music/dusk-2.mp3");
  });

  /** A gain param that, like Firefox, has no cancelAndHoldAtTime and drops back to the ramp's start on cancel. */
  function fakeParam(value: number, rampStart = value) {
    return {
      value,
      cancelScheduledValues() { this.value = rampStart; },
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
    };
  }

  it("ramps from the current value without cancelAndHoldAtTime, and holds when it exists", () => {
    const firefox = fakeParam(0.5, 0);
    rampGain(firefox as unknown as AudioParam, 0, 10, 2);
    expect(firefox.setValueAtTime).toHaveBeenCalledWith(0.5, 10);
    expect(firefox.linearRampToValueAtTime).toHaveBeenCalledWith(0, 12);

    const chrome = { ...fakeParam(0.5, 0), cancelAndHoldAtTime: vi.fn() };
    rampGain(chrome as unknown as AudioParam, 0, 10, 2);
    expect(chrome.cancelAndHoldAtTime).toHaveBeenCalledWith(10);
    expect(chrome.setValueAtTime).not.toHaveBeenCalled();
  });

  describe("player", () => {
    class FakeNode {
      gain = fakeParam(0);
      connect = vi.fn((next: unknown) => next);
      disconnect = vi.fn();
    }
    class FakeSource extends FakeNode {
      static made: FakeSource[] = [];
      buffer: unknown;
      start = vi.fn();
      stop = vi.fn();
      end = () => {};
      constructor(_context: unknown, options: { buffer: unknown }) {
        super();
        this.buffer = options.buffer;
        FakeSource.made.push(this);
      }
      addEventListener(_type: string, listener: () => void) { this.end = listener; }
    }

    /** Tune 1 is picked unless a test says otherwise. Requests stay pending until `load`; the "buffer" is the tune's name. */
    function setup() {
      FakeSource.made = [];
      const random = vi.spyOn(Math, "random").mockReturnValue(0);
      const pending = new Map<string, (response: unknown) => void>();
      vi.stubGlobal("AudioBufferSourceNode", FakeSource);
      vi.stubGlobal("GainNode", FakeNode);
      vi.stubGlobal("fetch", (url: string) => new Promise((resolve) => pending.set(url, resolve)));
      const context = { currentTime: 100, decodeAudioData: vi.fn(async (bytes: unknown) => bytes) };
      const music = new Music({ context } as unknown as AudioNode);
      const load = async (track: string, ok = true) => {
        pending.get(`/assets/music/${track}.mp3`)!({ ok, arrayBuffer: async () => track });
        await new Promise((resolve) => setTimeout(resolve));
      };
      return { context, music, load, random, playing: () => FakeSource.made.map(({ buffer }) => buffer) };
    }

    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it("drops a load that finishes after a mood change or a stop", async () => {
      const { context, music, load, playing } = setup();
      void music.play("morning", 8);
      void music.play("dusk", 3);
      await load("dusk-1");
      await load("morning-1");
      expect(playing()).toEqual(["dusk-1"]);
      expect(context.decodeAudioData).toHaveBeenCalledTimes(1);

      void music.play("moonlit", 3);
      music.stop();
      await load("moonlit-1");
      expect(playing()).toEqual(["dusk-1"]);
    });

    it("drops a decode that finishes after a mood change", async () => {
      const { context, music, load, playing } = setup();
      let decoded!: (buffer: unknown) => void;
      context.decodeAudioData.mockImplementationOnce(() => new Promise((resolve) => { decoded = resolve; }));
      void music.play("morning", 8);
      await load("morning-1");
      void music.play("dusk", 3);
      decoded("morning-1");
      await load("dusk-1");
      expect(playing()).toEqual(["dusk-1"]);
    });

    it("repeats after a 12 s rest, and never after a stop, even one made during the rest", async () => {
      const { context, music, load } = setup();
      void music.play("morning", 8);
      await load("morning-1");
      expect(FakeSource.made[0]!.start).toHaveBeenCalledWith(100);
      context.currentTime = 180;
      FakeSource.made[0]!.end();
      expect(FakeSource.made[1]!.start).toHaveBeenCalledWith(192);

      music.stop();
      expect(FakeSource.made[1]!.stop).toHaveBeenCalledWith(182);
      FakeSource.made[1]!.end();
      expect(FakeSource.made).toHaveLength(2);
    });

    it("picks a tune at random for each play, from the current mood only", async () => {
      const { context, music, load, random, playing } = setup();
      random.mockReturnValue(0.99);
      void music.play("morning", 8);
      await load("morning-2");
      random.mockReturnValue(0);
      context.currentTime = 180;
      FakeSource.made[0]!.end();
      await load("morning-1");
      expect(FakeSource.made[1]!.start).toHaveBeenCalledWith(192);

      // A tune that arrives after the rest is over starts at once.
      random.mockReturnValue(0.99);
      context.currentTime = 270;
      FakeSource.made[1]!.end();
      context.currentTime = 300;
      await load("morning-2");
      expect(FakeSource.made[2]!.start).toHaveBeenCalledWith(300);
      expect(playing()).toEqual(["morning-2", "morning-1", "morning-2"]);
    });

    it("drops the other tune if the mood changes while it loads, and repeats the last one if it fails", async () => {
      const { music, load, random, playing } = setup();
      void music.play("morning", 8);
      await load("morning-1");
      random.mockReturnValue(0.99);
      FakeSource.made[0]!.end();
      await load("morning-2", false);
      expect(playing()).toEqual(["morning-1", "morning-1"]);

      FakeSource.made[1]!.end();
      void music.play("dusk", 3);
      await load("morning-2");
      await load("dusk-2");
      expect(playing()).toEqual(["morning-1", "morning-1", "dusk-2"]);
    });

    it("stays silent when a track is missing or cannot be fetched", async () => {
      const { music, load, playing } = setup();
      const missing = music.play("morning", 8);
      await load("morning-1", false);
      await expect(missing).resolves.toBeUndefined();
      vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
      await expect(music.play("dusk", 3)).resolves.toBeUndefined();
      expect(playing()).toEqual([]);
    });
  });
});

describe("rake foley", () => {
  it("is silent at rest and bounds gain and filter center as speed increases", () => {
    const finite = (min: number, max: number) => fc.double({ min, max, noNaN: true });
    fc.assert(fc.property(fc.record({
      tineCount: fc.integer({ min: 0, max: 64 }),
      tineWidth: finite(0, 32),
      tineDepth: finite(0, 3),
      changeRatio: finite(0, 1),
      crossing: finite(0, 1),
    }), finite(0, 400), finite(0, 400), (rake, a, b) => {
      const rest = computeFoleyParams({ ...rake, speed: 0 });
      const slower = computeFoleyParams({ ...rake, speed: Math.min(a, b) });
      const faster = computeFoleyParams({ ...rake, speed: Math.max(a, b) });
      expect(rest.gain).toBe(0);
      expect(rest.weightGain).toBe(0);
      expect(slower.gain).toBeGreaterThanOrEqual(0);
      expect(faster.gain).toBeGreaterThanOrEqual(slower.gain);
      expect(faster.gain).toBeLessThanOrEqual(1);
      for (const { bandpassHz } of [rest, slower, faster]) {
        expect(bandpassHz).toBeGreaterThanOrEqual(400);
        expect(bandpassHz).toBeLessThanOrEqual(6000);
      }
    }));
  });
});

describe("mix", () => {
  it("maps the eight steps quadratically and mutes each step to zero", () => {
    for (let step = 0; step <= 7; step++) {
      expect(mixGain(step)).toBeCloseTo(step ** 2 / 49);
      expect(mixGain(step, true)).toBe(0);
    }
  });

  it("keeps the master silent before the first gesture, including when muted", async () => {
    const engine = new AudioEngine();
    expect(engine.getDebugState()).toEqual({ state: "locked", masterGain: 0 });
    engine.setMute(true);
    expect(engine.getDebugState().masterGain).toBe(0);
    await engine.dispose();
    expect(engine.getDebugState()).toEqual({ state: "closed", masterGain: 0 });
  });
});
