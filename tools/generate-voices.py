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

DROP_QUOTES_EN: list[str] = [
    # --- 72 short & punchy sayings ---
    "Down into the embers.",
    "And another one gone.",
    "The deep claims what is hers.",
    "A poor place to stand by the rim.",
    "Melted. Forgotten.",
    "Oh, how tragic … for you.",
    "The abyss is hungry.",
    "No foothold left.",
    "The fire sends its thanks.",
    "Swallowed by the lava.",
    "An offering to the depths.",
    "Too close to the abyss.",
    "Gravity knows no mercy.",
    "And farewell.",
    "To ash and smoke.",
    "Another stone for the fire.",
    "The rim forgives nothing.",
    "Down you go.",
    "That was inevitable.",
    "The embers devour all.",
    "One step too far.",
    "Can you feel the heat?",
    "Lost to the fire.",
    "So ends carelessness.",
    "No one stops that fall.",
    "A lovely sight, isn't it?",
    "The lava forgets no stone.",
    "Your edge is crumbling.",
    "Caught cold … and ended hot.",
    "Gone with it.",
    "The abyss already calls for the next.",
    "A brief pleasure.",
    "The board grows emptier.",
    "A clean plunge.",
    "Straight into ruin.",
    "Looks like you ran out of room.",
    "Another tribute to the deep.",
    "That hiss sounds glorious.",
    "No rescue left.",
    "How unfortunate. Truly.",
    "The basalt lets you go.",
    "One stone less between us.",
    "In the embers, all are equal.",
    "Held too weakly.",
    "The board tolerates no weakness.",
    "A shower of sparks to say goodbye.",
    "Away into the flames.",
    "Once more, the deep prevails.",
    "Your line could not hold.",
    "One last roll … and gone.",
    "The heat kisses the stone.",
    "How easily one falls here.",
    "The abyss smiles.",
    "A gentle nudge is all it takes.",
    "The melt has decided.",
    "Hesitate once, fall forever.",
    "What a lovely sound as it sinks.",
    "In the wrong place yet again.",
    "The rim belongs to me.",
    "Nothing stays on this board forever.",
    "One marble for eternity.",
    "That fall was only a matter of time.",
    "No clinging can save it now.",
    "Welcome to the embers.",
    "The fire accepts with gratitude.",
    "Another gap in your defense.",
    "A glowing end.",
    "Deep, scorching, and final.",
    "The board casts you off.",
    "Like a stone in a sea of fire.",
    "What a pity … not really.",
    "And the lava rises.",
    # --- 28 slightly longer sayings ---
    "That was no slip. That was an invitation into the lava.",
    "Hear that hiss? Another stone that will never return.",
    "Standing so close to the rim … brave. Or simply unwise.",
    "You thought your line would hold. The abyss disagreed.",
    "A brief moment of silence … and then the fire swallows everything.",
    "Give up the centre, and you feed the depths. Thank you for the gift.",
    "Watch how it glows before it vanishes. Almost poetic.",
    "You leave them on the rim for me … and expect mercy?",
    "One after another. The lava has all the time in the world.",
    "Every stone that falls makes your stance smaller … and mine greater.",
    "A little pressure in the right spot … and the depths do the rest.",
    "Life on the rim is perilous. Though you are learning that yourself.",
    "That stone clearly wanted to go down. Who am I to stop it?",
    "One tiny mistake, one long fall. That is how this game is played.",
    "The flames below grow impatient. Good of you to keep them fed.",
    "Look closely. This is what a melting defense looks like.",
    "You cling to the basalt … yet the abyss pulls harder.",
    "Six will suffice. And we step closer to the end once more.",
    "It was a fine stone. Now it is only smoke and embers.",
    "Sometimes you need no grand plan … only an open rim.",
    "Listen to the boiling below. That is where your last move rests.",
    "Too many stones at the abyss, too little grip. That could not end well.",
    "A gentle push, a blazing end. Right to my taste.",
    "The fire below takes no prisoners … and gives nothing back.",
    "First the rim trembles, then the line breaks. Then the lava claims it.",
    "Keep playing like this, and the abyss will soon be fuller than the board.",
    "One last glance over the edge … and then only darkness and embers.",
    "Turn the board however you please. The abyss is the same on every side.",
]

GREET_QUOTES_EN: list[str] = [
    # --- 35 short & punchy greetings ---
    "Welcome to the abyss.",
    "The lava is already waiting.",
    "Back above the fire.",
    "The basalt calls for you.",
    "Ready for the fall?",
    "The embers still burn hot.",
    "Step closer to the rim.",
    "The board belongs to us again.",
    "Six marbles. One abyss.",
    "Good to see you dare return.",
    "The depths have missed you.",
    "The fire burns for you.",
    "Time to send someone over the edge.",
    "All is ready. The lava too.",
    "Hear the rumble beneath the board?",
    "Another match above the embers?",
    "The abyss never sleeps.",
    "Let the stones roll.",
    "Who falls first today?",
    "Dark stone. Bright pearl. One fire.",
    "The match begins … and the deep awaits.",
    "Bold of you to come back here.",
    "The melt is especially hungry today.",
    "Choose your moves wisely.",
    "The rim knows no friends.",
    "Step inside. The abyss is open.",
    "Craving fire once again?",
    "The stones are ready. Are you?",
    "Six offerings the deep demands.",
    "Welcome back to the heat.",
    "The basalt is cold. The lava is not.",
    "Let us see who holds their ground today.",
    "The board awakens.",
    "One false move is all it takes.",
    "May the stronger push prevail.",
    # --- 15 slightly longer greetings ---
    "Welcome to Hexodus. Hold the centre … or meet the depths.",
    "The flames below grow restless. Do not keep them waiting long.",
    "Fourteen stones, a narrow rim … and beneath it all, nothing but embers.",
    "You are back. Let us see who feeds the abyss today.",
    "All is still above the sea of fire. But not for long.",
    "Polished marbles, scorching basalt, and no room for mercy. Let us begin.",
    "They say the centre wins games. The rim ends them.",
    "Listen to the crust crackle below. The depths welcome company.",
    "Back again? Splendid. The fire still has plenty of room.",
    "Two colours, one board, and six steps to ruin.",
    "Go ahead, peer down into the lava … so you know what awaits.",
    "No pity, no turning back. Just stone against stone above the abyss.",
    "The basalt carries you both. Just not all of your marbles.",
    "Make your opening move. The melt watches every shift.",
    "Welcome back. Let us see if you stay clear of the rim this time.",
]

END_ONYX_QUOTES_EN: list[str] = [
    # --- 18 short & punchy Onyx wins ---
    "Onyx rules the board.",
    "The pearls have melted. Onyx prevails.",
    "Black remains. White sinks.",
    "Onyx has fed the depths … with your pearls.",
    "Victory for Onyx. Merciless.",
    "No pearl withstands the darkness.",
    "Onyx stands. The rest is ash.",
    "The dark stone triumphs.",
    "Six pearls for the lava. Onyx wins.",
    "Nothing could match Onyx today.",
    "The black stone belongs on this throne.",
    "Pearl shatters. Onyx endures.",
    "Darkness claims this board.",
    "Onyx sends the final pearl down.",
    "A decisive victory for the dark side.",
    "The basalt bows before Onyx.",
    "Every pearl burned away. Onyx triumphs.",
    "Dark stone, final verdict.",
    # --- 7 slightly longer Onyx wins ---
    "Six pearls in the sea of fire. Onyx cleared this board without mercy.",
    "The lustre of the pearls is extinguished. Only Onyx remains above the embers.",
    "First the pearls faltered, then the deep devoured them. A worthy win for Onyx.",
    "Bright stones do not belong on this rim. Onyx has just proved it.",
    "The lava has claimed its tribute … in radiant white. Onyx wins.",
    "Stone by stone, Onyx drove you over the edge. The match is over.",
    "In the end, only who stays on the basalt counts. Today, that is Onyx.",
]

END_PEARL_QUOTES_EN: list[str] = [
    # --- 18 short & punchy Pearl wins ---
    "Pearl triumphs over the board.",
    "Onyx has fallen. Pearl reigns.",
    "White remains. Black sinks.",
    "Pearl sends the final Onyx into the embers.",
    "Victory for Pearl. Cold and precise.",
    "Even Onyx melts in the sea of fire.",
    "The bright stone wins the duel.",
    "Six Onyx for the depths. Pearl prevails.",
    "Darkness yields to Pearl.",
    "Pearl holds the upper hand.",
    "Onyx crumbles. Pearl stands untouched.",
    "A gleaming victory for Pearl.",
    "Black goes under. Pearl stands above all.",
    "No chance for Onyx. The board belongs to Pearl.",
    "The bright stone lets the abyss speak.",
    "Every shadow swept off the rim. Pearl wins.",
    "Radiant, cold, victorious … Pearl.",
    "Onyx vanishes in the lava. Pearl endures.",
    # --- 7 slightly longer Pearl wins ---
    "Six dark stones in the melt. Pearl commanded this board with icy poise.",
    "Onyx thought the darkness owned this place. Pearl proved otherwise.",
    "One stone after another vanished in the fire … and in the end, only Pearl shines.",
    "Even the hardest Onyx falls when Pearl commands the centre. The match is over.",
    "The depths have swallowed the dark stone. The board belongs to Pearl alone.",
    "Cold light above molten lava. Pearl closes the game with iron calm.",
    "Be as dark as basalt if you wish … against Pearl, you do not stay on this board today.",
]

assert len(DROP_QUOTES_EN) == 100
assert len(GREET_QUOTES_EN) == 50
assert len(END_ONYX_QUOTES_EN) == 25
assert len(END_PEARL_QUOTES_EN) == 25

VOICES = {
    "de": {
        "m": ("de-DE-ChristophNeural", "-5%", "-4Hz"),
        "f": ("de-DE-TanjaNeural", "-4%", "-3Hz"),
    },
    "en": {
        "m": ("en-US-ChristopherNeural", "-14%", "-11Hz"),
        "f": ("en-US-AriaNeural", "-14%", "-8Hz"),
    },
}


def tts_text(text: str, lang: str) -> str:
    """Normalize punctuation and German homographs for natural Neural-TTS intonation (display captions stay untouched)."""
    if lang != "de":
        return text
    s = text.replace("Weg damit", "Weck damit")
    s = s.replace("Schade … eigentlich", "Schade. Eigentlich")
    s = s.replace("siegreich … Perle", "siegreich: Perle")
    s = s.replace(" … gegen ", ". Gegen ")
    s = s.replace(" … ", ", ")
    return s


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


# Each job is (tag, lang, gender, out_mp3, text)
def collect_jobs(lang: str) -> list[tuple[str, str, str, Path, str]]:
    jobs: list[tuple[str, str, str, Path, str]] = []
    if lang == "de":
        drops, greets, end_m, end_f = DROP_QUOTES, GREET_QUOTES, END_ONYX_QUOTES, END_PEARL_QUOTES
        root = OUT_ROOT
        pfx = ""
    else:
        drops, greets, end_m, end_f = DROP_QUOTES_EN, GREET_QUOTES_EN, END_ONYX_QUOTES_EN, END_PEARL_QUOTES_EN
        root = OUT_ROOT / "en"
        pfx = "en_"
    for gender in ("m", "f"):
        for i, text in enumerate(drops, start=1):
            jobs.append((f"{pfx}drop_{gender}_{i:03d}", lang, gender, root / gender / f"{i:03d}.mp3", text))
    for gender in ("m", "f"):
        for i, text in enumerate(greets, start=1):
            jobs.append((f"{pfx}greet_{gender}_{i:03d}", lang, gender, root / "greet" / gender / f"{i:03d}.mp3", text))
    for i, text in enumerate(end_m, start=1):
        jobs.append((f"{pfx}end_m_{i:03d}", lang, "m", root / "end" / "m" / f"{i:03d}.mp3", text))
    for i, text in enumerate(end_f, start=1):
        jobs.append((f"{pfx}end_f_{i:03d}", lang, "f", root / "end" / "f" / f"{i:03d}.mp3", text))
    return jobs


async def synth_one(sem: asyncio.Semaphore, tag: str, lang: str, gender: str, out_mp3: Path, text: str, force: bool = False, resynth: bool = False) -> None:
    if not force and out_mp3.exists() and out_mp3.stat().st_size > 3000:
        return
    dry_mp3 = resolve_dry_path(tag)
    if not resynth and dry_mp3.exists() and dry_mp3.stat().st_size > 1500:
        return
    import edge_tts

    target_dry = DRY_DIR / f"{tag}.mp3"
    voice, rate, pitch = VOICES[lang][gender]
    spoken = tts_text(text, lang)
    async with sem:
        for attempt in range(5):
            try:
                comm = edge_tts.Communicate(spoken, voice=voice, rate=rate, pitch=pitch)
                await comm.save(str(target_dry))
                if target_dry.exists() and target_dry.stat().st_size > 1500:
                    return
            except Exception as exc:
                if attempt == 4:
                    raise RuntimeError(f"TTS failed for {tag}: {exc}") from exc
                await asyncio.sleep(0.8 * (attempt + 1))


async def synth_all(jobs: list[tuple[str, str, str, Path, str]], force: bool = False, resynth: bool = False) -> None:
    pending = [
        j for j in jobs
        if resynth or (
            (force or not (j[3].exists() and j[3].stat().st_size > 3000))
            and not (resolve_dry_path(j[0]).exists() and resolve_dry_path(j[0]).stat().st_size > 1500)
        )
    ]
    if not pending:
        print("TTS dry synthesis: all cached dry tracks already exist, skipped.", flush=True)
        return
    sem = asyncio.Semaphore(8)
    tasks = [synth_one(sem, tag, lang, gender, out_mp3, text, force, resynth) for tag, lang, gender, out_mp3, text in pending]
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
    lang_arg = "de"
    force = "--force" in sys.argv
    resynth = "--resynth" in sys.argv
    for i, a in enumerate(sys.argv[1:]):
        if a == "--gender" and i + 2 < len(sys.argv):
            only_gender = sys.argv[i + 2]
        elif a == "--lang" and i + 2 < len(sys.argv):
            lang_arg = sys.argv[i + 2]

    DRY_DIR.mkdir(parents=True, exist_ok=True)
    TMP_DIR.mkdir(parents=True, exist_ok=True)

    ir_abyss = WORK_DIR / "ir_abyss_v2.wav"
    ir_ghost = WORK_DIR / "ir_ghost_v2.wav"
    make_ir(ir_abyss, duration=2.2, decay_pow=2.8, fc_start=2200, fc_end=420, seed=101, force=force)
    make_ir(ir_ghost, duration=0.65, decay_pow=2.2, fc_start=1800, fc_end=500, seed=303, force=force)

    langs = ("de", "en") if lang_arg == "all" else (lang_arg,)
    all_jobs: list[tuple[str, str, str, Path, str]] = []
    for lg in langs:
        all_jobs.extend(collect_jobs(lg))
    jobs = [j for j in all_jobs if only_gender is None or j[2] == only_gender]
    pending = jobs if force else [j for j in jobs if not (j[3].exists() and j[3].stat().st_size > 3000)]
    print(f"Lang={lang_arg}, total clips={len(all_jobs)}, selected={len(jobs)}, rendering={len(pending)}, force={force}", flush=True)

    print("Step 1/2: Synthesizing neural voice tracks...", flush=True)
    asyncio.run(synth_all(jobs, force, resynth))

    print("Step 2/2: Rendering Diablo-3 DSP voice tracks (M1 & F1)...", flush=True)
    render_jobs = [(tag, gender, out_mp3, ir_abyss, ir_ghost, force) for tag, _lang, gender, out_mp3, _ in pending]
    workers = min(8, os.cpu_count() or 4)
    completed = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
        for _ in ex.map(render_one, render_jobs):
            completed += 1
            if completed % 20 == 0 or completed == len(render_jobs):
                print(f"DSP rendering: {completed}/{len(render_jobs)}", flush=True)

    missing = [str(out) for _, _, _, out, _ in all_jobs if not (out.exists() and out.stat().st_size > 3000)]
    total_bytes = sum(out.stat().st_size for _, _, _, out, _ in all_jobs if out.exists())
    print(f"Complete! files={len(all_jobs) - len(missing)}/{len(all_jobs)}, total={total_bytes / (1024 * 1024):.2f} MB", flush=True)
    if missing:
        print("Missing:", missing[:10], file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
