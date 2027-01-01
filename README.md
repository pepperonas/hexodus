# Hexodus

[![Version](https://img.shields.io/badge/version-v0.4.2-ff7a2f?style=flat-square&labelColor=140e0d)](https://github.com/pepperonas/hexodus/releases)
[![Live](https://img.shields.io/badge/live-hexodus.celox.io-ffb871?style=flat-square&labelColor=140e0d)](https://hexodus.celox.io)
[![Lines of Code](https://img.shields.io/badge/LoC-10.5k-d96524?style=flat-square&labelColor=140e0d)](#entwickeln)
[![Unit Tests](https://img.shields.io/badge/unit%20tests-60%20passing-2f6b45?style=flat-square&labelColor=140e0d)](#entwickeln)
[![E2E Tests](https://img.shields.io/badge/e2e-17%20browser%20flows-2f6b45?style=flat-square&labelColor=140e0d)](#entwickeln)
[![Stack](https://img.shields.io/badge/stack-Three.js%20%C2%B7%20TypeScript%20%C2%B7%20Node-4a3832?style=flat-square&labelColor=140e0d)](#entwickeln)
[![PWA](https://img.shields.io/badge/PWA-offline%20ready-6a4b3e?style=flat-square&labelColor=140e0d)](https://hexodus.celox.io)

Kugel-Duell auf einem sechseckigen Obsidianbrett über einem Lava-Abgrund. Wer zuerst sechs gegnerische Kugeln vom Brett schiebt, gewinnt.
**Live: https://hexodus.celox.io** · v0.4.2 (SemVer 2.0.0) · Three.js, TypeScript, Node.

![Hexodus](docs/hexodus.jpg)

## Was es kann

- **Gegen die KI** in fünf Stufen: Funke, Glut, Flamme, Inferno, Hexodus. Sie läuft im Browser, auch offline.
- **Zu zweit an einem Gerät:** abwechselnd ziehen, mit zwei Namen, auch offline. Das Brett bleibt stehen oder dreht sich zu dem, der dran ist. „Zug zurück“ nimmt den letzten Zug zurück.
- **Online gegen einen Freund:** Link oder sechsstelligen Code schicken, kein Konto. Der Server prüft jeden Zug. Nach einem Abbruch oder Neuladen geht die Partie weiter; ist der Gegner drei Minuten weg, kann man den Sieg beanspruchen. Revanche.
- **Das Los entscheidet, wer beginnt:** In jeder neuen Partie, auch bei einer Revanche, wird ausgelost, wer Onyx bekommt und damit den ersten Zug hat. Online lost der Server.
- **Zug zurück, auch online:** Dort wird der Gegner gefragt. Erlaubt er es, stehen beide Bretter wieder vor deinem letzten Zug (hat er schon geantwortet, geht sein Zug mit zurück). Lehnt er ab, ist die nächste Anfrage erst nach einem weiteren Zug möglich; zieht einer weiter, ist sie erledigt.
- **Zwei Aufstellungen:** Blüten (Turnierstandard) und klassisch.
- **Anleitung** in acht kurzen Filmen auf dem echten Brett (Ziel, Aufstellung, Ziehen, Seitwärts, Schieben, was nicht geht, Steuerung, Tipps), danach vier Aufgaben zum Selbermachen. Hält man „Anleitung“ im Hauptmenü drei Sekunden gedrückt, öffnet sich der geheime **Meister-Kodex** mit sieben animierten Taktik-Kapiteln auf dem 3D-Brett.
- **Weiterspielen:** Die zuletzt angefangene Partie gegen die KI oder zu zweit an einem Gerät wartet im Menü, auch nach dem Schließen der Seite.
- **Stimmen des Abgrunds:** 350 deutsche, dämonisch vertonte Sprüche (100 je Farbe beim Sturz einer Kugel, 50 Begrüßungen je Stimme beim Start, je 25 Siegessprüche für Onyx und Perle). Onyx spricht männlich, Perle weiblich; gemischte Decks im Browser verhindern Wiederholungen, bis alle Sprüche durch sind.
- Deutsch und Englisch, installierbar (PWA), Maus, Finger und Tastatur.

## Bedienung

| | |
|---|---|
| Kugeln wählen | antippen, oder über zwei bis drei Kugeln einer Reihe wischen |
| Ziehen | leuchtendes Feld oder gegnerische Kugel antippen, oder die gewählten Kugeln in die Richtung ziehen |
| Kamera | neben den Kugeln ziehen, Mausrad oder zwei Finger |
| Tastatur | Pfeile + Enter wählen, `Q E D C Z A` (Lage auf der US-Tastatur) ziehen in die sechs Richtungen, `U` nimmt zurück (online: fragt den Gegner) |

## Der Autopilot (geheim)

**Das eigene Namensschild 1,5 Sekunden gedrückt halten.** Ab dann spielt die stärkste KI für dich, bis du noch einmal lange drückst oder die Partie endet.

- Rückmeldung nur bei dir: kurze Vibration (Android), und der grüne Punkt neben deinem Namen wird einen Hauch heller.
- Er lässt sich je Zug etwa 2 bis 7 Sekunden Zeit und rechnet auch, während der Gegner überlegt.
- Server und Gegner bekommen nur gewöhnliche Züge. Ein Test liest den Datenverkehr mit und prüft das.
- Zu zweit an einem Gerät gibt es weder ihn noch die Zughilfe: Beide sähen es sofort.
- Solange online eine Anfrage „Zug zurück“ offen ist, wartet er (höchstens 25 Sekunden), damit du antworten kannst.
- Er steht nirgends im Spiel. Jeder, der die Geste kennt, kann ihn nutzen, auch der Gegner.
- Das Spiel ist nicht gelöst: Er ist sehr stark, aber keine Garantie, vor allem nicht, wenn man ihn erst im Rückstand einschaltet.

## Die Zughilfe (ebenfalls geheim)

**Fünfmal schnell auf das eigene Namensschild tippen** (oder am Rechner **`X` gedrückt halten und `C` drücken**). Ab dann leuchtet, wenn du dran bist, der beste nächste Zug bläulich auf dem Brett: deine Kugeln und ihr Ziel. Gezogen wird nichts, das machst du selbst. Noch einmal fünfmal tippen oder erneut `X`+`C` schaltet sie aus.

- Rückmeldung nur bei dir, wie beim Autopiloten: kurze Vibration (Android) und der etwas hellere Punkt neben deinem Namen.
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

Der Ladebildschirm steht fertig in der HTML-Seite und erscheint, bevor eine Zeile Spielcode angekommen ist. Das Brett zeichnet sich, und seine 61 Mulden entzünden sich mit dem echten Fortschritt (geladene Bytes und erledigte Arbeit). Danach öffnet sich ein Sechseck zur Szene.

Gemessen gegen die Fassung davor, abwechselnd auf demselben, stark ausgelasteten Rechner (Median):

| | erstes Bild | spielbereit | längste Blockade |
|---|---|---|---|
| Rechner, ohne Netzverzögerung | 0,47 → 0,06 s | 0,46 → 0,28 s | 256 ms → keine über 50 ms |
| Handyprofil: 9 Mbit/s, 60 ms, CPU vierfach gedrosselt | 2,3 → 0,33 s | 2,6 → 1,5 s | 1,4 → 0,15 s |

## Bildquellen

Gestein im Hintergrund: „Dark Rock“ und „Rock Boulder Cracked“ von [Poly Haven](https://polyhaven.com) (CC0), je zu einer Textur gepackt (`client/src/render/tex`: Rot und Grün = Normale, Blau = Helligkeit bzw. Risse). Alles andere entsteht im Programm: Der Lavasee ist eine kleine Strömungsrechnung auf der Grafikkarte (Hitze, Kruste, Risse, Wellen), und stürzende Kugeln reißen darin wirklich Löcher auf.

### Der Sturz

Eine hinausgeschobene Kugel fällt nach echter Starrkörper-Physik (`client/src/render/physics.ts`, 600 Schritte je Sekunde): Sie rollt mit Reibung bis zur Kante, kippt über deren Rundung, löst sich dort, wo der Anpressdruck null wird, fällt mit 9,8, spiegelt im Fall den glühenden Lavasee (`client/src/render/marbles.ts`) und behält ihren Drall. In der zähen Schmelze wirken Auftrieb und Widerstand: Beim Einschlag reißt sie einen Krater auf, der zum zentralen Strahl kollabiert (`client/src/render/lava.ts`), sie taucht ein, kommt einmal glühend hoch und versinkt. Zeitlupe ist nur ein langsamer abgespieltes Stück derselben Bahn, beim Kippen und beim Einschlag. Die Kamera fällt steil hinterher, dehnt Fall und Einschlag passend zur Länge des gesprochenen Spruchs, bremst vor dem Aufprall und zieht direkt nach Krone, Strahl und Fontäne wieder zurück aufs Brett – ohne langes Verweilen auf der leeren Lava. Ein Tipp aufs Brett oder eine Taste überspringt die Szene; mit reduzierter Bewegung bleiben Kamera und Zeit normal. Vom Einschlag laufen glühende Risse und eine Druckwelle über den See; Krone, Strahl und Krustenschollen: `client/src/render/impact.ts`.

### Stimmen

Alle 350 MP3-Dateien unter `client/public/voices/` werden von `tools/generate-voices.py` erzeugt (`uvx --from edge-tts python3 tools/generate-voices.py`): 100 Sturz-Sprüche in beiden Stimmen (`m/` für Onyx, `f/` für Perle), 50 Begrüßungen beim Start (`greet/m/`, `greet/f/`) und je 25 Spielende-Sprüche (`end/m/` für Onyx-Sieg, `end/f/` für Perle-Sieg). Während gesprochen wird, schlagen die Worte in der lokal gebündelten Dark-Gothic-Fraktur „Pirata One“ Buchstabe für Buchstabe im Takt der echten Sprach-Hüllkurve (inkl. Pausenerkennung, Live-Stimmglühen, Schmiede-Funkenstreifen, Basalt-Splittern und aufsteigender Glut-Asche) ein (`client/src/ui/caption.ts`) – für Onyx in Glut-Gold und für Perle in hellem Elfenbein-Bernstein. Die Audiodateien werden nicht beim Installieren des Service Workers vorgeladen, sondern erst im Spiel nach Bedarf geladen; der jeweils nächste Spruch liegt bereits im Hintergrund bereit.

## Entwickeln

```bash
npm install
npm run dev                          # Seite auf http://localhost:5173
npm run build && npm run server      # Seite und Server auf http://127.0.0.1:4289
npm test && npm run typecheck
npm run build && npm run build:server && npm run e2e   # siebzehn Abläufe im echten Browser
npm run icons                        # Icons neu zeichnen
deploy/deploy.sh                     # ausrollen (nur sauberer main == origin/main)
```

`npm run build` rendert auch das Vorschaubild `dist/og.jpg` aus der echten Szene (braucht das Chromium von Playwright).
