# קו מגע (working title): team FPS in the browser

Two agents work in this folder: Claude (Claude Code) and Astra (Codex). The user speaks Hebrew: answer in Hebrew.
All in-game text is Hebrew, RTL. Original names and art only: no Call of Duty names, logos, maps, sounds or ripped assets.

## Run
`python serve.py 8140` in this folder, then http://localhost:8140. No build step.
Three.js 0.170.0 loads from a CDN through the import map in index.html. Node is not installed on this PC yet.
Target: 60 fps on Intel UHD / GeForce MX130, 16 GB RAM.

## Online
Live site: https://yossiyosko-lgtm.github.io/kav-maga/ (GitHub Pages, branch main of yossiyosko-lgtm/kav-maga). A push to main publishes it: only when the user asks.
There is no game server. The first player in the room is the host and his browser runs the match; the others connect to him with WebRTC (PeerJS and its public broker). See js/net/room.js and js/net/sync.js.
Whenever messages change, raise VERSION in js/net/room.js, or players with an old page break the match of the others.
When a network refuses a direct line, js/net/relay.js carries the same messages through a public MQTT server (HiveMQ, then EMQX): free, no guarantee. The old PeerJS relay servers no longer exist.
Positions travel as bytes (packAll in js/net/sync.js, 30 times a second, about 5 KB/s per player); the smoothing delay grows by itself on a bad line.
Test in a separate room with `?room=anything`, never in the open one.

## Ownership
| Area | Owner |
|---|---|
| index.html, css/, js/ui/, js/main.js, js/game/world.js, js/game/solid.js, js/game/cover.js, js/game/models.js, js/game/soldier.js, js/game/light.js, js/game/surface.js, js/game/warm.js, js/game/effects.js, js/game/nav.js, js/game/bots.js, js/game/range.js, js/game/viewmodel.js, js/game/weaponanim.js, js/game/drops.js, js/game/gear.js, js/core/rules.js, js/core/attachments.js, js/core/announcer.js, js/net/, assets/voice/, serve.py, art/, assets/soldier.glb, character.html | Claude |
| server/, js/sim/ (new), tools/ (new), balance values in js/core/weapons.js, js/core/audio.js, assets/audio/ | Astra |
| js/game/match.js | Claude until task 1 in docs/TASKS-ASTRA.md starts, then Astra |
| docs/CONTRACT.md | Shared: change it only together with the code on both sides, and tell the user |

Do not edit files the other agent owns. Write the request in docs/HANDOFF.md instead.
Never run both agents on the same file at once.

## Rules
- The HUD reads only `match.snapshot` and bus events. It never touches simulation internals.
- One world unit is 1 metre, Y is up, yaw 0 looks towards -Z.
- Check in a real browser before saying something works.
