# Hexodus

Abalone-style marble game (never use that trademark in the UI, meta tags or images). German docs in README.md; code and commits English.

## Map

- `shared/game` rules: 61 cells, a move is one integer (`moves.ts` explains the encoding), a game is `layout + moves`. Used by client, AI and server.
- `shared/ai` alpha-beta search (`search.ts`), levels (`levels.ts`). `MASTER` is the autopilot.
- `shared/net` protocol, `server/` static files + `/ws` rooms in memory. No database, no accounts, no analytics (the privacy page says so).
- `client/src/match.ts` one game: input, turns, animation queue. `main.ts` panels, online, pointer. `select.ts` pure selection logic. `cheat.ts` the hidden gestures (long press = autopilot, five taps = best move shown). `tour.ts` the instructions: `Script` = what a film can do, `chapters` = the films. `attract.ts` + `demo.ts` the game behind the menu. `guide.ts` the four exercises.
- `client/src/render` `stage.ts` (scene, animations, picking), `board.ts` (plate shader), `abyss.ts` (puts together `lava.ts` = GPU simulation and surface, `rocks.ts` = shore, columns, hanging rock, `fx.ts` = drops and smoke; sparks), `marbles.ts`, `camera.ts`, `quality.ts`.

## Rules for changes

- **Autopilot and move hint stay invisible**: no word in UI texts, help or protocol, no extra field in a message (`tests/server.test.ts`, e2e `cheat`, `hint`). They are documented in the README only.
- `takeBoard()` in `main.ts` ends menu game and instructions before anybody else uses the stage; the picture tools must call `__hexodus.attract.stop()`.
- Lava simulation: r temperature, g height, b speed, a distance to the nearest rift; the shore map keeps glow out from between columns. Rocks read its mipmaps for their light.
- The plate's reflections are compressed in `board.ts` (`lights_fragment_end`): without that, the environment's light panels turn it light grey as soon as somebody turns the board. After changes to light or plate look from several sides (`rig.pose`).
- An unfinished game against the AI is kept in localStorage `hexodus-game` (`store.ts`); whatever the page stores must be named in `client/public/datenschutz.html`.
- Every move in `tour.ts` is checked by the rules while it plays (`Script.go` throws); e2e `films1`/`films2` run all films. `demo.ts` must stay a legal, finished game (unit test).
- Start: `client/src/boot.ts` is the entry and must stay tiny; it starts the ground worker, streams the photographs, drives the loading screen (`tools/boot-screen.ts` writes it into the HTML, `#boot` in `style.css`) and only then imports `main.ts`, which awaits `Stage.create`. Nothing heavy in one piece: `pause()` between steps; shaders are compiled in parallel in `Stage.warmUp` before the first picture, `ground.ts` (no Three.js!) runs in a worker at the same time.
- `const { X } = THREE` switches off tree shaking for the whole library (+190 kB): always write `THREE.X`.
- `AFTER_COLUMNS` in `ground.ts` is the state of the random numbers after the columns; change the columns and the test tells the new value.
- The build writes `.br` copies of scripts and styles; the server sends them, nginx leaves them alone.
- Client and server must come from the same tree (`tools/build-id.ts`); a page of another build is told to reload.
- CSP: `style-src 'self'`, no inline styles in HTML; set styles through the CSSOM. `server/csp.ts` and `deploy/hexodus.celox.io.conf` carry the same string (tested).
- Changing search weights or levels: re-measure with `npm run arena`. The current centre values beat a steeper set with 78 %; still flatter ones came out even (48 %); `threat: 180` lost 40 of 40.
- `Searcher.unmake` counts the column from `make`'s result; searching for its end is wrong when another own marble stands right behind (that bug hung the search once). `selfCheck` guards it.
- The plate mesh is a flat hexagon plus one patch per cell whose rings follow the bowl; a polar grid frayed the bowl edges.
- Background (`abyss.ts`): Voronoi columns in one merged mesh, `tone` = shade, occlusion, reach of the lake's light; lava = simulation plus two rock photographs carried along by the flow. Bowls are satin graphite on purpose: glossy black ones looked like black marbles.
- Fall of a marble: `physics.ts` works out the whole path at once (pure, tested), `Stage.fall` plays it (pace, camera `rig.shot`, light), `impact.ts` draws crown, jet, slabs, splinters. Times after the blow belong together: `JET` (impact.ts), `RISE` (physics.ts), the thresholds in `Stage.fall`. `move()` resolves after a capture only when the camera is back; `stage.skip()` ends the show. `uFloat` makes the lava surface cling to the floating marble. New meshes for the impact must be drawn in the first pictures (`warm`), else the first fall stutters.
- `window.__hexodus` is the door for e2e and picture tools. `stage.frozen` + `stage.step()` give repeatable pictures.

- A dead phone socket still calls itself open: `connection.ts` pings and drops it (`check()` on `online` and `visibilitychange`). Moves are never queued; `Match.sync` calls `turn()` again so the autopilot repeats a move that did not leave.
- Rebuilding the board (undo, sync) must go through `Match.rebuild`, which bumps `era`; queued animations of an older era are dropped.
- The costly part of a frame is the multisampled half-float target: `high` uses ratio 1.75 and 2 samples (12.5 ms at 1440×900@2 on the M1, 22.7 ms with 2 and 4).

## Deploy

`deploy/deploy.sh` → VPS `/opt/hexodus`, service `hexodus` (127.0.0.1:4289, sandboxed), nginx vHost with the wildcard certificate. `setup` for the first time, `nginx` after vHost changes. A restart ends running online games. Node 20 on the server.
