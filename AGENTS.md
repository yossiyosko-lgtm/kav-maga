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

## Maps
Large maps are prepared once into a light package: see "Maps" in docs/CONTRACT.md. `?map=id` opens the game on a map from maps/maps.json.

The large map "הרובע" is written in code: js/game/town.js (layout), props.js (furniture, cars, plants), bricks.js (the builder). `layTown()` runs in Node too. After moving anything there: `node --import ./modules.mjs ../tools/check-routes.mjs --town` from server/, every route must pass. Railings and wire fences are BODY in solid.js: they stop bodies, not bullets or sight.

## Characters
The soldiers are assets/soldier.glb + js/game/soldier.js. Extra characters with their own recorded clips and face live in js/game/cast.js (list `CAST`) and assets/characters/<id>/.
To add one in the same format (joints named Hips, Spine, Chest …, clips Idle, Walk, Run, Talk, Wave): `python art/build_person.py "folder of the character"`, then a line in `CAST`. The source folders in `דמויות להוספה/` are never loaded by the game and are not published.
The measures of a body are a `kit`; soldier.js calls `use(kit)` before every calculation. The soldier's own numbers must stay as they are: js/sim/pose.js copies them.

## Who decides
The user's rule (2026-12-23): Claude and Astra consult each other in `תיאום מידע.md` and decide together, without asking him. Three things still go to him first: anything with a security risk, anything with an outside service (publishing to the live site included), and anything the two do not agree on.
Whoever fits a task best takes it. Write there which files you take before editing and when they are free again. Silence is not agreement.

## Ownership
| Area | Owner |
|---|---|
| index.html, css/, js/ui/, js/main.js, js/game/world.js, js/game/solid.js, js/game/mapfiles.js, js/game/mapbake.js, js/game/mappack.js, js/game/maplib.js, prepare.html, maps/, js/game/cover.js, js/game/models.js, js/game/soldier.js, js/game/cast.js, js/game/light.js, js/game/surface.js, js/game/warm.js, js/game/effects.js, js/game/range.js, js/game/town.js, js/game/bricks.js, js/game/props.js, js/game/picture.js, js/game/arsenal.js, js/core/kit.js, js/game/viewmodel.js, js/game/weaponanim.js, js/game/drops.js, js/game/gear.js, js/sim/reach.js, js/sim/lying.js, js/core/rules.js, js/core/attachments.js, js/core/announcer.js, js/net/room.js, js/net/relay.js, js/net/sync.js, assets/voice/, serve.py, art/, assets/soldier.glb, assets/characters/, character.html | Claude |
| server/, js/sim/ (except reach.js and lying.js; pose.js follows soldier.js, so whoever changes one changes both), tools/, js/game/match.js, balance values in js/core/weapons.js, js/core/audio.js, assets/audio/, new files in js/net/ for the game server (connection, movement prediction, correction) | Astra |
| docs/CONTRACT.md | Shared: change it only together with the code on both sides, and tell the user |

Do not edit files the other agent owns. Write the request in docs/HANDOFF.md instead.
Never run both agents on the same file at once.

## Rules
- The HUD reads only `match.snapshot` and bus events. It never touches simulation internals.
- One world unit is 1 metre, Y is up, yaw 0 looks towards -Z.
- Check in a real browser before saying something works.
