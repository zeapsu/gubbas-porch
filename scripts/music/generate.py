"""Render the music with OpenMusic's YuE2-3B MLX model on an Apple Silicon Mac.

    cd <openmusic>/services/yue2-worker
    .venv/bin/python <this file> OUT_DIR [TUNE ...]

The tunes are original: two per mood, each a theme, its answer (inverted, late, slowed or backwards) and half of
each. The model performs these scores; the vocal line rests throughout, so nothing is sung.

Each WAV was then set to -20 LUFS, faded out over its last 2.5 s and encoded to 32 kHz, 96 kbps MP3 with ffmpeg.
dusk-2 was first cut at 50 s, because the model adds a boom after the tune ends. Listen to every new render: the
model can add drums or voices, or stop early, and another seed usually fixes it.
"""
import sys
import time
from pathlib import Path

LYRICS = "[Intro]\n[Instrumental]\n[Outro]"
STYLE = ("Instrumental, no vocals, 8-bit chiptune, NES game soundtrack, soft square wave lead, triangle wave bass, "
         "slow, sparse, minimal, quiet, calm, lullaby, zen garden, no drums")
# Every key contains its mood's wind-chime scale.
MOODS = {
    "morning": dict(key="D", bpm=56, chords="D Bm7 G D"),
    "afternoon": dict(key="G", bpm=63, chords="G Em7 Cmaj7 G"),
    "dusk": dict(key="C", bpm=54, chords="Am Fmaj7 Em7 Am"),
    "moonlit": dict(key="C", bpm=48, chords="Em Fmaj7 Am Em"),
}
# One line each for the theme, the answer and the last verse, then the closing note; 16 sixteenths to a bar. Long
# notes are held, not followed by rests, which make the model skip ahead. moonlit-1 is written at double tempo with
# notes twice as long: it sounds the same, but the model stops early otherwise.
TUNES = {
    "morning-1": dict(seed=1, verses="""
        A8B4d4-|d16|e4d4B8|A16
        d8B4A4-|A16|G4A4B8|d16
        A8B4d4-|d16|G4A4B8|d16""", end="d16"),
    "morning-2": dict(seed=2, verses="""
        d12e4|a8g8-|g4e4d8|A16
        A12G4|D8E8-|E4G4A8|d16
        d12e4|a8g8-|g4G4A8|d16""", end="d16"),
    "afternoon-1": dict(seed=2, verses="""
        G4A4d8|c6A2G8|e4A4d8|G16
        z16|G4A4d8|c6A2G8|e4A4d8
        G4A4d8|c6A2G8|c6A2G8|e4A4d8""", end="G16"),
    "afternoon-2": dict(seed=1, verses="""
        d6A2G8|A4c4e8|d4c4G8|d16
        z16|d6A2G8|A4c4e8|d4c4G8
        d6A2G8|A4c4e8|A4c4e8|d4c4G8""", end="G16"),
    "dusk-1": dict(seed=1, verses="""
        e8c4B4|A8E8|F4A4B8|A16
        e16|c8B8|A16|E16
        e8c4B4|A8E8|A16|E16""", end="A16"),
    "dusk-2": dict(seed=1, verses="""
        A4c4e8|B8E8|e8A4B4|A16
        A8c8|e16|B16|E16
        A4c4e8|B8E8|B16|E16""", end="A16"),
    "moonlit-1": dict(seed=2, stretch=2, verses="""
        E16-|E16|F8A8-|A8B8|E8c8-|c8A8|B16-|B16
        z8B8-|B16|A8c8-|c8E8|B8A8-|A8F8-|F8E8-|E16
        E16-|E16|F8A8-|A8B8|B8A8-|A8F8-|F8E8-|E16""", end="E16-|E16"),
    "moonlit-2": dict(seed=1, verses="""
        B8c4A4|E16-|E4c4B4A4|F4E12
        E12F4|A4B4c8-|c4E12|A4c4B8
        B8c4A4|E16-|E4E12|A4c4B8""", end="E16"),
}


def score(name):
    """Return the ABC score in YuE2's two-voice layout, and its length in seconds."""
    tune, mood = TUNES[name], MOODS[name.split("-")[0]]
    stretch = tune.get("stretch", 1)
    bpm = mood["bpm"] * stretch
    chords = [chord for chord in mood["chords"].split() for _ in range(stretch)]
    # A "chorus" or "bridge" label makes the model bring in a drum kit and sub-bass.
    sections = [("intro", "|".join(["z16"] * stretch)), *(("verse", verse) for verse in tune["verses"].split()),
                ("outro", tune["end"])]
    abc = (f"X:1\nT:\nM:4/4\nL:1/16\nQ:1/4={bpm}\nV: Vocal clef=treble name=\"Vocal Melody\" snm=\"Vocal\"\n"
           f"V: Ins clef=treble name=\"Ins Melody\" snm=\"Inst.\"\nK:{mood['key']}\n")
    count = 0
    for label, notes in sections:
        bars = notes.split("|")
        count += len(bars)
        abc += f"% {label}\n"
        for i in range(0, len(bars), 4):
            group = bars[i:i + 4]
            abc += "V: Vocal\n" + "".join(f'"{chord}"z16|' for chord in chords[i:i + len(group)])
            abc += "\nV: Ins\n" + "|".join(group) + "|\n"
    return abc, count * 4 * 60 / bpm


def main():
    import mlx.core as mx

    model = next(Path.home().glob(".cache/openmusic/YuE2-3B-MLX/ahmadw*"))
    sys.path.insert(0, str(model))
    from generate import Sampling, Yue2Pipeline, write_wav

    out, names = Path(sys.argv[1]), sys.argv[2:] or list(TUNES)
    out.mkdir(parents=True, exist_ok=True)
    pipe = Yue2Pipeline(model / "8bit", log=lambda line: print(line, flush=True))
    for name in names:
        start = time.time()
        abc, seconds = score(name)
        cap = Sampling(**{**pipe.semantic_sampling.__dict__, "max_tokens": int((seconds + 8) * 25)})
        audio, _ = pipe(STYLE, LYRICS, cot="full", seed=TUNES[name]["seed"], abc=abc, semantic_sampling=cap)
        write_wav(out / f"{name}.wav", audio)
        print(f"== done {name}: {audio.shape[0] / 48000:.1f}s of {seconds:.0f}s, took {time.time() - start:.0f}s", flush=True)
        mx.clear_cache()


if __name__ == "__main__":
    main()
