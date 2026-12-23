// Where maps come from: prepared ones on the site (maps/<id>/), and files that somebody drops here, which are prepared once and kept in this browser until the next one replaces them.
const STORE = 'kav-maga-map', at = n => `/saved-map/${n}`;
const down = async (url, tell) => { const r = await fetch(url); if (!r.ok) throw new Error('המפה לא ירדה מהאתר. כדאי לבדוק את החיבור ולנסות שוב'); if (!r.body) return r.arrayBuffer(); const parts = [], reader = r.body.getReader(); let n = 0; for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); n += value.length; tell?.(n); } return new Blob(parts).arrayBuffer(); };
// def: { pack: 'maps/city/' }, { saved: true }, { files } (mapfiles.js) or { url, scale } (one model file on the site). Returns what openPack needs.
export async function source(def, renderer, say) {
  if (def.pack) { let json; try { const r = await fetch(def.pack + 'map.json', { cache: 'no-cache' }); if (!r.ok) throw 0; json = await r.json(); } catch { throw new Error('המפה לא ירדה מהאתר. כדאי לבדוק את החיבור ולנסות שוב'); } return { json, get: (n, tell) => down(`${def.pack}${n}?v=${json.stamp}`, tell) }; }
  if (def.saved) { const c = await caches.open(STORE), one = async n => { const r = await c.match(at(n)); if (!r) throw new Error('המפה השמורה נמחקה מהדפדפן. צריך לגרור אותה שוב'); return r; }; return { json: await (await one('map.json')).json(), get: async n => (await one(n)).arrayBuffer() }; }
  const { fromServer, readScene } = await import('./mapfiles.js'), { bake } = await import('./mapbake.js'), files = def.files ?? await fromServer([{ path: def.url.split('/').pop(), size: 0 }], def.url.slice(0, def.url.lastIndexOf('/') + 1));
  const scene = await readScene(files, t => say(t, .01)), { json, files: out, report } = await bake(scene, { id: def.id, name: def.name, scale: def.scale, up: def.up, renderer, say: (t, f) => say(t, f * .9) });
  return { json, report, get: async n => out.get(n).arrayBuffer(), keep: () => keep(out, def.name) };
}
async function keep(files, name) { try { await caches.delete(STORE); const c = await caches.open(STORE); for (const [n, b] of files) await c.put(at(n), new Response(b)); await c.put(at('name'), new Response(name)); return true; } catch (e) { console.warn('keep map', e); await caches.delete(STORE).catch(() => {}); return false; } }
export async function saved() { try { const c = await caches.open(STORE), r = await c.match(at('name')); return r ? { id: 'mine', name: await r.text(), saved: true } : null; } catch { return null; } }
