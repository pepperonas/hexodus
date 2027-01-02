# Hexodus

[![Version](https://img.shields.io/badge/version-v0.7.0-ff7a2f?style=flat-square&labelColor=140e0d)](https://github.com/pepperonas/hexodus/releases)
[![Live](https://img.shields.io/badge/live-hexodus.celox.io-ffb871?style=flat-square&labelColor=140e0d)](https://hexodus.celox.io)
[![Lines of Code](https://img.shields.io/badge/LoC-11.8k%20prod%20%C2%B7%2014.8k%20total-d96524?style=flat-square&labelColor=140e0d)](#entwickeln)
[![Unit Tests](https://img.shields.io/badge/unit%20tests-67%20passing%20(11%20suites)-2f6b45?style=flat-square&labelColor=140e0d)](#entwickeln)
[![E2E Tests](https://img.shields.io/badge/e2e-19%20browser%20flows-2f6b45?style=flat-square&labelColor=140e0d)](#entwickeln)
[![AI Engine](https://img.shields.io/badge/KI-Negamax%20%C2%B7%20%CE%B1--%CE%B2%20%C2%B7%201M%20TT-8a3a18?style=flat-square&labelColor=140e0d)](#wie-die-ki-den-besten-zug-findet)
[![Stack](https://img.shields.io/badge/stack-Three.js%20%C2%B7%20TypeScript%20%C2%B7%20Node-4a3832?style=flat-square&labelColor=140e0d)](#entwickeln)
[![PWA](https://img.shields.io/badge/PWA-offline%20ready-6a4b3e?style=flat-square&labelColor=140e0d)](https://hexodus.celox.io)

Kugel-Duell auf einem sechseckigen Obsidianbrett über einem Lava-Abgrund. Wer zuerst sechs gegnerische Kugeln vom Brett schiebt, gewinnt.
**Live: https://hexodus.celox.io** · v0.7.0 (SemVer 2.0.0) · Three.js, TypeScript, Node.

[![Hexodus – Jetzt live spielen](docs/hexodus.jpg)](https://hexodus.celox.io)

<p align="center">
  <a href="https://hexodus.celox.io">
    <img src="docs/gameplay.jpg" alt="Hexodus 3D-Spielbrett im Vulkan-Abgrund" width="820" />
  </a>
</p>

## Was es kann

- **Gegen die KI** in fünf Stufen: Funke, Glut, Flamme, Inferno, Hexodus. Sie läuft im Browser, auch offline.
- **Zu zweit an einem Gerät:** abwechselnd ziehen, mit zwei Namen, auch offline. Das Brett bleibt stehen oder dreht sich zu dem, der dran ist. „Zug zurück“ nimmt den letzten Zug zurück.
- **Online gegen einen Freund:** Link oder sechsstelligen Code schicken, kein Konto. Der Server prüft jeden Zug. Nach einem Abbruch oder Neuladen geht die Partie weiter; ist der Gegner drei Minuten weg, kann man den Sieg beanspruchen. Revanche.
- **Das Los entscheidet, wer beginnt:** In jeder neuen Partie, auch bei einer Revanche, wird ausgelost, wer Onyx bekommt und damit den ersten Zug hat. Online lost der Server.
- **Zug zurück, auch online:** Dort wird der Gegner gefragt. Erlaubt er es, stehen beide Bretter wieder vor deinem letzten Zug (hat er schon geantwortet, geht sein Zug mit zurück). Lehnt er ab, ist die nächste Anfrage erst nach einem weiteren Zug möglich; zieht einer weiter, ist sie erledigt.
- **Zeitspiel (Schachuhr mit Fischer-Inkrement):** Optional in allen drei Modi (KI, lokal, online) wählbar – `2+1`, `5+3`, `10+5` oder `15+10`. Die Uhr startet fair nach dem 1. Zug, pausiert während Roll- und Sturz-Animationen (online server-autoritativ mit Animations-Grace-Pause), passt die KI-Bedenkzeit dynamisch an und schaltet unter 20 s auf Zehntelsekunden mit Zeitnot-Puls und dezentem Basalt-Tick unter 10 s.
- **Zwei Aufstellungen:** Blüten (Turnierstandard) und klassisch.
- **Anleitung** in acht kurzen Filmen auf dem echten Brett (Ziel, Aufstellung, Ziehen, Seitwärts, Schieben, was nicht geht, Steuerung, Tipps), danach vier Aufgaben zum Selbermachen. Hält man „Anleitung“ im Hauptmenü drei Sekunden gedrückt, öffnet sich der geheime **Meister-Kodex** mit sieben animierten Taktik-Kapiteln auf dem 3D-Brett.
- **Weiterspielen:** Die zuletzt angefangene Partie gegen die KI oder zu zweit an einem Gerät wartet im Menü, auch nach dem Schließen der Seite.
- **Stimmen des Abgrunds (DE & EN):** 700 dämonisch vertonte Sprüche (je 350 auf Deutsch und Englisch: 100 je Farbe beim Sturz einer Kugel, 50 Begrüßungen je Stimme beim Start, je 25 Siegessprüche für Onyx und Perle). Onyx spricht männlich, Perle weiblich; gemischte Decks im Browser verhindern Wiederholungen, bis alle Sprüche durch sind.
- **Grafik bis „Cinematic“:** Sechs Stufen (`Auto`, `Niedrig`, `Mittel`, `Hoch`, `Ultra`, `Cinematic`) – im Cinematic-Modus mit adaptivem Supersampling bis UHD-Budget (`CinemaScale`), 1024er-Lavasimulation mit Dual-Phase-Krustenhaut, tiefenbasierter Schärfentiefe (`cinemaLens`), FXAA, Kontakt-AO, Perlen-Reflexionen und hochauflösenden Nahaufnahme-Kugeln beim Sturz.
- Deutsch und Englisch, installierbar (PWA), Maus, Finger und Tastatur.

## Bedienung

| | |
|---|---|
| Kugeln wählen | antippen, oder über zwei bis drei Kugeln einer Reihe wischen |
| Ziehen | leuchtendes Feld oder gegnerische Kugel antippen, oder die gewählten Kugeln in die Richtung ziehen |
| Kamera | neben den Kugeln ziehen, Mausrad oder zwei Finger |
| Tastatur | Pfeile + Enter wählen, `Q E D C Z A` (Lage auf der US-Tastatur) ziehen in die sechs Richtungen, `U` nimmt zurück (online: fragt den Gegner) |

## Wie die KI den besten Zug findet

Die Hexodus-KI ist eine klassische, hochoptimierte **Spielbaum-Engine** (`shared/ai/search.ts`), die komplett lokal in einem eigenen Browser-Thread (`client/src/ai-worker.ts`) rechnet – ohne Server, ohne neuronales Netz, dafür deterministisch schnell und offline-fähig.

![Wie die Hexodus-KI den besten Zug findet](docs/ai-engine.svg)

### 1. Wie die KI eine Stellung „sieht“ (Bewertungsfunktion)

Um zwei Züge vergleichen zu können, übersetzt die KI jedes Brett in eine einzige Zahl (grob **1.000 Punkte ≈ eine Kugel**). Fünf Faktoren fließen ein (`WEIGHTS` in `shared/ai/search.ts`):

1. **Verlorene Kugeln (progressiv):** Die erste Kugel ist `1.000` Punkte wert, die zweite `2.100`, die dritte `3.300`, die vierte `4.700`, die fünfte `6.400`, die sechste bedeutet **sofortigen Sieg (`1.000.000`)**. Je näher am Sieg oder an der Niederlage, desto wichtiger wird jede einzelne Kugel.
2. **Zentrumskontrolle (Ring-Heatmap):** Jedes Feld hat einen festen Positionswert nach Abstand zur Mitte – `+90` im Zentrum, `+80`, `+55`, `+10` nach außen und **`−80` direkt am Abgrund**. So drängt die KI instinktiv in die Mitte und treibt den Gegner an den Rand.
3. **Zusammenhalt (`+9` je eigenem Nachbarpaar):** Eng verbundene Kugeln bilden einen stabilen Block und liefern mehr Schubkraft (2er- und 3er-Reihen).
4. **Gegner spalten (`+14`):** Steht eine gegnerische Kugel eingeklemmt zwischen zwei eigenen auf einer Linie, zerfällt die gegnerische Formation.
5. **Akute Rand-Bedrohung (`−90`):** Steht eine Kugel am Abgrund und hat der Gegner dahinter bereits eine Übermacht (2 gegen 1 oder 3 gegen 1/2), zieht die KI sofort Punkte ab – sie erkennt die Gefahr schon, bevor die Kugel fällt.

### 2. Wie sie in die Zukunft rechnet (Spielbaum & Alpha-Beta-Schnitt)

In jeder Stellung gibt es typischerweise **50 bis 100 legale Züge**. Alle Kombinationen stumpf sechs Halbzüge tief durchzurechnen, würde hunderte Milliarden Stellungen bedeuten. Deshalb kombiniert Hexodus mehrere klassische Schach-Engine-Techniken:

```mermaid
flowchart LR
  A["Aktuelles Brett<br/>(Web Worker)"] --> B["Iterative Vertiefung<br/>Tiefe 1 → 2 → 3 → …"]
  B --> C["Zug-Sortierung<br/>TT-Bestzug · Abstoß · Schieben<br/>Killer &amp; History"]
  C --> D["Negamax + Alpha-Beta<br/>+ PVS &amp; LMR"]
  D -->|"Tiefe = 0"| E["Ruhesuche (Quiescence)<br/>direkte Abstöße zu Ende rechnen"]
  D <-->|"64-Bit Zobrist-Hash"| F[("Transpositionstabelle<br/>1.048.576 Einträge")]
  D -->|"Zeit abgelaufen"| G["Bester Zug<br/>(+ erwartete Antwort für Ponder)"]
```

- **Iterative Vertiefung:** Die KI sucht zuerst 1 Halbzug tief, dann 2, 3, 4 … bis das Zeitbudget abläuft. Der beste Zug aus Tiefe `d` wird in Tiefe `d+1` als allererstes geprüft – das macht den nächsten Durchlauf dramatisch schneller und garantiert, dass bei Zeitablauf sofort ein ausgereifter Zug vorliegt.
- **Negamax + Alpha-Beta-Schnitt:** Die KI geht davon aus, dass beide Seiten optimal spielen. Sobald sie für einen eigenen Zug eine gegnerische Antwort findet, die klar schlechter ist als eine bereits bekannte Alternative, **schneidet sie den gesamten restlichen Teilbaum sofort ab** – oft werden dadurch über 99 % aller Varianten übersprungen, ohne dass sich das Ergebnis ändert.
- **Zug-Sortierung (Move Ordering):** Alpha-Beta schneidet umso früher ab, je besser der zuerst geprüfte Zug ist. Deshalb sortiert die KI jeden Knoten: (1) gemerkter Bestzug aus der Tabelle, (2) Züge, die eine Kugel in die Lava stoßen, (3) sonstige Schiebezüge, (4) *Killer-Züge* (die in derselben Suchtiefe gerade stark waren) und *History-Heuristik*, plus Bonus Richtung Zentrum.
- **PVS & LMR (Principal Variation Search & Late Move Reductions):** Der wahrscheinlich beste Zug wird mit vollem Suchfenster geprüft; spätere, ruhige Züge (ohne Schieben) werden erst 1–2 Halbzüge flacher angetestet und nur dann voll nachgerechnet, wenn sie überraschend stark abschneiden.
- **Ruhesuche (Quiescence):** Am Ende der regulären Suchtiefe bricht die KI nicht blind ab, sondern rechnet alle unmittelbaren **Kugel-Abstöße** weiter zu Ende. So tappt sie nicht in den „Horizont-Effekt“ (einen vermeintlich guten Zug spielen, bei dem im aller­nächsten Zug eine eigene Kugel fällt).
- **Transpositionstabelle (1.048.576 Einträge):** Über zwei unabhängige 32-Bit-**Zobrist-Hashes** (inkl. Spielstand und Zugrecht) merkt sich die KI jede bereits berechnete Stellung. Erreicht sie dasselbe Brett über eine andere Zugfolge erneut – oder im nächsten Zug der Partie –, liest sie das Ergebnis in O(1) direkt aus dem Speicher.
- **Hintergrund-Thread & Vorausdenken (Ponder):** Alles läuft im Web Worker (`client/src/ai-worker.ts`), sodass die 3D-Szene bei 60 FPS bleibt. Im Autopilot-Modus schätzt die KI sogar während deiner Bedenkzeit deinen wahrscheinlichsten Zug und rechnet die Folge-Stellung schon bis zu 24 Sekunden lang vor.

### 3. Die fünf Schwierigkeitsstufen (`shared/ai/levels.ts`)

Schwächere Stufen sind nicht einfach „künstlich verzögert“, sondern blicken weniger tief voraus und streuen gezielt menschliche Ungenauigkeiten ein:

| Stufe | Name | Modus | Suchtiefe | Zeitlimit | Ungenauigkeit / Patzer |
|---:|---|---|---:|---:|---|
| 1 | **Funke** | `noisy` | 1 Halbzug | sofort | ±160 Pkt. Rauschen · 30 % Zufallszug |
| 2 | **Glut** | `noisy` | 2 Halbzüge | sofort | ±70 Pkt. Rauschen · 8 % Zufallszug |
| 3 | **Flamme** | `noisy` | 3 Halbzüge | sofort | ±18 Pkt. Rauschen · keine Patzer |
| 4 | **Inferno** | `best` | bis 4 Halbzüge | 1,0 s | spielt optimal (erste 4 Halbzüge leicht variiert) |
| 5 | **Hexodus** | `best` | bis 30 Halbzüge | 2,5 s | volle Engine inkl. TT, PVS, LMR & Ruhesuche |
| — | **Zughilfe** | `hint` | bis 30 Halbzüge | 1,5 s | volle Engine auf separater Transpositionstabelle |
| — | **Autopilot** | `master` | bis 30 Halbzüge | 4,0 s + Ponder | volle Engine + bis 24 s Vorausdenken |

## Der Autopilot (geheim)

**Das eigene Namensschild 3 Sekunden gedrückt halten.** Ab dann spielt die stärkste KI für dich, bis du noch einmal 3 Sekunden drückst oder die Partie endet.

- Rückmeldung nur bei dir: kurzes, dezentes Glut-Gold-Aufleuchten über deinem Namensschild beim Aktivieren, kurze Vibration (Android), und der grüne Punkt neben deinem Namen wird einen Hauch heller.
- Er lässt sich je Zug etwa 2 bis 7 Sekunden Zeit und rechnet auch, während der Gegner überlegt.
- Server und Gegner bekommen nur gewöhnliche Züge. Ein Test liest den Datenverkehr mit und prüft das.
- Zu zweit an einem Gerät gibt es weder ihn noch die Zughilfe: Beide sähen es sofort.
- Solange online eine Anfrage „Zug zurück“ offen ist, wartet er (höchstens 25 Sekunden), damit du antworten kannst.
- Er steht nirgends im Spiel. Jeder, der die Geste kennt, kann ihn nutzen, auch der Gegner.
- Das Spiel ist nicht gelöst: Er ist sehr stark, aber keine Garantie, vor allem nicht, wenn man ihn erst im Rückstand einschaltet.

## Die Zughilfe (ebenfalls geheim)

**Dreimal schnell auf das eigene Namensschild tippen** (oder am Rechner **`X` gedrückt halten und `C` drücken**). Ab dann leuchtet, wenn du dran bist, der beste nächste Zug bläulich auf dem Brett: deine Kugeln und ihr Ziel. Gezogen wird nichts, das machst du selbst. Noch einmal dreimal tippen oder erneut `X`+`C` schaltet sie aus.

- Rückmeldung nur bei dir, wie beim Autopiloten: kurzes, dezentes Glut-Gold-Aufleuchten über deinem Namensschild beim Aktivieren, kurze Vibration (Android) und der etwas hellere Punkt neben deinem Namen.
- Gerechnet wird mit derselben Suche wie beim Autopiloten, aber höchstens 1,5 Sekunden, damit die Antwort schnell da ist.
- Sie bleibt für die Revanche an und endet mit dem Weg ins Menü.
- Server und Gegner erfahren nichts davon, auch das prüft ein Test. Läuft der Autopilot, zeigt sie nichts.

## Spielstärke

Selbstspiel mit wechselnden Farben (`npm run arena -- <a> <b> [Partien] [Prozesse] [Zeitfaktor]`):

| Paarung | Ergebnis | Bedenkzeit |
|---|---|---|
| 2 gegen 1 | 16 : 0 | wie im Spiel |
| 3 gegen 2 | 12 : 0 | wie im Spiel |
| 4 gegen 3 | 12 : 0 | wie im Spiel |
| 5 gegen 4 | 10 : 0 | 30 % |
| Autopilot gegen 5 | 7 : 3 | 15 % |

Kein Remis nach Originalregel; hier endet eine Partie remis bei dreifacher Stellungswiederholung oder nach 100 Zügen je Seite ohne gefallene Kugel.

## Laden

Der Ladebildschirm steht fertig in der HTML-Seite und erscheint, bevor eine Zeile Spielcode angekommen ist. Das schwebende 3D-Hexbrett zeichnet sich mit pulsierenden Schockwellen-Ringen, seine 61 Mulden entzünden sich Ring für Ring mit dem echten Fortschritt (geladene Bytes und erledigte Arbeit), während geschmiedete Funkenstreifen aufsteigen und Glutlicht durch den Schriftzug läuft. Danach öffnet sich ein glühendes Sechseck direkt in die 3D-Szene.

Gemessen gegen die Fassung davor, abwechselnd auf demselben, stark ausgelasteten Rechner (Median):

| | erstes Bild | spielbereit | längste Blockade |
|---|---|---|---|
| Rechner, ohne Netzverzögerung | 0,47 → 0,06 s | 0,46 → 0,28 s | 256 ms → keine über 50 ms |
| Handyprofil: 9 Mbit/s, 60 ms, CPU vierfach gedrosselt | 2,3 → 0,33 s | 2,6 → 1,5 s | 1,4 → 0,15 s |

### Ladegröße

Bis die komplette 3D-Szene spielbereit steht, gehen nur **~0,89 MB** (911 KB mit Brotli/Gzip; 1,55 MB unkomprimiert) über das Netz:

| Anteil | Über Netz | Unkomprimiert | Inhalt |
|---|---:|---:|---|
| Gesteins-Texturen | **661 KB** | 661 KB | `basalt.webp` (340 KB) + `crust.webp` (321 KB) |
| Three.js (tree-shaken) | **113 KB** | 568 KB | 3D-Engine (Brotli) |
| App, KI & Worker | **85 KB** | 263 KB | Spielcode, KI-Worker, Ground-Worker, Boot |
| Schriften (3 Fonts) | **41 KB** | 41 KB | `Figtree`, `Oxanium`, `Pirata One` (`woff2`) |
| HTML & CSS | **12 KB** | 54 KB | `index.html` inkl. Boot-Screen + `index.css` |
| **Erstladen gesamt** | **~0,89 MB** | **1,55 MB** | **+ 1 Begrüßungs-Clip (~80 KB) → unter 1 MB** |

- **PWA-Offline-Precache:** Der Service Worker (`tools/sw-precache.ts`) speichert im Hintergrund genau 25 Dateien (App + Icons + Rechtsseiten = **~1,03 MB**). Beim zweiten Besuch werden 0 KB geladen.
- **Stimmen (On-Demand):** Die 700 Sprachdateien (350 DE = 28,6 MB, 350 EN = 27,0 MB) sind vom Precache ausgeschlossen und werden erst bei Bedarf geladen (**Ø ~80 KB** je Spruch).

## Bildquellen

Gestein im Hintergrund: „Dark Rock“ und „Rock Boulder Cracked“ von [Poly Haven](https://polyhaven.com) (CC0), je zu einer Textur gepackt (`client/src/render/tex`: Rot und Grün = Normale, Blau = Helligkeit bzw. Risse). Alles andere entsteht im Programm: Der Lavasee ist eine kleine Strömungsrechnung auf der Grafikkarte (Hitze, Kruste, Risse, Wellen), und stürzende Kugeln reißen darin wirklich Löcher auf.

### Der Sturz

Eine hinausgeschobene Kugel fällt nach echter Starrkörper-Physik (`client/src/render/physics.ts`, 600 Schritte je Sekunde): Sie rollt mit Reibung bis zur Kante, kippt über deren Rundung, löst sich dort, wo der Anpressdruck null wird, fällt mit 9,8, spiegelt im Fall den glühenden Lavasee (`client/src/render/marbles.ts`) und behält ihren Drall. In der zähen Schmelze wirken Auftrieb und Widerstand: Beim Einschlag reißt sie einen Krater auf, der zum zentralen Strahl kollabiert (`client/src/render/lava.ts`), sie taucht ein, kommt einmal glühend hoch und versinkt. Zeitlupe ist nur ein langsamer abgespieltes Stück derselben Bahn, beim Kippen und beim Einschlag. Die Kamera fällt steil hinterher, dehnt Fall und Einschlag passend zur Länge des gesprochenen Spruchs, bremst vor dem Aufprall und zieht direkt nach Krone, Strahl und Fontäne wieder zurück aufs Brett – ohne langes Verweilen auf der leeren Lava. Ein Tipp aufs Brett oder eine Taste überspringt die Szene; mit reduzierter Bewegung bleiben Kamera und Zeit normal. Vom Einschlag laufen glühende Risse und eine Druckwelle über den See; Krone, Strahl und Krustenschollen: `client/src/render/impact.ts`.

### Stimmen

Alle 700 MP3-Dateien (`128k` Stereo, weiche 2-Pol-Hall-IRs, De-Esser, sauberer Fade-in/out) unter `client/public/voices/` (Deutsch) und `client/public/voices/en/` (Englisch) werden von `tools/generate-voices.py` erzeugt (`uvx --from edge-tts python3 tools/generate-voices.py --lang all`): je Sprache 100 Sturz-Sprüche in beiden Stimmen (`m/` für Onyx, `f/` für Perle), 50 Begrüßungen beim Start (`greet/m/`, `greet/f/`) und je 25 Spielende-Sprüche (`end/m/` für Onyx-Sieg, `end/f/` für Perle-Sieg). Während gesprochen wird, schlagen die Worte in der lokal gebündelten Dark-Gothic-Fraktur „Pirata One“ (Deutsch und Englisch) Buchstabe für Buchstabe im Takt der echten Sprach-Hüllkurve (inkl. Pausenerkennung, weich auslaufendem Kontrastnebel, Live-Stimmglühen, Schmiede-Funkenstreifen, Basalt-Splittern und aufsteigender Glut-Asche) ein (`client/src/ui/caption.ts`) – für Onyx in Glut-Gold und für Perle in hellem Elfenbein-Bernstein. Die Audiodateien werden erst im Spiel nach Bedarf geladen; der jeweils nächste Spruch liegt bereits im Hintergrund bereit.

## Entwickeln

### Codebasis & Tests

| Bereich | Dateien | Zeilen (LoC) | Inhalt |
|---|---:|---:|---|
| `client/src/` | 41 | 10.143 | 3D-Szene, Cinematic-Pipeline, Shader, Vulkan-Nebel, Physik, Audio, UI, Uhren, Boot, Web Worker |
| `shared/` | 10 | 1.002 | Spielregeln, Zuggenerator, Schachuhr, KI-Engine, Protokoll |
| `server/` | 6 | 646 | WebSocket-Räume, Zugprüfung, Server-Uhren, CSP, Live-Server |
| **Produktivcode gesamt** | **57** | **11.791** | |
| `tests/` | 11 | 1.160 | **67 Unit-Tests** (Regeln, KI, Physik, Auswahl, Schachuhr, Server, Protokoll, Boot/SemVer, Stimmen, Lava-Splash, Cinematic-Skalierung) |
| `e2e/` | 3 | 715 | **19 E2E-Browser-Abläufe** (Playwright) |
| `tools/` | 8 | 1.106 | Build-Plugins, Boot-HTML, Icons, OG-Renderer, Voice-DSP, KI-Arena |
| **Repository gesamt** | **79** | **14.772** | |

```bash
npm install
npm run dev                          # Seite auf http://localhost:5173
npm run build && npm run server      # Seite und Server auf http://127.0.0.1:4289
npm test && npm run typecheck
npm run build && npm run build:server && npm run e2e   # neunzehn Abläufe im echten Browser
npm run icons                        # Icons neu zeichnen
deploy/deploy.sh                     # ausrollen (nur sauberer main == origin/main)
```

`npm run build` rendert auch das Vorschaubild `dist/og.jpg` aus der echten Szene (braucht das Chromium von Playwright).
