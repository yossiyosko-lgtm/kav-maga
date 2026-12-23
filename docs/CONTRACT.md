# Contract between the match and the UI

`Match` plays all three parts (alone, online host, online guest) with the same surface:
- `update(dt, input)`, `dispose()`, `phase`: `countdown | live | ended`
- `snapshot`: see the getter at the end of js/game/match.js, the reference shape. Positions are THREE.Vector3 at the player's lower capsule point (about 0.37 m above the feet).
- `players[].onMap` decides who appears on the minimap. A server must omit hidden enemy positions, not just flag them.

- `choose(id)`: primary weapon for the next life. Works only while dead. `snapshot.me` has `choices`, `choice` and `canDeploy` (Space respawns now).

- `snapshot.me.weapon`: `optic` is null, 'mid' or 'full' (which scope picture to draw while aiming); `reload` runs 0..1.
- `snapshot.me.lean`: -1 (left) to 1 (right). `snapshot.me.hint`: '', 'wall' (can hug a wall here) or 'cover' (hugging one).
- `snapshot.drops`: positions of ammunition left by dead players.

## Health, equipment and squads
Health, equipment and match types are in js/core/rules.js: `HEALTH` 150 in parts of `PART` 50. Resting fills only the part that is broken; a bandage fills everything. Never write 100 as full health.
- `snapshot.me`: `hp`, `hpMax`, `parts`, `kits` / `frag` / `smoke` (how many are left), `heal` (0..1 while bandaging), `arm` (null, 'frag' or 'smoke' in hand), `haze` (0..1 inside smoke), `watching` (whose shoulder the camera is behind after death in rounds, or undefined).
- `snapshot.squad`: `kind` '', 'follow' or 'go', and `n` bots listening. `snapshot.players[].squad`: this bot listens to me.
- `snapshot.round`: null, or `{ n, left: { a, b }, over }`. In rounds `flags` is empty until the point in the middle opens.
- Import MODES from js/core/rules.js, not from js/core/weapons.js.

## Online
`new Match(world, { net, people, mode, size, difficulty, resume })` at the host, `{ net, client: true, ...briefing }` at a guest. The message formats are in js/net/sync.js.
The host decides health, deaths, score, bots, flags and drops. A guest decides only his own movement and reports whom he hit; the host computes the damage from its own weapon table.
`snapshot.online`; `snapshot.players[].bot`, and `.tag`: show this player's name above him now (real players only, and an enemy only while in plain view).
Bus event `room`: the online room changed (people, settings, state).
`room.people[].look`: the character a player chose, an id from `CAST` in js/game/cast.js, 'soldier' by default. It travels in `join`, `load` and `lobby`. Message `{ t: 'act' }` from a guest, `{ t: 'act', id }` from the host: that player waves. Pages that do not know these ignore them, so VERSION stays 5.

## Characters
match.js always makes a `Soldier`. `dress(match)` in js/game/cast.js, called by main.js before every step, exchanges `p.body` for an `Actor` (same interface: pose, detail, cull, take, hit, shot, die, fall, zones, weapon). A bot is Arye when its name is אריה; the host gives that name to one bot of the first player's team, unless a real player chose him.
`zones` of an Actor have the same order and names, fitted to his body. While nobody is around his arms and back follow the recorded clips, so his limb zones differ from a soldier's in the same state.

## Weapon numbers
Never read WEAPONS directly for a weapon in play: `build(id, picks)` in js/core/attachments.js returns its numbers with the upgrades fitted. Every gun carries them as `gun.w`.
The player's picks are `settings.builds[id] = { sight, barrel, mag, grip }`. A server must run `build` itself and ignore numbers sent by a client.
`w.start` = spare bullets at the start of a life, `w.reserve` = the most that can be carried. The rest comes from drops (js/game/drops.js).

`input`: `dx, dy` (mouse pixels, consumed by update), `fire`, `aim`, `down(code)` held, `hit(code)` pressed once (takes the press).
`want(code, ms)`: pressed in the last ms (default in js/main.js), without taking it. `used(code)` takes it. An action that has to wait (reload during a swap, a wall two steps away) asks with `want` every step and calls `used` only when it really starts, so no press is lost on a slow computer.

## Bus events (js/core/bus.js)
| Event | Data |
|---|---|
| start | none |
| end | winner: 'a', 'b' or null |
| kill | by {name, team, me} or null, victim {name, team, me}, weapon, head |
| hit | head, kill (my shot landed), or blocked (target still has spawn protection) |
| damage | from: Vector3 or null (I was hit) |
| points | amount, text |
| streak | id, name, key |
| used | id |
| ammo | amount (I picked up bullets), kit (and a bandage) |
| round | winner: 'a', 'b' or null (a round is over) |
| fresh | round (the next round is about to start) |
| point | none (the point in the middle opened) |
| squad | kind 'follow', 'go' or 'free', n (bots that obeyed my command) |
| choose | id (UI to match: weapon picked while dead, main.js calls `match.choose(id)`) |
| capture | id 'a', 'b' or 'c', team |

## Maps
Entries of maps/maps.json, beside the built-in range:
- `{"id":"x","name":"שם","pack":"maps/x/"}`: a prepared map. This is the way for anything large. Add `"online":true` to the one map that the online room plays on (each map has a room of its own).
- `{"id":"x","name":"שם","url":"maps/x.glb","scale":1}`: one small model file, prepared again on every visit.

### Preparing a map
1. `python art/map_server.py "<folder, zip or model file>"`, then open http://localhost:8141/prepare.html?id=x&name=שם . Optional: `scale=0.01`, `up=z`, `only=main.fbx|other.fbx`.
2. The page reads glTF, GLB, FBX, OBJ + MTL or DAE with their pictures (png, jpg, webp, tga, dds, ktx2, tif; also inside zips), shows a report and writes maps/x/.
3. Add the entry to maps/maps.json. The source files never go into the repository. Keep a package under about 80 MB, and every file under 95 MB (GitHub refuses 100).
Players can also drop a folder, a zip or files on the maps screen. The result is kept in that browser only.

### Optional marks in the model
`spawn_a_*`, `spawn_b_*`, `flag_a`, `flag_b`, `flag_c`: empty nodes or small boxes standing on the floor (boxes are removed from the map). Without them the game picks places itself. Objects named collider, ucx, trigger and the like are left out, and so are sky domes.

### What a package holds (js/game/mapbake.js writes it, js/game/mappack.js reads it)
`map.json` (format, stamp, sizes, places, materials), `geo-N.bin` (shapes in blocks of about 32 m, a simple version of each for far away, the walls for bullets and bodies, the bots' paths), `tex-N.bin` (pictures). Changing the format means preparing the maps again.

### What World gives for every map
`ray(o, d, max)`, `clear(a, b)` (leaves and glass block sight, bullets pass through leaves), `octree.capsuleIntersect(capsule)`, `bounds`, `spots`, `spawns.a/b`, `flags.a/b/c`, `nav`: the same for the built-in and for prepared maps.
On a map wider than about 150 m the battle is set in one part of it, about 135 m across: `world.zone {x, y, z, r}` (null on the built-in map). `nav.area[i] === nav.main` is the floor inside that part, `nav.outer` is the rest that connects to it. Everyone may walk anywhere, bots choose their goals inside.
