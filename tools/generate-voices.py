#!/usr/bin/env python3
"""
Generate all diabolical German voice lines for Hexodus:
  - Drop taunts (100 x 2 = 200 files):
      client/public/voices/m/001.mp3 .. 100.mp3        (M1 – Der Höllenfürst, Onyx pushes Pearl off)
      client/public/voices/f/001.mp3 .. 100.mp3        (F1 – Herrin des Abgrunds, Pearl pushes Onyx off)
  - App-start greetings (50 x 2 = 100 files):
      client/public/voices/greet/m/001.mp3 .. 050.mp3  (M1)
      client/public/voices/greet/f/001.mp3 .. 050.mp3  (F1)
  - Game-end victory verdicts (25 Onyx + 25 Pearl = 50 files):
      client/public/voices/end/m/001.mp3 .. 025.mp3    (M1 – Onyx wins)
      client/public/voices/end/f/001.mp3 .. 025.mp3    (F1 – Pearl wins)

Run via:
  uvx --from edge-tts python3 tools/generate-voices.py
"""

import asyncio
import concurrent.futures
import os
import random
import struct
import subprocess
import sys
import wave
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
OUT_ROOT = ROOT / "client" / "public" / "voices"
WORK_DIR = ROOT / "temp" / "voice-build"
DRY_DIR = WORK_DIR / "dry"
TMP_DIR = WORK_DIR / "tmp"

SR = 48000

DROP_QUOTES: list[str] = [
    # --- 72 short & punchy sayings ---
    "Hinab in die Glut.",
    "Und wieder eine weniger.",
    "Die Tiefe nimmt, was ihr gehört.",
    "Ein schlechter Platz für den Rand.",
    "Geschmolzen. Vergessen.",
    "Oh, wie tragisch … für dich.",
    "Der Abgrund hat Hunger.",
    "Kein Halt mehr.",
    "Das Feuer dankt.",
    "Verschluckt von der Lava.",
    "Ein Opfer für die Tiefe.",
    "Zu nah am Abgrund.",
    "Die Schwerkraft kennt kein Erbarmen.",
    "Und tschüss.",
    "In Asche und Rauch.",
    "Noch ein Stein für das Feuer.",
    "Der Rand verzeiht nichts.",
    "Hinunter mit dir.",
    "Das war unvermeidlich.",
    "Die Glut verschlingt alles.",
    "Ein Schritt zu weit.",
    "Spürst du die Hitze?",
    "Verloren im Feuer.",
    "So endet Leichtsinn.",
    "Niemand hält diesen Fall auf.",
    "Schön anzusehen, oder?",
    "Die Lava vergisst keinen Stein.",
    "Dein Rand bröckelt.",
    "Kalt erwischt … und heiß beendet.",
    "Weg damit.",
    "Der Abgrund ruft schon nach der nächsten.",
    "Ein kurzes Vergnügen.",
    "Das Brett wird leerer.",
    "Ein sauberer Sturz.",
    "Direkt ins Verderben.",
    "Da war der Platz wohl zu Ende.",
    "Wieder ein Tribut an die Tiefe.",
    "Das Zischen klingt herrlich.",
    "Keine Rettung mehr.",
    "Wie bedauerlich. Wirklich.",
    "Der Basalt lässt dich fallen.",
    "Ein Stein weniger zwischen uns.",
    "In der Glut sind alle gleich.",
    "Zu schwach gehalten.",
    "Das Brett duldet keine Schwäche.",
    "Ein Funkenregen zum Abschied.",
    "Hinfort in die Flammen.",
    "Und wieder siegt die Tiefe.",
    "Deine Reihe hält nicht stand.",
    "Ein letztes Rollen … und weg.",
    "Die Hitze küsst den Stein.",
    "So leicht fällt man hier.",
    "Der Abgrund lächelt.",
    "Ein kleiner Schubser genügt.",
    "Die Schmelze hat entschieden.",
    "Kurz gezögert, tief gefallen.",
    "Ein schöner Klang beim Eintauchen.",
    "Schon wieder am falschen Ort.",
    "Der Rand gehört mir.",
    "Nichts bleibt für ewig auf dem Brett.",
    "Eine Kugel für die Ewigkeit.",
    "Der Fall war nur eine Frage der Zeit.",
    "Da hilft kein Festhalten.",
    "Willkommen in der Glut.",
    "Das Feuer nimmt dankend an.",
    "Wieder ein Loch in deiner Verteidigung.",
    "Glühendes Ende.",
    "Tief, heiß und endgültig.",
    "Das Brett stößt dich ab.",
    "Wie ein Stein im Feuersee.",
    "Schade … eigentlich nicht.",
    "Und die Lava steigt.",
    # --- 28 slightly longer sayings ---
    "Das war kein Ausrutscher. Das war eine Einladung in die Lava.",
    "Hörst du das Zischen? Wieder ein Stein, der nicht mehr zurückkommt.",
    "So nah am Rand zu stehen … mutig. Oder einfach unklug.",
    "Du dachtest wohl, deine Reihe hält. Der Abgrund sah das anders.",
    "Ein kurzer Moment der Stille … und dann verschluckt das Feuer alles.",
    "Wer die Mitte aufgibt, füttert die Tiefe. Danke für das Geschenk.",
    "Sieh nur, wie sie glüht, bevor sie verschwindet. Fast schon poetisch.",
    "Du stellst sie mir an den Rand … und erwartest Gnade?",
    "Eins nach dem anderen. Die Lava hat alle Zeit der Welt.",
    "Jeder Stein, der fällt, macht deine Stellung kleiner … und meine größer.",
    "Ein bisschen Druck an der richtigen Stelle … und die Tiefe erledigt den Rest.",
    "Am Rand lebt es sich gefährlich. Aber das merkst du gerade selbst.",
    "Der Stein wollte offenbar nach unten. Wer bin ich, ihn aufzuhalten?",
    "Ein winziger Fehler, ein langer Fall. So spielt man hier.",
    "Die Flammen da unten werden langsam ungeduldig. Gut, dass du nachlieferst.",
    "Schau genau hin. So sieht es aus, wenn eine Verteidigung schmilzt.",
    "Du klammerst dich an den Basalt … doch der Abgrund zieht stärker.",
    "Sechs genügen. Und wir kommen dem Ende wieder ein Stück näher.",
    "Es war ein schöner Stein. Jetzt ist er nur noch Rauch und Glut.",
    "Manchmal braucht es keinen großen Plan … nur einen offenen Rand.",
    "Hör auf das Brodeln in der Tiefe. Dort liegt jetzt dein letzter Zug.",
    "Zu viele Steine am Abgrund, zu wenig Halt. Das konnte nicht gut gehen.",
    "Ein sanfter Stoß, ein heißes Ende. Genau nach meinem Geschmack.",
    "Das Feuer da unten nimmt keine Gefangenen … und gibt nichts zurück.",
    "Erst wankt der Rand, dann bricht die Linie. Und dann gehört sie der Lava.",
    "Wenn du so weitermachst, ist der Abgrund bald voller als das Brett.",
    "Ein letzter Blick über die Kante … und dann nur noch Dunkelheit und Glut.",
    "Du kannst das Brett drehen, wie du willst. Der Abgrund bleibt überall derselbe.",
]

GREET_QUOTES: list[str] = [
    # --- 35 short & punchy greetings ---
    "Willkommen am Abgrund.",
    "Die Lava wartet schon.",
    "Zurück über dem Feuer.",
    "Der Basalt ruft nach dir.",
    "Bereit für den Fall?",
    "Die Glut ist noch heiß.",
    "Tritt näher an den Rand.",
    "Das Brett gehört wieder uns.",
    "Sechs Kugeln. Ein Abgrund.",
    "Schön, dass du dich wieder traust.",
    "Die Tiefe hat dich vermisst.",
    "Das Feuer brennt für dich.",
    "Zeit, jemanden hinabzustoßen.",
    "Alles steht bereit. Die Lava auch.",
    "Hörst du das Grollen unter dem Brett?",
    "Noch eine Partie über der Glut?",
    "Der Abgrund schläft nie.",
    "Lass die Steine rollen.",
    "Wer fällt heute zuerst?",
    "Dunkler Stein. Helle Perle. Ein Feuer.",
    "Das Spiel beginnt … und die Tiefe wartet.",
    "Mutig, wieder hierherzukommen.",
    "Die Schmelze ist heute besonders hungrig.",
    "Wähle deine Züge weise.",
    "Der Rand kennt keine Freunde.",
    "Tritt ein. Der Abgrund ist offen.",
    "Schon wieder Lust auf Feuer?",
    "Die Steine sind bereit. Bist du es auch?",
    "Sechs Opfer verlangt die Tiefe.",
    "Willkommen zurück in der Hitze.",
    "Der Basalt ist kalt. Die Lava nicht.",
    "Mal sehen, wer heute standhält.",
    "Das Brett erwacht.",
    "Ein falscher Zug genügt.",
    "Möge der Stärkere schieben.",
    # --- 15 slightly longer greetings ---
    "Willkommen bei Hexodus. Bleib in der Mitte … oder lerne die Tiefe kennen.",
    "Die Flammen da unten sind ungeduldig. Lass sie nicht zu lange warten.",
    "Vierzehn Steine, ein schmaler Rand … und unter allem nichts als Glut.",
    "Du bist zurück. Dann wollen wir mal sehen, wer heute den Abgrund füttert.",
    "Alles ist still über dem See aus Feuer. Aber nicht mehr lange.",
    "Polierte Kugeln, heißer Basalt und kein Platz für Gnade. Fangen wir an.",
    "Man sagt, die Mitte gewinnt Partien. Der Rand beendet sie.",
    "Hör auf das Knistern der Kruste. Die Tiefe freut sich auf Besuch.",
    "Wieder hier? Sehr gut. Das Feuer hat ohnehin noch Platz.",
    "Zwei Farben, ein Brett, und sechs Schritte bis zum Untergang.",
    "Schau ruhig hinunter in die Lava … damit du weißt, was auf dich wartet.",
    "Kein Mitleid, kein Zurück. Nur Stein gegen Stein über dem Abgrund.",
    "Der Basalt trägt euch beide. Aber nicht alle eure Kugeln.",
    "Setz deinen ersten Zug. Die Schmelze verfolgt jede Bewegung.",
    "Willkommen zurück. Mal sehen, ob du diesmal vom Rand wegbleibst.",
]

END_ONYX_QUOTES: list[str] = [
    # --- 18 short & punchy Onyx wins ---
    "Onyx herrscht über das Brett.",
    "Die Perlen sind geschmolzen. Onyx siegt.",
    "Schwarz bleibt. Weiß versinkt.",
    "Onyx hat die Tiefe gefüttert … mit deinen Perlen.",
    "Sieg für Onyx. Gnadenlos.",
    "Keine Perle hält der Dunkelheit stand.",
    "Onyx steht. Der Rest ist Asche.",
    "Der dunkle Stein triumphiert.",
    "Sechs Perlen für die Lava. Onyx gewinnt.",
    "Gegen Onyx war heute kein Kraut gewachsen.",
    "Der schwarze Stein gehört auf diesen Thron.",
    "Perle bricht. Onyx bleibt.",
    "Die Finsternis gewinnt dieses Brett.",
    "Onyx schickt die letzte Perle hinab.",
    "Ein klarer Sieg für die dunkle Seite.",
    "Der Basalt verneigt sich vor Onyx.",
    "Alle Perlen verbrannt. Onyx triumphiert.",
    "Dunkler Stein, endgültiges Urteil.",
    # --- 7 slightly longer Onyx wins ---
    "Sechs Perlen im Feuersee. Onyx hat das Brett ohne Erbarmen geräumt.",
    "Der Glanz der Perlen ist erloschen. Übrig bleibt nur Onyx über der Glut.",
    "Erst wankten die Perlen, dann verschlang sie die Tiefe. Ein würdiger Sieg für Onyx.",
    "Helle Steine gehören nicht an diesen Rand. Onyx hat es dir gerade bewiesen.",
    "Die Lava hat ihren Tribut bekommen … in strahlendem Weiß. Onyx gewinnt.",
    "Stein um Stein hat Onyx dich über die Kante gedrückt. Das Spiel ist aus.",
    "Am Ende zählt nur, wer auf dem Basalt bleibt. Heute ist es Onyx.",
]

END_PEARL_QUOTES: list[str] = [
    # --- 18 short & punchy Pearl wins ---
    "Perle triumphiert über das Brett.",
    "Onyx ist gefallen. Perle herrscht.",
    "Weiß bleibt. Schwarz versinkt.",
    "Perle schickt den letzten Onyx in die Glut.",
    "Sieg für Perle. Kalt und präzise.",
    "Selbst Onyx schmilzt im Feuersee.",
    "Der helle Stein gewinnt das Duell.",
    "Sechs Onyx für die Tiefe. Perle siegt.",
    "Die Dunkelheit weicht der Perle.",
    "Perle behält die Oberhand.",
    "Onyx bröckelt. Perle bleibt unberührt.",
    "Ein glänzender Sieg für Perle.",
    "Schwarz geht unter. Perle steht über allem.",
    "Keine Chance für Onyx. Das Brett gehört der Perle.",
    "Der helle Stein lässt den Abgrund sprechen.",
    "Alle Schatten vom Rand gefegt. Perle gewinnt.",
    "Schön, kalt, siegreich … Perle.",
    "Onyx verschwindet in der Lava. Perle bleibt.",
    # --- 7 slightly longer Pearl wins ---
    "Sechs schwarze Steine in der Schmelze. Perle hat dieses Brett eiskalt beherrscht.",
    "Onyx dachte, die Dunkelheit gehöre hierher. Perle hat ihm das Gegenteil gezeigt.",
    "Ein Stein nach dem anderen verschwand im Feuer … und am Ende strahlt nur noch Perle.",
    "Selbst der härteste Onyx fällt, wenn Perle die Mitte hält. Die Partie ist vorbei.",
    "Die Tiefe hat den dunklen Stein verschluckt. Das Brett gehört allein der Perle.",
    "Kaltes Licht über heißer Lava. Perle beendet das Spiel mit eiserner Ruhe.",
    "Du kannst so dunkel sein wie Basalt … gegen Perle bleibst du heute nicht auf dem Brett.",
]

assert len(DROP_QUOTES) == 100
assert len(GREET_QUOTES) == 50
assert len(END_ONYX_QUOTES) == 25
assert len(END_PEARL_QUOTES) == 25

VOICES = {
    "m": ("de-DE-ChristophNeural", "-14%", "-11Hz"),
    "f": ("de-DE-TanjaNeural", "-14%", "-8Hz"),
}


def make_ir(path: Path, duration: float, decay_pow: float, lp_start: float, lp_end: float, seed: int) -> None:
    """Create a dark stereo cavernous impulse response WAV (48 kHz)."""
    if path.exists() and path.stat().st_size > 1000:
        return
    rng = random.Random(seed)
    n = int(SR * duration)
    frames = bytearray()
    low_l = 0.0
    low_r = 0.0
    early = [(int(SR * t), amp) for t, amp in [(0.018, 0.35), (0.037, -0.28), (0.061, 0.22), (0.095, 0.16)]]
    early_l = {pos: amp for pos, amp in early}
    early_r = {pos + int(SR * 0.005): -amp for pos, amp in early}

    buf_l = [0.0] * n
    buf_r = [0.0] * n
    for i in range(n):
        t = i / n
        attack = min(1.0, i / (SR * 0.025))
        env = attack * ((1.0 - t) ** decay_pow)
        alpha = lp_start + (lp_end - lp_start) * t
        low_l += (rng.uniform(-1.0, 1.0) - low_l) * alpha
        low_r += (rng.uniform(-1.0, 1.0) - low_r) * alpha
        buf_l[i] = low_l * env + early_l.get(i, 0.0)
        buf_r[i] = low_r * env + early_r.get(i, 0.0)

    peak = max(max(abs(x) for x in buf_l), max(abs(x) for x in buf_r), 1e-6)
    scale = 0.85 / peak
    for i in range(n):
        il = max(-32767, min(32767, int(buf_l[i] * scale * 32767)))
        ir = max(-32767, min(32767, int(buf_r[i] * scale * 32767)))
        frames += struct.pack("<hh", il, ir)

    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(frames)


# Each job is (tag, gender, out_mp3, text)
def collect_jobs() -> list[tuple[str, str, Path, str]]:
    jobs: list[tuple[str, str, Path, str]] = []
    for gender in ("m", "f"):
        for i, text in enumerate(DROP_QUOTES, start=1):
            jobs.append((f"drop_{gender}_{i:03d}", gender, OUT_ROOT / gender / f"{i:03d}.mp3", text))
    for gender in ("m", "f"):
        for i, text in enumerate(GREET_QUOTES, start=1):
            jobs.append((f"greet_{gender}_{i:03d}", gender, OUT_ROOT / "greet" / gender / f"{i:03d}.mp3", text))
    for i, text in enumerate(END_ONYX_QUOTES, start=1):
        jobs.append((f"end_m_{i:03d}", "m", OUT_ROOT / "end" / "m" / f"{i:03d}.mp3", text))
    for i, text in enumerate(END_PEARL_QUOTES, start=1):
        jobs.append((f"end_f_{i:03d}", "f", OUT_ROOT / "end" / "f" / f"{i:03d}.mp3", text))
    return jobs


async def synth_one(sem: asyncio.Semaphore, tag: str, gender: str, out_mp3: Path, text: str, force: bool = False) -> None:
    if not force and out_mp3.exists() and out_mp3.stat().st_size > 3000:
        return
    dry_mp3 = DRY_DIR / f"{tag}.mp3"
    if not force and dry_mp3.exists() and dry_mp3.stat().st_size > 1500:
        return
    voice, rate, pitch = VOICES[gender]
    async with sem:
        for attempt in range(5):
            try:
                comm = edge_tts.Communicate(text, voice=voice, rate=rate, pitch=pitch)
                await comm.save(str(dry_mp3))
                if dry_mp3.exists() and dry_mp3.stat().st_size > 1500:
                    return
            except Exception as exc:
                if attempt == 4:
                    raise RuntimeError(f"TTS failed for {tag}: {exc}") from exc
                await asyncio.sleep(0.8 * (attempt + 1))


async def synth_all(jobs: list[tuple[str, str, Path, str]], force: bool = False) -> None:
    pending = jobs if force else [j for j in jobs if not (j[2].exists() and j[2].stat().st_size > 3000)]
    if not pending:
        print("TTS dry synthesis: all outputs already exist, skipped.", flush=True)
        return
    sem = asyncio.Semaphore(8)
    tasks = [synth_one(sem, tag, gender, out_mp3, text, force) for tag, gender, out_mp3, text in pending]
    done = 0
    total = len(tasks)
    for coro in asyncio.as_completed(tasks):
        await coro
        done += 1
        if done % 25 == 0 or done == total:
            print(f"TTS dry synthesis: {done}/{total}", flush=True)


def run_ffmpeg(cmd: list[str]) -> None:
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *cmd], check=True)


def render_one(args: tuple[str, str, Path, Path, Path, bool]) -> str:
    tag, gender, out_mp3, ir_abyss, ir_ghost, force = args
    if not force and out_mp3.exists() and out_mp3.stat().st_size > 3000:
        return f"skip {tag}"

    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    dry_mp3 = DRY_DIR / f"{tag}.mp3"
    pad_wav = TMP_DIR / f"pad_{tag}.wav"
    ghost_wav = TMP_DIR / f"ghost_{tag}.wav"

    run_ffmpeg([
        "-i", str(dry_mp3),
        "-filter_complex",
        "[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=800|800,apad=pad_dur=2.2[out]",
        "-map", "[out]", "-c:a", "pcm_s16le", str(pad_wav),
    ])

    hp, lp = (380, 2500) if gender == "m" else (420, 2800)
    run_ffmpeg([
        "-i", str(pad_wav), "-i", str(ir_ghost),
        "-filter_complex",
        f"[0:a]areverse[r];[r][1:a]afir=dry=1:wet=1:irnorm=2,highpass=f={hp},lowpass=f={lp},areverse[out]",
        "-map", "[out]", "-c:a", "pcm_s16le", str(ghost_wav),
    ])

    if gender == "m":
        fc = """
        [0:a]asplit=4[lead][sub][wl][wr];
        [lead]asetrate=48000*0.93,aresample=48000,atempo=1.07527,highpass=f=105,equalizer=f=240:t=q:w=1.2:g=-3.5,equalizer=f=1500:t=q:w=1.1:g=2.5,equalizer=f=3100:t=q:w=1.2:g=5.5,volume=1.05[lead_f];
        [sub]asetrate=48000*0.64,aresample=48000,atempo=1.56250,lowpass=f=270,volume=2.0,asoftclip=type=tanh,bass=g=7:f=78,adelay=12|16,volume=0.52[sub_f];
        [wl]asetrate=48000*1.024,aresample=48000,atempo=0.97656,highpass=f=900,lowpass=f=4800,pan=stereo|c0=0.50*c0|c1=0.05*c1,adelay=16|24,volume=0.22[wl_f];
        [wr]asetrate=48000*0.976,aresample=48000,atempo=1.02459,highpass=f=900,lowpass=f=4800,pan=stereo|c0=0.05*c0|c1=0.50*c1,adelay=24|16,volume=0.22[wr_f];
        [2:a]volume=0.26[ghost_f];
        [lead_f][sub_f][wl_f][wr_f][ghost_f]amix=inputs=5:duration=first:normalize=0,asplit=2[drymix][wetsrc];
        [wetsrc][1:a]afir=dry=1:wet=1:irnorm=2,adelay=42|42,highpass=f=180,lowpass=f=2900,volume=0.40[wet];
        [drymix][wet]amix=inputs=2:duration=first:normalize=0,
        acompressor=threshold=-16dB:ratio=3.5:attack=8:release=140,
        alimiter=limit=0.95,
        loudnorm=I=-15:TP=-1.5:LRA=8,
        silenceremove=start_periods=1:start_silence=0.05:start_threshold=-46dB,
        areverse,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-54dB,areverse,
        afade=t=in:d=0.025[out]
        """
    else:
        fc = """
        [0:a]asplit=4[lead][sub][wl][wr];
        [lead]asetrate=48000*0.95,aresample=48000,atempo=1.05263,highpass=f=95,equalizer=f=2900:t=q:w=1.2:g=4,equalizer=f=220:t=q:w=1.0:g=2,volume=0.95[lead_f];
        [sub]asetrate=48000*0.72,aresample=48000,atempo=1.38889,lowpass=f=560,bass=g=6:f=110,adelay=14|14,volume=0.58[sub_f];
        [wl]asetrate=48000*1.028,aresample=48000,atempo=0.97276,highpass=f=750,lowpass=f=5500,pan=stereo|c0=0.50*c0|c1=0.05*c1,adelay=18|28,volume=0.42[wl_f];
        [wr]asetrate=48000*0.972,aresample=48000,atempo=1.02881,highpass=f=750,lowpass=f=5500,pan=stereo|c0=0.05*c0|c1=0.50*c1,adelay=28|18,volume=0.42[wr_f];
        [2:a]volume=0.38[ghost_f];
        [lead_f][sub_f][wl_f][wr_f][ghost_f]amix=inputs=5:duration=first:normalize=0,asplit=2[drymix][wetsrc];
        [wetsrc][1:a]afir=dry=1:wet=1:irnorm=2,adelay=32|32,highpass=f=130,lowpass=f=3400,volume=0.48[wet];
        [drymix][wet]amix=inputs=2:duration=first:normalize=0,
        acompressor=threshold=-16dB:ratio=3.5:attack=8:release=140,
        alimiter=limit=0.95,
        loudnorm=I=-15:TP=-1.5:LRA=9,
        silenceremove=start_periods=1:start_silence=0.05:start_threshold=-46dB,
        areverse,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-54dB,areverse,
        afade=t=in:d=0.025[out]
        """

    run_ffmpeg([
        "-i", str(pad_wav), "-i", str(ir_abyss), "-i", str(ghost_wav),
        "-filter_complex", fc,
        "-map", "[out]",
        "-c:a", "libmp3lame", "-b:a", "80k", "-ar", "44100",
        str(out_mp3),
    ])

    pad_wav.unlink(missing_ok=True)
    ghost_wav.unlink(missing_ok=True)
    return f"done {tag}"


def main() -> None:
    only_gender = None
    force = "--force" in sys.argv
    for i, a in enumerate(sys.argv[1:]):
        if a == "--gender" and i + 2 < len(sys.argv):
            only_gender = sys.argv[i + 2]

    DRY_DIR.mkdir(parents=True, exist_ok=True)
    TMP_DIR.mkdir(parents=True, exist_ok=True)

    ir_abyss = WORK_DIR / "ir_abyss.wav"
    ir_ghost = WORK_DIR / "ir_ghost.wav"
    make_ir(ir_abyss, duration=2.2, decay_pow=2.8, lp_start=0.38, lp_end=0.05, seed=101)
    make_ir(ir_ghost, duration=0.68, decay_pow=2.0, lp_start=0.58, lp_end=0.16, seed=303)

    all_jobs = collect_jobs()
    jobs = [j for j in all_jobs if only_gender is None or j[1] == only_gender]
    pending = jobs if force else [j for j in jobs if not (j[2].exists() and j[2].stat().st_size > 3000)]
    print(f"Total clips={len(all_jobs)}, selected={len(jobs)}, rendering={len(pending)}, force={force}", flush=True)

    print("Step 1/2: Synthesizing neural voice tracks...", flush=True)
    asyncio.run(synth_all(jobs, force))

    print("Step 2/2: Rendering Diablo-3 DSP voice tracks (M1 & F1)...", flush=True)
    render_jobs = [(tag, gender, out_mp3, ir_abyss, ir_ghost, force) for tag, gender, out_mp3, _ in pending]
    workers = min(8, os.cpu_count() or 4)
    completed = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
        for _ in ex.map(render_one, render_jobs):
            completed += 1
            if completed % 20 == 0 or completed == len(render_jobs):
                print(f"DSP rendering: {completed}/{len(render_jobs)}", flush=True)

    missing = [str(out) for _, _, out, _ in all_jobs if not (out.exists() and out.stat().st_size > 3000)]
    total_bytes = sum(out.stat().st_size for _, _, out, _ in all_jobs if out.exists())
    print(f"Complete! files={len(all_jobs) - len(missing)}/{len(all_jobs)}, total={total_bytes / (1024 * 1024):.2f} MB", flush=True)
    if missing:
        print("Missing:", missing[:10], file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
