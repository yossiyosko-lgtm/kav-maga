# Contract between the match and the UI

`Match` plays all three parts (alone, online host, online guest) with the same surface:
- `update(dt, input)`, `dispose()`, `phase`: `countdown | live | ended`
- `snapshot`: see the getter at the end of js/game/match.js, the reference shape. Positions are THREE.Vector3 at the player's lower capsule point (about 0.37 m above the feet).
- `players[].onMap` decides who appears on the minimap. A server must omit hidden enemy positions, not just flag them.

- `choose(id)`: primary weapon for the next life. Works only while dead. `snapshot.me` has `choices`, `choice` and `canDeploy` (Space respawns now).

- `snapshot.me.weapon`: `optic` is null, 'mid' or 'full' (which scope picture to draw while aiming); `reload` runs 0..1.
- `snapshot.me.lean`: -1 (left) to 1 (right). `snapshot.me.hint`: '', 'wall' (can hug a wall here) or 'cover' (hugging one).
- `snapshot.drops`: positions of ammunition left by dead players.

## Online
`new Match(world, { net, people, mode, size, difficulty, resume })` at the host, `{ net, client: true, ...briefing }` at a guest. The message formats are in js/net/sync.js.
The host decides health, deaths, score, bots, flags and drops. A guest decides only his own movement and reports whom he hit; the host computes the damage from its own weapon table.
`snapshot.online`; `snapshot.players[].bot`, and `.tag`: show this player's name above him now (real players only, and an enemy only while in plain view).
Bus event `room`: the online room changed (people, settings, state).

## Weapon numbers
Never read WEAPONS directly for a weapon in play: `build(id, picks)` in js/core/attachments.js returns its numbers with the upgrades fitted. Every gun carries them as `gun.w`.
The player's picks are `settings.builds[id] = { sight, barrel, mag, grip }`. A server must run `build` itself and ignore numbers sent by a client.
`w.start` = spare bullets at the start of a life, `w.reserve` = the most that can be carried. The rest comes from drops (js/game/drops.js).

`input`: `dx, dy` (mouse pixels, consumed by update), `fire`, `aim`, `down(code)` held, `hit(code)` pressed once.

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
| ammo | amount (I picked up bullets) |
| choose | id (UI to match: weapon picked while dead, main.js calls `match.choose(id)`) |
| capture | id 'a', 'b' or 'c', team |

## Map files (GLB)
Optional empty nodes: `spawn_a_*`, `spawn_b_*`, `flag_a`, `flag_b`, `flag_c`, placed on the floor. Without them the game picks spots.
To make a map permanent, put it in maps/ and add `{"id":"x","name":"שם","url":"maps/x.glb","scale":1}` to maps/maps.json.
