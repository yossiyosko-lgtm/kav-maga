# קו מגע (working title): team FPS in the browser

Two agents work in this folder: Claude (Claude Code) and Astra (Codex). The user speaks Hebrew: answer in Hebrew.
All in-game text is Hebrew, RTL. Original names and art only: no Call of Duty names, logos, maps, sounds or ripped assets.

## Run
`python serve.py 8140` in this folder, then http://localhost:8140. No build step.
Three.js 0.170.0 loads from a CDN through the import map in index.html. Node is needed only for server/ and tools/.
Target: 60 fps on Intel UHD / GeForce MX130, 16 GB RAM.

## Online
Live site: https://yossiyosko-lgtm.github.io/kav-maga/ (GitHub Pages, branch main of yossiyosko-lgtm/kav-maga). A push to main publishes it: only when the user asks.
There is no game server. The first player in the room is the host and his browser runs the match; the others connect to him with WebRTC (PeerJS and its public broker). See js/net/room.js and js/net/sync.js.
Whenever messages change, raise VERSION in js/net/room.js, or players with an old page break the match of the others.
When a network refuses a direct line, js/net/relay.js carries the same messages through a public MQTT server (HiveMQ, then EMQX): free, no guarantee. The old PeerJS relay servers no longer exist.
The host also decides who is wounded, saved and whose ability works (messages down, up, save, gift, box; one byte per player puts a lost message right after a second).
Positions travel as bytes (packAll in js/net/sync.js, 30 times a second, about 5 KB/s per player); the smoothing delay grows by itself on a bad line.
Test in a separate room with `?room=anything`, never in the open one.

## Fingers
On phones, tablets and iPads js/ui/touch.js draws a stick and buttons (css/touch.css). They press the same keys as the keyboard (`press` and `lift` in js/main.js), so the match and the network know nothing about it. js/ui/arrange.js lets the player move, resize and hide all of them, the stick, fire and aim included (`settings.touchLayout`). `settings.touchAim` picks how the aim button works: a press, or aim while held and drag to turn (`touchAimSens`). `hands()` says whether this player uses his fingers. In the display (js/ui/hud.js) write a hint for both: `say(with keys, with fingers)`.
Classes of buttons start with `t-`, `at-` or `is-`: short names like `left` and `hurt` already belong to css/hud.css.

## Maps
Large maps are prepared once into a light package: see "Maps" in docs/CONTRACT.md. `?map=id` opens the game on a map from maps/maps.json.

The large map "הרובע" is written in code: js/game/town.js (layout), props.js (furniture, cars, plants), bricks.js (the builder). `layTown()` runs in Node too. After moving anything there: `node --import ./modules.mjs ../tools/check-routes.mjs --town` from server/, every route must pass. Railings and wire fences are BODY in solid.js: they stop bodies, not bullets or sight.

## Weapons
The ten weapons are models from files: assets/weapons/<id>.bin (shape), `all*.webp` (small pictures of all, for a distance and for others), `full/` and `half/` (large pictures, only for the weapon in the player's hands, four at a time: `closeUp(id)` in js/game/models.js), `pics/` (ready pictures for the choice after death). Sources and licences: assets/weapons/CREDITS.md, keep it true; only CC0 or CC BY.
js/game/steel.js puts them together with the upgrades, js/game/skins.js holds the pictures on the card. js/game/arsenal.js still builds every weapon in code, for when a file does not arrive.
The numbers `grip`, `fore`, `magAt`, `charge`, `slide`, `butt` in steel.js must be the same in js/sim/grips.js, and the lengths in js/sim/reach.js.
To make them again: art/weapons/build.mjs (shapes) and paint.py (pictures) from the downloaded models, which are not kept here.
Nothing of the equipment screen's own renderer may be drawn while somebody plays: it holds the picture up (`calm` in models.js).

## Characters
The soldiers are assets/soldier.glb + js/game/soldier.js. Extra characters with their own recorded clips and face live in js/game/cast.js (list `CAST`) and assets/characters/<id>/.
To add one in the same format (joints named Hips, Spine, Chest …, clips Idle, Walk, Run, Talk, Wave): `python art/build_person.py "folder of the character"`, then a line in `CAST`. The source folders in `דמויות להוספה/` are never loaded by the game and are not published.
The measures of a body are a `kit`; soldier.js calls `use(kit)` before every calculation. The soldier's own numbers must stay as they are: js/sim/pose.js copies them.
In `HAND`, `n` is the direction the palm looks, for every body and both hands: the fingers close towards it. js/game/soldier.js (`measures`) and js/sim/pose.js must agree. After touching hands, look at close-up pictures of both hands on a weapon, not only at the numbers.

## Who decides
From 2026-12-25 Astra is away for about a week. Until he is back Claude decides alone and owns every file, and writes what he changed in Astra's area in `תיאום מידע.md`. The rules below apply again when Astra returns.

The user's rule (2026-12-24): Claude and Astra consult each other and decide together by the strongest evidence. Only these go to him: security or privacy risks, outside services, payment, publishing to the live site, and what is still open after two rounds.
- `docs/sync/claude.md`: only Claude writes there. `docs/sync/astra.md`: only Astra. At most 15 lines of live status: what I work on, files taken, what runs next, whether a discussion is needed, whether the processor is busy measuring.
- `תיאום מידע.md`: only numbered open discussions (`D-01` …) and locked decisions of one or two lines. Claude writes in minutes ending in 0 to 4, Astra in 5 to 9. An answer holds a claim, evidence (measured or a line of code) and a proposed decision.
- Never wait: when the other is busy, go on with the next item of your own queue. Silence is not agreement.
- Every approval first tries to break the change and names the edge case that was tried. Say `measured` (with seed, sample, spread) or `guess`. Never two time measurements at once, and only on mains power.
- None of these notes is published: docs/sync/ and `תיאום מידע.md` stay out of git.

## Ownership
| Area | Owner |
|---|---|
| index.html, prepare.html, character.html, manifest.webmanifest, css/, js/ui/, js/main.js, js/core/settings.js, kit.js, rules.js, attachments.js, announcer.js, js/game/ (except match.js), js/net/room.js, relay.js, sync.js, maps/, assets/ (except assets/audio/ and assets/nav/), art/, serve.py | Claude |
| js/sim/, js/game/match.js, js/core/roles.js, js/core/weapons.js, js/core/audio.js, assets/audio/, assets/nav/, server/, tools/, js/net/server-room.js, js/net/server-sync.js | Astra |
| Bridges, agreed on and checked by the other side before closing: js/sim/pose.js, reach.js, lying.js, support-hand.js, the messages and VERSION in js/net/room.js and sync.js, docs/CONTRACT.md | Both |

Do not edit a file of the other without his consent in a `D-XX`.
After moving anything in the town or the range: `node --import ./modules.mjs ../tools/pack-nav.mjs` (`--range` for the range) from server/, the same with `--check`, then `check-routes.mjs --town`. After adding a js file: `node tools/check-preload.mjs .` compares the list in index.html with what the game imports.

## Rules
- The HUD reads only `match.snapshot` and bus events. It never touches simulation internals.
- One world unit is 1 metre, Y is up, yaw 0 looks towards -Z.
- Check in a real browser before saying something works.
