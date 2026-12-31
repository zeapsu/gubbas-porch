import { expect, test } from "@playwright/test";

test.describe("Gubba's Porch — 3D 8-bit Zen Garden E2E", () => {
  test("smoke: loads under /gubbas-porch/, WebGL2 active, all 30 real Blender GLBs loaded, zero console/request errors", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
    });
    page.on("requestfailed", (req) => errors.push(`requestfailed: ${req.url()}`));

    await page.goto("?test=1");
    await page.waitForFunction(() => Boolean(window.__rakeMe));

    const info = await page.evaluate(() => {
      const api = window.__rakeMe!;
      return {
        failed: api.failedModels(),
        standIns: api.standInModels(),
        drawCalls: api.drawCalls(),
        fb: api.fbSize(),
        frameHash: api.frameHash(),
      };
    });

    expect(errors).toEqual([]);
    expect(info.failed).toEqual([]);
    expect(info.standIns).toEqual([]);
    expect(info.drawCalls).toBeLessThanOrEqual(60);
    expect(info.fb.cssW).toBe(info.fb.fbW * info.fb.scale);
    expect(info.fb.cssH).toBe(info.fb.fbH * info.fb.scale);
    expect(info.frameHash).not.toBe(0);
  });

  test("pixel rules: paletteViolations() === 0 across all moods, all 3 Gubba variants, cameras, densities & Settings tabs", async ({
    page,
  }) => {
    await page.goto("?test=1");
    await page.waitForFunction(() => Boolean(window.__rakeMe));
    await page.locator("#title-card").click();

    for (const mood of ["morning", "afternoon", "dusk", "moonlit"] as const) {
      await page.evaluate((m) => window.__rakeMe!.setMood(m), mood);
      expect(await page.evaluate(() => window.__rakeMe!.paletteViolations()), `mood=${mood}`).toBe(0);
    }

    await page.evaluate(() => window.__rakeMe!.setMood("afternoon"));
    for (const variant of ["moss", "kasa", "lantern"] as const) {
      await page.evaluate((gv) => window.__rakeMe!.setGubbaVariant(gv), variant);
      expect(await page.evaluate(() => window.__rakeMe!.paletteViolations()), `gubba=${variant}`).toBe(0);
    }

    for (const cam of ["cozy", "topdown", "porch"] as const) {
      await page.evaluate((c) => window.__rakeMe!.setCamera(c), cam);
      expect(await page.evaluate(() => window.__rakeMe!.paletteViolations()), `camera=${cam}`).toBe(0);
    }

    for (const d of ["crisp", "chunky"] as const) {
      await page.evaluate((den) => window.__rakeMe!.setDensity(den), d);
      const { v, fb } = await page.evaluate(() => ({
        v: window.__rakeMe!.paletteViolations(),
        fb: window.__rakeMe!.fbSize(),
      }));
      expect(v, `density=${d}`).toBe(0);
      expect(fb.cssW).toBe(fb.fbW * fb.scale);
      expect(fb.cssH).toBe(fb.fbH * fb.scale);
    }

    for (const tab of ["look", "garden", "sound", "presets"] as const) {
      await page.evaluate((t) => window.__rakeMe!.openPanel("settings", t), tab);
      expect(await page.evaluate(() => window.__rakeMe!.paletteViolations()), `tab=${tab}`).toBe(0);
    }
  });

  test("settings tab swaps Gubba variants (Moss/Kasa/Lantern) and Mood (Auto/manual) live and persists across reload", async ({
    page,
  }) => {
    await page.goto("?test=1");
    await page.waitForFunction(() => Boolean(window.__rakeMe));
    await page.locator("#title-card").click();

    await page.evaluate(() => window.__rakeMe!.openPanel("settings", "look"));

    const kasa = await page.evaluate(() => {
      const api = window.__rakeMe!;
      const hit = api.overlayHits().find(
        (h) => h.action.type === "settings" && h.action.patch.gubbaVariant === "kasa",
      );
      if (!hit) return null;
      api.clickOverlay(hit.x + hit.w / 2, hit.y + hit.h / 2);
      return api.state().settings.gubbaVariant;
    });
    expect(kasa).toBe("kasa");

    const dusk = await page.evaluate(() => {
      const api = window.__rakeMe!;
      const hit = api.overlayHits().find(
        (h) => h.action.type === "settings" && h.action.patch.moodSetting === "dusk",
      );
      if (!hit) return null;
      api.clickOverlay(hit.x + hit.w / 2, hit.y + hit.h / 2);
      return { moodSetting: api.state().settings.moodSetting, mood: api.state().mood };
    });
    expect(dusk).toEqual({ moodSetting: "dusk", mood: "dusk" });

    // Verify persistence across reload
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__rakeMe));
    const persisted = await page.evaluate(() => ({
      variant: window.__rakeMe!.state().settings.gubbaVariant,
      moodSetting: window.__rakeMe!.state().settings.moodSetting,
      mood: window.__rakeMe!.state().mood,
    }));
    expect(persisted).toEqual({ variant: "kasa", moodSetting: "dusk", mood: "dusk" });

    // Switch back to Auto mood and Lantern variant
    await page.locator("#title-card").click();
    await page.evaluate(() => window.__rakeMe!.openPanel("settings", "look"));
    const swapped = await page.evaluate(() => {
      const api = window.__rakeMe!;
      const autoHit = api.overlayHits().find(
        (h) => h.action.type === "settings" && h.action.patch.moodSetting === "auto",
      );
      if (autoHit) api.clickOverlay(autoHit.x + autoHit.w / 2, autoHit.y + autoHit.h / 2);
      const lanternHit = api.overlayHits().find(
        (h) => h.action.type === "settings" && h.action.patch.gubbaVariant === "lantern",
      );
      if (lanternHit) api.clickOverlay(lanternHit.x + lanternHit.w / 2, lanternHit.y + lanternHit.h / 2);
      return {
        moodSetting: api.state().settings.moodSetting,
        variant: api.state().settings.gubbaVariant,
      };
    });
    expect(swapped).toEqual({ moodSetting: "auto", variant: "lantern" });
  });

  test("portrait phone (390x844): the turn-sideways prompt covers the garden; turned to 844x390 all 4 Settings tabs are onscreen in Crisp and Chunky", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("?test=1");
    await page.waitForFunction(() => Boolean(window.__rakeMe));

    // Upright, the garden waits behind the prompt (DESIGN.md D8); tests/e2e/viewports.spec.ts covers it in depth
    await expect(page.locator("#rotate-prompt")).toBeVisible();
    expect(await page.evaluate(() => window.__rakeMe!.state().rotateBlocked)).toBe(true);

    const tabsOnscreen = async (density: "crisp" | "chunky") => {
      await page.evaluate((d) => {
        window.__rakeMe!.setDensity(d);
        window.__rakeMe!.openPanel("settings", "look");
      }, density);
      return page.evaluate(() => {
        const api = window.__rakeMe!;
        const { fbW, fbH } = api.fbSize();
        const tabs = api.overlayHits().filter((h) => h.action.type === "tab");
        return {
          count: tabs.length,
          allOnscreen: tabs.every((t) => t.x >= 0 && t.y >= 0 && t.x + t.w <= fbW && t.y + t.h <= fbH),
        };
      });
    };

    // The overlay behind the prompt still lays out inside the framebuffer
    for (const density of ["crisp", "chunky"] as const) {
      expect(await tabsOnscreen(density), `upright density=${density}`).toEqual({ count: 4, allOnscreen: true });
    }

    // Turned sideways the prompt leaves and the garden plays
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator("#rotate-prompt")).toBeHidden();
    await page.locator("#title-card").click();
    for (const density of ["crisp", "chunky"] as const) {
      expect(await tabsOnscreen(density), `landscape density=${density}`).toEqual({ count: 4, allOnscreen: true });
    }
  });

  test("music: one of the mood's tunes loads after the first gesture, a mood change loads one of the next, and all eight decode at a sane level", async ({
    page,
  }) => {
    const loaded: string[] = [];
    page.on("response", (response) => {
      const track = /assets\/music\/(\w+)-[12]\.mp3$/.exec(response.url())?.[1];
      if (track) loaded.push(`${track} ${response.status()}`);
    });
    await page.goto("?test=1");
    await page.waitForFunction(() => Boolean(window.__rakeMe));
    await page.evaluate(() => window.__rakeMe!.setMood("morning"));
    expect(loaded).toEqual([]);

    await page.locator("#title-card").click();
    await expect.poll(() => loaded).toEqual(["morning 200"]);
    await page.evaluate(() => window.__rakeMe!.setMood("moonlit"));
    await expect.poll(() => loaded).toEqual(["morning 200", "moonlit 200"]);

    const tracks = await page.evaluate(async () => {
      const context = new OfflineAudioContext(1, 1, 48000);
      return Promise.all(["morning", "afternoon", "dusk", "moonlit"].flatMap((mood) => [`${mood}-1`, `${mood}-2`]).map(async (track) => {
        const response = await fetch(`assets/music/${track}.mp3`);
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        let peak = 0;
        let energy = 0;
        for (const sample of buffer.getChannelData(0)) {
          peak = Math.max(peak, Math.abs(sample));
          energy += sample * sample;
        }
        return { track, seconds: buffer.duration, peak, rms: Math.sqrt(energy / buffer.length) };
      }));
    });
    for (const { track, seconds, peak, rms } of tracks) {
      expect(seconds, track).toBeGreaterThan(40);
      expect(peak, track).toBeLessThan(1);
      expect(rms, track).toBeGreaterThan(0.02);
      expect(rms, track).toBeLessThan(0.2);
    }
  });

  test("real pointer raking, camera freeze during stroke, deck orbit, Wall of Rakes click, stones move/remove, Watch Gubba Rake, audio & accessibility", async ({
    page,
  }) => {
    await page.goto("?test=1");
    await page.waitForFunction(() => Boolean(window.__rakeMe));

    // Audio locked before gesture
    expect((await page.evaluate(() => window.__rakeMe!.audio)).state).toBe("locked");

    // Click title card to unlock audio
    await page.locator("#title-card").click();
    await page.waitForTimeout(120);
    expect((await page.evaluate(() => window.__rakeMe!.audio)).state).toBe("running");

    // Mute sets masterGain to 0 after ramp
    await page.keyboard.press("m");
    await page.waitForTimeout(200);
    expect((await page.evaluate(() => window.__rakeMe!.audio)).masterGain).toBeLessThan(0.001);
    await page.keyboard.press("m");

    // Start an in-flight camera preset ease, then press down on sand: camera damping MUST freeze while raking!
    const box = (await page.locator("#garden-canvas").boundingBox())!;
    const hashBefore = await page.evaluate(() => window.__rakeMe!.sandHash());

    await page.keyboard.press("c"); // queues camera transition toward topdown
    await page.evaluate(() => window.__rakeMe!.advance(50)); // partial ease in progress
    const camAtDown = await page.evaluate(() => window.__rakeMe!.state().camera);

    await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.52);
    await page.mouse.down();
    await page.evaluate(() => window.__rakeMe!.advance(300)); // would keep easing if freeze were broken!
    await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.56, { steps: 6 });
    const camMidDrag = await page.evaluate(() => window.__rakeMe!.state().camera);
    expect(camMidDrag.az).toBeCloseTo(camAtDown.az, 5);
    expect(camMidDrag.el).toBeCloseTo(camAtDown.el, 5);
    await page.mouse.up();
    await page.evaluate(() => window.__rakeMe!.setCamera("cozy"));
    const camBefore = await page.evaluate(() => window.__rakeMe!.state().camera);

    const hashAfterDrag = await page.evaluate(() => window.__rakeMe!.sandHash());
    expect(hashAfterDrag).not.toBe(hashBefore);

    // Undo restores exact pre-drag hash; redo reapplies
    expect(await page.evaluate(() => { window.__rakeMe!.undo(); return window.__rakeMe!.sandHash(); })).toBe(hashBefore);
    expect(await page.evaluate(() => { window.__rakeMe!.redo(); return window.__rakeMe!.sandHash(); })).toBe(hashAfterDrag);

    // Real pointer drag on the sky/deck orbits camera
    await page.mouse.move(box.x + box.width * 0.92, box.y + box.height * 0.12);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.80, box.y + box.height * 0.16, { steps: 4 });
    await page.mouse.up();
    await page.evaluate(() => window.__rakeMe!.advance(600));
    const camOrbited = await page.evaluate(() => window.__rakeMe!.state().camera);
    expect(Math.abs(camOrbited.az - camBefore.az)).toBeGreaterThan(0.05);

    // Reset camera to cozy and click a hanging rake on the Wall of Rakes via real canvas click
    await page.evaluate(() => window.__rakeMe!.setCamera("cozy"));
    const tetsuClient = await page.evaluate(() => {
      const api = window.__rakeMe!;
      const { fbW, fbH } = api.fbSize();
      const rect = document.getElementById("garden-canvas")!.getBoundingClientRect();
      for (let y = 10; y < fbH * 0.45; y += 2) {
        for (let x = 10; x < fbW - 10; x += 2) {
          const p = api.pick(x, y);
          if (p.kind === "rake" && p.id === "tetsu") {
            return { cx: rect.left + (x / fbW) * rect.width, cy: rect.top + (y / fbH) * rect.height };
          }
        }
      }
      return null;
    });
    expect(tetsuClient).not.toBeNull();
    await page.mouse.click(tetsuClient!.cx, tetsuClient!.cy);
    expect(await page.evaluate(() => window.__rakeMe!.state().settings.rake)).toBe("tetsu");

    // Place a stone, drag it on canvas to move it, then drag it off-bed to remove it
    const count0 = await page.evaluate(() => window.__rakeMe!.state().elementCount);
    expect(await page.evaluate(() => window.__rakeMe!.placeElement("stone_s", 96, 56))).toBe(true);
    const addedBefore = await page.evaluate(() => window.__rakeMe!.state().elements.at(-1)!);
    const stoneClient = await page.evaluate((targetId) => {
      const api = window.__rakeMe!;
      const { fbW, fbH } = api.fbSize();
      const rect = document.getElementById("garden-canvas")!.getBoundingClientRect();
      let sx = 0;
      let sy = 0;
      let n = 0;
      for (let y = Math.floor(fbH * 0.3); y < Math.floor(fbH * 0.85); y += 1) {
        for (let x = Math.floor(fbW * 0.2); x < Math.floor(fbW * 0.8); x += 1) {
          const p = api.pick(x, y);
          if (p.kind === "element" && p.id === targetId) {
            sx += x + 0.5;
            sy += y + 0.5;
            n++;
          }
        }
      }
      if (n === 0) return null;
      return { cx: rect.left + (sx / n / fbW) * rect.width, cy: rect.top + (sy / n / fbH) * rect.height };
    }, addedBefore.id);
    expect(stoneClient).not.toBeNull();
    await page.mouse.move(stoneClient!.cx, stoneClient!.cy);
    await page.mouse.down();
    await page.mouse.move(stoneClient!.cx + 55, stoneClient!.cy + 12, { steps: 4 });
    await page.mouse.up();
    await page.evaluate(() => window.__rakeMe!.advance(50));
    const movedStone = await page.evaluate((id) => window.__rakeMe!.state().elements.find((e) => e.id === id)!, addedBefore.id);
    expect(movedStone.x).not.toBe(addedBefore.x);
    const movedClient = await page.evaluate((targetId) => {
      const api = window.__rakeMe!;
      const { fbW, fbH } = api.fbSize();
      const rect = document.getElementById("garden-canvas")!.getBoundingClientRect();
      let sx = 0;
      let sy = 0;
      let n = 0;
      for (let y = Math.floor(fbH * 0.3); y < Math.floor(fbH * 0.85); y += 1) {
        for (let x = Math.floor(fbW * 0.2); x < Math.floor(fbW * 0.8); x += 1) {
          const p = api.pick(x, y);
          if (p.kind === "element" && p.id === targetId) {
            sx += x + 0.5;
            sy += y + 0.5;
            n++;
          }
        }
      }
      if (n === 0) return null;
      return { cx: rect.left + (sx / n / fbW) * rect.width, cy: rect.top + (sy / n / fbH) * rect.height };
    }, addedBefore.id);
    expect(movedClient).not.toBeNull();
    await page.mouse.move(movedClient!.cx, movedClient!.cy);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.92, box.y + box.height * 0.85, { steps: 4 });
    await page.mouse.up();
    await page.evaluate(() => window.__rakeMe!.advance(50));
    expect(await page.evaluate(() => window.__rakeMe!.state().elementCount)).toBe(count0);

    // Verify collision-free stone ID generation across undo + reload + place
    expect(await page.evaluate(() => window.__rakeMe!.placeElement("stone_s", 80, 40))).toBe(true);
    await page.evaluate(() => window.__rakeMe!.undo());
    expect(await page.evaluate(() => window.__rakeMe!.placeElement("stone_s", 84, 44))).toBe(true);
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__rakeMe));
    await page.locator("#title-card").click();
    expect(await page.evaluate(() => window.__rakeMe!.placeElement("stone_s", 90, 48))).toBe(true);
    expect(await page.evaluate(() => window.__rakeMe!.state().elementCount)).toBe(count0 + 2);

    // Verify accessible keyboard stone placement (focus Basket button -> Enter -> ArrowRight -> Enter)
    const beforeKbCount = await page.evaluate(() => window.__rakeMe!.state().elementCount);
    await page.locator('#sr-controls button[data-control="basket-pin"]').focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    expect(await page.evaluate(() => window.__rakeMe!.state().elementCount)).toBe(beforeKbCount + 1);

    // Watch Gubba rake on three_islands matches exact golden hash 0x5759828d and single Undo restores prior garden
    const beforeWatchHash = await page.evaluate(() => window.__rakeMe!.sandHash());
    const undoBeforeWatch = await page.evaluate(() => window.__rakeMe!.state().undoCount);
    const watched = await page.evaluate(() => {
      const api = window.__rakeMe!;
      api.setFlow(false);
      api.setWatchGubbaRake(true);
      api.loadPreset("three_islands");
      // Gubba gets up and builds it: stones first, then the sand, then back to his cushion
      const started = api.auto().working && api.auto().target === "three_islands";
      for (let t = 0; t < 900_000 && api.auto().working; t += 500) api.advance(500);
      return { started, after: api.auto() };
    });
    expect(watched.started).toBe(true);
    expect(watched.after.working).toBe(false);
    expect(watched.after.seated).toBe(true);
    expect(watched.after.mode).toBe(false);
    expect(watched.after.lastSealDiffCells).toBeLessThanOrEqual(64);
    expect(await page.evaluate(() => window.__rakeMe!.sandHash())).toBe(0x5759828d);
    expect(await page.evaluate(() => window.__rakeMe!.state().elementCount)).toBe(3);
    expect(await page.evaluate(() => window.__rakeMe!.state().undoCount)).toBe(undoBeforeWatch + 1);
    await page.evaluate(() => window.__rakeMe!.undo());
    expect(await page.evaluate(() => window.__rakeMe!.sandHash())).toBe(beforeWatchHash);

    // Export PNG matches framebuffer * scale
    const exp = await page.evaluate(async () => {
      const fb = window.__rakeMe!.fbSize();
      const png = await window.__rakeMe!.exportPng(4, true);
      return { fb, png };
    });
    expect(exp.png.width).toBe(exp.fb.fbW * 4);
    expect(exp.png.height).toBe(exp.fb.fbH * 4);

    // Accessible DOM mirror covers rakes, HUD, Settings, Basket items, Watch toggle & 4 mix channels
    const srButtons = await page.locator("#sr-controls button").count();
    expect(srButtons).toBeGreaterThanOrEqual(45);
    expect(((await page.locator("#sr-live").textContent()) ?? "").trim().length).toBeGreaterThan(0);
  });

  test("visual parity snapshots: Afternoon Cozy Moss, Dusk Porch Lantern, Moonlit Settings Kasa", async ({
    page,
  }) => {
    await page.goto("?test=1");
    await page.waitForFunction(() => Boolean(window.__rakeMe));
    await page.locator("#title-card").click();

    await page.evaluate(() => {
      const api = window.__rakeMe!;
      api.loadPreset("three_islands");
      api.setGubbaVariant("moss");
      api.setMood("afternoon");
      api.setCamera("cozy");
      api.setDensity("crisp");
    });
    const hash1 = await page.evaluate(() => window.__rakeMe!.frameHash());
    await page.screenshot({ path: "test-results/verify-cozy-afternoon-moss.png" });
    await page.evaluate(() => window.__rakeMe!.advance(0));
    const hash2 = await page.evaluate(() => window.__rakeMe!.frameHash());
    expect(hash1).not.toBe(0);
    expect(hash2).toBe(hash1);

    await page.evaluate(() => {
      const api = window.__rakeMe!;
      api.setGubbaVariant("lantern");
      api.setMood("dusk");
      api.setCamera("porch");
    });
    const hashDusk = await page.evaluate(() => window.__rakeMe!.frameHash());
    expect(hashDusk).not.toBe(hash1);
    await page.screenshot({ path: "test-results/verify-porch-dusk-lantern.png" });

    await page.evaluate(() => {
      const api = window.__rakeMe!;
      api.setGubbaVariant("kasa");
      api.setMood("moonlit");
      api.setCamera("cozy");
      api.openPanel("settings", "look");
    });
    const hashMoon = await page.evaluate(() => window.__rakeMe!.frameHash());
    expect(hashMoon).not.toBe(hashDusk);
    await page.screenshot({ path: "test-results/verify-settings-moonlit-kasa.png" });

    expect(await page.evaluate(() => window.__rakeMe!.paletteViolations())).toBe(0);
  });

  test("put away rake: empty pegs, Escape, digit toggle, Settings button & DOM mirror prevent raking while hands are free", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto("?test=1");
    await page.waitForFunction(() => Boolean(window.__rakeMe));
    await page.locator("#title-card").click();
    await page.evaluate(() => {
      const api = window.__rakeMe!;
      api.loadPreset("still_sand");
      api.setCamera("cozy");
      api.advance(5000);
    });

    // Starts with Sugi held (so only 9 rakes hang on the wall).
    expect(await page.evaluate(() => window.__rakeMe!.state().settings.rake)).toBe("sugi");
    expect(await page.evaluate(() => Boolean(window.__rakeMe!.pickBounds()["rake:sugi"]))).toBe(false);

    // 1. Clicking Sugi's empty pegs on the Wall of Rakes puts Sugi away.
    const sugiPegClient = await page.evaluate(() => {
      const api = window.__rakeMe!;
      const p = api.project(-98.8, 42, -65.4)!;
      const { fbW, fbH } = api.fbSize();
      const rect = document.getElementById("garden-canvas")!.getBoundingClientRect();
      return { cx: rect.left + (p.x / fbW) * rect.width, cy: rect.top + (p.y / fbH) * rect.height };
    });
    await page.mouse.move(sugiPegClient.cx, sugiPegClient.cy);
    await page.evaluate(() => window.__rakeMe!.advance(16));
    expect(await page.evaluate(() => window.__rakeMe!.state().speech)).toBe("Put Sugi away");

    await page.mouse.click(sugiPegClient.cx, sugiPegClient.cy);
    await page.evaluate(() => window.__rakeMe!.advance(600));
    const afterPegClick = await page.evaluate(() => ({
      rake: window.__rakeMe!.state().settings.rake,
      speech: window.__rakeMe!.state().speech,
      sugiOnWall: Boolean(window.__rakeMe!.pickBounds()["rake:sugi"]),
      violations: window.__rakeMe!.paletteViolations(),
      live: (document.getElementById("sr-live")?.textContent ?? "").trim(),
      nonePressed: document.querySelector('#sr-controls button[data-control="rake-none"]')?.getAttribute("aria-pressed"),
      sugiPressed: document.querySelector('#sr-controls button[data-control="rake-sugi"]')?.getAttribute("aria-pressed"),
    }));
    expect(afterPegClick.rake).toBeNull();
    expect(afterPegClick.speech).toBe("Sugi put away");
    expect(afterPegClick.sugiOnWall).toBe(true);
    expect(afterPegClick.violations).toBe(0);
    expect(afterPegClick.live).toContain("No rake selected");
    expect(afterPegClick.nonePressed).toBe("true");
    expect(afterPegClick.sugiPressed).toBe("false");

    // 2. While rake is put away, clicking and dragging on the sand MUST NOT rake (nor keyboard Enter/Arrows).
    const box = (await page.locator("#garden-canvas").boundingBox())!;
    const hashBefore = await page.evaluate(() => window.__rakeMe!.sandHash());
    const undoBefore = await page.evaluate(() => window.__rakeMe!.state().undoCount);

    await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.56);
    await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.56);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.58, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.press("Enter");
    expect((await page.locator("#sr-live").textContent())?.trim()).toBe("No rake selected.");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await page.evaluate(() => window.__rakeMe!.advance(200));

    expect(await page.evaluate(() => window.__rakeMe!.sandHash())).toBe(hashBefore);
    expect(await page.evaluate(() => window.__rakeMe!.state().undoCount)).toBe(undoBefore);

    // Tapping Gubba with no rake held still speaks cleanly.
    const gubbaPt = await page.evaluate(() => {
      const api = window.__rakeMe!;
      const b = api.pickBounds().gubba!;
      const { fbW, fbH } = api.fbSize();
      const rect = document.getElementById("garden-canvas")!.getBoundingClientRect();
      for (let y = b.minY; y <= b.maxY; y += 2) {
        for (let x = b.minX; x <= b.maxX; x += 2) {
          if (api.pick(x, y).kind === "gubba") {
            return { cx: rect.left + (x / fbW) * rect.width, cy: rect.top + (y / fbH) * rect.height };
          }
        }
      }
      return null;
    });
    expect(gubbaPt).not.toBeNull();
    await page.mouse.click(gubbaPt!.cx, gubbaPt!.cy);
    await page.evaluate(() => window.__rakeMe!.advance(16));
    expect(((await page.evaluate(() => window.__rakeMe!.state().speech)) ?? "").length).toBeGreaterThan(0);

    // 3. Put-away state persists across reload.
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__rakeMe));
    await page.locator("#title-card").click();
    expect(await page.evaluate(() => window.__rakeMe!.state().settings.rake)).toBeNull();

    // 4. Re-selecting a rake works and resumes raking; pressing the same digit toggles it back off.
    await page.keyboard.press("6");
    expect(await page.evaluate(() => window.__rakeMe!.state().settings.rake)).toBe("tetsu");
    await page.evaluate(() => window.__rakeMe!.setCamera("cozy"));
    const hashBeforeRake = await page.evaluate(() => window.__rakeMe!.sandHash());
    await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.56);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.56, { steps: 6 });
    await page.mouse.up();
    expect(await page.evaluate(() => window.__rakeMe!.sandHash())).not.toBe(hashBeforeRake);

    // Toggle off via pressing 6 again.
    await page.keyboard.press("6");
    expect(await page.evaluate(() => window.__rakeMe!.state().settings.rake)).toBeNull();

    // 5. Escape closes an open panel first, then puts the held rake away, then opens Settings when hands are free.
    await page.keyboard.press("1");
    expect(await page.evaluate(() => window.__rakeMe!.state().settings.rake)).toBe("sugi");
    await page.evaluate(() => window.__rakeMe!.openPanel("settings", "garden"));
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => ({ panel: window.__rakeMe!.state().panel, rake: window.__rakeMe!.state().settings.rake }))).toEqual({
      panel: "none",
      rake: "sugi",
    });
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => ({ panel: window.__rakeMe!.state().panel, rake: window.__rakeMe!.state().settings.rake }))).toEqual({
      panel: "none",
      rake: null,
    });
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => window.__rakeMe!.state().panel)).toBe("settings");
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => window.__rakeMe!.state().panel)).toBe("none");

    // 6. Settings -> Garden "Put away" chip puts the rake away cleanly.
    await page.keyboard.press("1");
    expect(await page.evaluate(() => window.__rakeMe!.state().settings.rake)).toBe("sugi");
    await page.evaluate(() => window.__rakeMe!.openPanel("settings", "garden"));
    const afterSettingsBtn = await page.evaluate(() => {
      const api = window.__rakeMe!;
      const hit = api.overlayHits().find((h) => h.action.type === "put_away");
      if (!hit) return null;
      api.clickOverlay(hit.x + hit.w / 2, hit.y + hit.h / 2);
      return { rake: api.state().settings.rake, violations: api.paletteViolations() };
    });
    expect(afterSettingsBtn).toEqual({ rake: null, violations: 0 });

    // 7. DOM mirror button also puts the rake away (keyboard activation on the visually hidden control).
    await page.keyboard.press("2");
    expect(await page.evaluate(() => window.__rakeMe!.state().settings.rake)).toBe("onami");
    await page.locator('#sr-controls button[data-control="rake-none"]').focus();
    await page.keyboard.press("Enter");
    expect(await page.evaluate(() => window.__rakeMe!.state().settings.rake)).toBeNull();

    // 8. Pressing Escape mid-stroke commits the partial stroke as one undo entry and puts the rake away.
    await page.keyboard.press("1");
    await page.evaluate(() => window.__rakeMe!.setCamera("cozy"));
    const undoBeforeMidEsc = await page.evaluate(() => window.__rakeMe!.state().undoCount);
    const hashBeforeMidEsc = await page.evaluate(() => window.__rakeMe!.sandHash());
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.56);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.56, { steps: 4 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await page.evaluate(() => window.__rakeMe!.advance(50));
    expect(await page.evaluate(() => window.__rakeMe!.state().settings.rake)).toBeNull();
    expect(await page.evaluate(() => window.__rakeMe!.sandHash())).not.toBe(hashBeforeMidEsc);
    expect(await page.evaluate(() => window.__rakeMe!.state().undoCount)).toBe(undoBeforeMidEsc + 1);

    // 9. Putting the rake away while Gubba mode is running leaves Gubba mode active.
    await page.keyboard.press("1");
    await page.evaluate(() => {
      window.__rakeMe!.setGubbaMode(true);
      window.__rakeMe!.advance(1000);
      window.__rakeMe!.openPanel("settings", "garden");
    });
    const duringGubba = await page.evaluate(() => {
      const api = window.__rakeMe!;
      const hit = api.overlayHits().find((h) => h.action.type === "put_away");
      if (hit) api.clickOverlay(hit.x + hit.w / 2, hit.y + hit.h / 2);
      return { rake: api.state().settings.rake, mode: api.auto().mode, working: api.auto().working };
    });
    expect(duringGubba).toEqual({ rake: null, mode: true, working: true });
    await page.evaluate(() => window.__rakeMe!.setGubbaMode(false));

    expect(errors).toEqual([]);
  });
});
