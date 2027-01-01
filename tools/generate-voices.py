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
import math
import os
import random
import struct
import subprocess
import sys
import wave
from pathlib import Path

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


def make_ir(path: Path, duration: float, decay_pow: float, fc_start: float, fc_end: float, seed: int, force: bool = False) -> None:
    """Create a smooth, velvety stereo cavernous impulse response WAV (48 kHz, zero Dirac clicks)."""
    if not force and path.exists() and path.stat().st_size > 1000:
        return
    rng = random.Random(seed)
    n = int(SR * duration)
    buf_l = [0.0] * n
    buf_r = [0.0] * n
    # 2-stage cascaded lowpass (12 dB/oct) avoids bright granular noise in the reverb tail.
    lp1_l = lp2_l = lp1_r = lp2_r = 0.0
    for i in range(n):
        t = i / n
        attack = min(1.0, i / (SR * 0.04))
        tail_fade = min(1.0, (n - 1 - i) / (SR * 0.12))
        env = attack * tail_fade * ((1.0 - t) ** decay_pow)
        fc = fc_start + (fc_end - fc_start) * t
        alpha = min(0.95, 1.0 - math.exp(-2.0 * math.pi * fc / SR))
        w_l = rng.gauss(0.0, 0.5)
        w_r = rng.gauss(0.0, 0.5)
        lp1_l += (w_l - lp1_l) * alpha
        lp2_l += (lp1_l - lp2_l) * alpha
        lp1_r += (w_r - lp1_r) * alpha
        lp2_r += (lp1_r - lp2_r) * alpha
        buf_l[i] = lp2_l * env
        buf_r[i] = lp2_r * env

    # Diffused Hanning-windowed early reflection bursts (4 ms) instead of raw single-sample clicks.
    half = int(SR * 0.002)
    for t_s, amp in [(0.022, 0.14), (0.043, -0.11), (0.069, 0.09), (0.104, 0.06)]:
        center_l = int(SR * t_s)
        center_r = center_l + int(SR * 0.006)
        for k in range(-half, half + 1):
            w = 0.5 * (1.0 + math.cos(math.pi * k / half))
            if 0 <= center_l + k < n:
                buf_l[center_l + k] += amp * w * 0.18
            if 0 <= center_r + k < n:
                buf_r[center_r + k] -= amp * w * 0.18

    peak = max(max(abs(x) for x in buf_l), max(abs(x) for x in buf_r), 1e-6)
    scale = 0.85 / peak
    frames = bytearray()
    for i in range(n):
        il = max(-32767, min(32767, int(buf_l[i] * scale * 32767)))
        ir = max(-32767, min(32767, int(buf_r[i] * scale * 32767)))
        frames += struct.pack("<hh", il, ir)

    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(frames)


def resolve_dry_path(tag: str) -> Path:
    """Find cached dry TTS track, supporting both drop_f_001.mp3 and legacy f_001.mp3 names."""
    primary = DRY_DIR / f"{tag}.mp3"
    if primary.exists() and primary.stat().st_size > 1500:
        return primary
    if tag.startswith("drop_"):
        legacy = DRY_DIR / f"{tag.removeprefix('drop_')}.mp3"
        if legacy.exists() and legacy.stat().st_size > 1500:
            return legacy
    return primary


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


async def synth_one(sem: asyncio.Semaphore, tag: str, gender: str, out_mp3: Path, text: str, force: bool = False, resynth: bool = False) -> None:
    if not force and out_mp3.exists() and out_mp3.stat().st_size > 3000:
        return
    dry_mp3 = resolve_dry_path(tag)
    if not resynth and dry_mp3.exists() and dry_mp3.stat().st_size > 1500:
        return
    import edge_tts

    target_dry = DRY_DIR / f"{tag}.mp3"
    voice, rate, pitch = VOICES[gender]
    async with sem:
        for attempt in range(5):
            try:
                comm = edge_tts.Communicate(text, voice=voice, rate=rate, pitch=pitch)
                await comm.save(str(target_dry))
                if target_dry.exists() and target_dry.stat().st_size > 1500:
                    return
            except Exception as exc:
                if attempt == 4:
                    raise RuntimeError(f"TTS failed for {tag}: {exc}") from exc
                await asyncio.sleep(0.8 * (attempt + 1))


async def synth_all(jobs: list[tuple[str, str, Path, str]], force: bool = False, resynth: bool = False) -> None:
    pending = [
        j for j in jobs
        if resynth or (
            (force or not (j[2].exists() and j[2].stat().st_size > 3000))
            and not (resolve_dry_path(j[0]).exists() and resolve_dry_path(j[0]).stat().st_size > 1500)
        )
    ]
    if not pending:
        print("TTS dry synthesis: all cached dry tracks already exist, skipped.", flush=True)
        return
    sem = asyncio.Semaphore(8)
    tasks = [synth_one(sem, tag, gender, out_mp3, text, force, resynth) for tag, gender, out_mp3, text in pending]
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
    dry_mp3 = resolve_dry_path(tag)
    pad_wav = TMP_DIR / f"pad_{tag}.wav"
    ghost_wav = TMP_DIR / f"ghost_{tag}.wav"

    run_ffmpeg([
        "-i", str(dry_mp3),
        "-filter_complex",
        "[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=800|800,apad=pad_dur=2.4[out]",
        "-map", "[out]", "-c:a", "pcm_f32le", str(pad_wav),
    ])

    hp, lp = (320, 1900) if gender == "m" else (360, 2200)
    run_ffmpeg([
        "-i", str(pad_wav), "-i", str(ir_ghost),
        "-filter_complex",
        f"[0:a]areverse[r];[r][1:a]afir=dry=1:wet=1:irnorm=2,highpass=f={hp},lowpass=f={lp},areverse,asetpts=N/SR/TB[out]",
        "-map", "[out]", "-c:a", "pcm_f32le", str(ghost_wav),
    ])

    # Crackle-free DSP chain:
    # - Clean resampled pitch shift on lead/wide/ghost (no WSOLA atempo splicing artifacts on main voice or sibilants).
    # - Double-lowpassed sub layer without hard tanh clipping/DC offset.
    # - Gentle de-esser + 8.2/8.5 kHz lowpass to remove 48 kbps source MP3 fizz.
    # - Smooth compressor + peak limiter (no 1-pass dynamic loudnorm pumping), proper fade-in & fade-out, 128k stereo MP3.
    if gender == "m":
        fc = """
        [0:a]asplit=3[lead][sub][wide];
        [lead]asetrate=48000*0.945,aresample=48000,highpass=f=95,lowpass=f=8200,deesser=i=0.35:m=0.5:f=0.5:s=o,equalizer=f=240:t=q:w=1.2:g=-3.0,equalizer=f=1600:t=q:w=1.2:g=2.0,equalizer=f=2800:t=q:w=1.4:g=2.5,volume=1.15[lead_f];
        [sub]asetrate=48000*0.66,aresample=48000,atempo=1.43,lowpass=f=200,lowpass=f=200,bass=g=6:f=80,adelay=10|14,volume=0.52[sub_f];
        [wide]asetrate=48000*0.945,aresample=48000,highpass=f=450,lowpass=f=2600,adelay=14|24,pan=stereo|c0=0.45*c0-0.2*c1|c1=0.45*c1-0.2*c0,volume=0.22[wide_f];
        [2:a]asetrate=48000*0.945,aresample=48000,volume=0.24[ghost_f];
        [lead_f][sub_f][wide_f][ghost_f]amix=inputs=4:duration=first:normalize=0,asplit=2[drymix][wetsrc];
        [wetsrc][1:a]afir=dry=1:wet=1:irnorm=2,adelay=38|38,highpass=f=180,lowpass=f=2400,volume=0.42[wet];
        [drymix][wet]amix=inputs=2:duration=first:normalize=0,
        acompressor=threshold=-18dB:ratio=2.8:attack=12:release=180:makeup=1.5,
        alimiter=limit=0.88:attack=5:release=60,
        silenceremove=start_periods=1:start_silence=0.05:start_threshold=-48dB,
        areverse,silenceremove=start_periods=1:start_silence=0.14:start_threshold=-56dB,afade=t=in:d=0.18,areverse,
        asetpts=N/SR/TB,afade=t=in:d=0.03[out]
        """
    else:
        fc = """
        [0:a]asplit=3[lead][sub][wide];
        [lead]asetrate=48000*0.96,aresample=48000,highpass=f=90,lowpass=f=8500,deesser=i=0.32:m=0.5:f=0.5:s=o,equalizer=f=220:t=q:w=1.0:g=1.5,equalizer=f=2700:t=q:w=1.4:g=2.0,volume=1.05[lead_f];
        [sub]asetrate=48000*0.72,aresample=48000,atempo=1.3333,lowpass=f=320,lowpass=f=320,bass=g=5:f=105,adelay=12|14,volume=0.45[sub_f];
        [wide]asetrate=48000*0.96,aresample=48000,highpass=f=480,lowpass=f=3000,adelay=16|26,pan=stereo|c0=0.48*c0-0.22*c1|c1=0.48*c1-0.22*c0,volume=0.28[wide_f];
        [2:a]asetrate=48000*0.96,aresample=48000,volume=0.30[ghost_f];
        [lead_f][sub_f][wide_f][ghost_f]amix=inputs=4:duration=first:normalize=0,asplit=2[drymix][wetsrc];
        [wetsrc][1:a]afir=dry=1:wet=1:irnorm=2,adelay=32|32,highpass=f=150,lowpass=f=2700,volume=0.45[wet];
        [drymix][wet]amix=inputs=2:duration=first:normalize=0,
        acompressor=threshold=-18dB:ratio=2.8:attack=12:release=180:makeup=1.5,
        alimiter=limit=0.88:attack=5:release=60,
        silenceremove=start_periods=1:start_silence=0.05:start_threshold=-48dB,
        areverse,silenceremove=start_periods=1:start_silence=0.14:start_threshold=-56dB,afade=t=in:d=0.18,areverse,
        asetpts=N/SR/TB,afade=t=in:d=0.03[out]
        """

    run_ffmpeg([
        "-i", str(pad_wav), "-i", str(ir_abyss), "-i", str(ghost_wav),
        "-filter_complex", fc,
        "-map", "[out]",
        "-c:a", "libmp3lame", "-b:a", "128k", "-ar", "44100",
        str(out_mp3),
    ])

    pad_wav.unlink(missing_ok=True)
    ghost_wav.unlink(missing_ok=True)
    return f"done {tag}"


def main() -> None:
    only_gender = None
    force = "--force" in sys.argv
    resynth = "--resynth" in sys.argv
    for i, a in enumerate(sys.argv[1:]):
        if a == "--gender" and i + 2 < len(sys.argv):
            only_gender = sys.argv[i + 2]

    DRY_DIR.mkdir(parents=True, exist_ok=True)
    TMP_DIR.mkdir(parents=True, exist_ok=True)

    ir_abyss = WORK_DIR / "ir_abyss_v2.wav"
    ir_ghost = WORK_DIR / "ir_ghost_v2.wav"
    make_ir(ir_abyss, duration=2.2, decay_pow=2.8, fc_start=2200, fc_end=420, seed=101, force=force)
    make_ir(ir_ghost, duration=0.65, decay_pow=2.2, fc_start=1800, fc_end=500, seed=303, force=force)

    all_jobs = collect_jobs()
    jobs = [j for j in all_jobs if only_gender is None or j[1] == only_gender]
    pending = jobs if force else [j for j in jobs if not (j[2].exists() and j[2].stat().st_size > 3000)]
    print(f"Total clips={len(all_jobs)}, selected={len(jobs)}, rendering={len(pending)}, force={force}", flush=True)

    print("Step 1/2: Synthesizing neural voice tracks...", flush=True)
    asyncio.run(synth_all(jobs, force, resynth))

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
