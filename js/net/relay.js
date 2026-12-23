// The way around. Some networks (mobile hotspots, offices, a few home routers) refuse a direct connection between two computers.
// Then the same messages go through a public message server (MQTT over a secure web socket), which every network allows. Slower than a direct line, about 0.1 s more.
// Such a server is open to all: only what every player in the open room sees anyway passes here (positions, shots, nicknames), and what arrives is checked like any other message.
const SERVERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
const HELLO = 1, WELCOME = 2, DATA = 3, ACK = 4, TEXT = 5, BYTES = 6, BYE = 7, ID = 12, CROWD = 32;
const enc = new TextEncoder(), dec = new TextDecoder(), str = s => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
const packet = (head, ...parts) => { let n = parts.reduce((a, p) => a + p.length, 0); const len = []; do { const d = n & 127; n >>= 7; len.push(n ? d | 128 : d); } while (n); return glue([head, ...len], ...parts); };
const glue = (...p) => { const out = new Uint8Array(p.reduce((a, x) => a + x.length, 0)); let o = 0; for (const x of p) { out.set(x, o); o += x.length; } return out; };
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(ID)), b => 'abcdefghijklmnopqrstuvwxyz234567'[b & 31]).join('');

// Just enough MQTT: connect, subscribe to one topic, publish, stay alive
class Line {
  constructor(url, topic, got, up, down) {
    this.ready = false; let rest = new Uint8Array(0); const ws = this.ws = new WebSocket(url, 'mqtt'); ws.binaryType = 'arraybuffer'; const late = setTimeout(() => ws.close(), 8000);
    ws.onopen = () => ws.send(packet(0x10, str('MQTT'), [4, 2, 0, 40], str('km' + newId()))); ws.onclose = () => { clearTimeout(late); clearInterval(this.beat); this.ready = false; if (!this.over) { this.over = true; down?.(); } };
    ws.onmessage = e => {
      rest = rest.length ? glue(rest, new Uint8Array(e.data)) : new Uint8Array(e.data);
      for (;;) {
        let len = 0, k = 1, o = 1, b; do { if (o >= rest.length) return; b = rest[o++]; len += (b & 127) * k; k *= 128; } while (b & 128); if (rest.length < o + len) return; const type = rest[0] >> 4, body = rest.subarray(o, o + len); rest = rest.slice(o + len);
        if (type === 2) { if (body[1]) return ws.close(); ws.send(packet(0x82, [0, 1], str(topic), [0])); }
        else if (type === 9) { clearTimeout(late); this.ready = true; this.beat = setInterval(() => ws.send(new Uint8Array([0xc0, 0])), 15000); up?.(); }
        else if (type === 3) { const n = body[0] << 8 | body[1]; try { got(body.slice(2 + n)); } catch (x) { console.warn('relay', x); } }
      }
    };
  }
  publish(topic, bytes) { if (this.ws.readyState === 1) this.ws.send(packet(0x30, str(topic), bytes)); }
  close() { this.over = true; this.ready = false; clearInterval(this.beat); setTimeout(() => this.ws.close(), 200); } // lets the goodbye out first
}

// Behaves like a PeerJS connection, so room.js treats both kinds alike. Important messages are numbered, repeated until confirmed, and delivered in order.
class Way {
  constructor(put, line) {
    this.relay = true; this.open = false; this.ears = {}; this.put = put; this.line = line; this.sent = new Map(); this.held = new Map(); this.out = this.want = 0; this.heard = performance.now();
    const ws = line.ws; this.fast = { get readyState() { return ws.readyState === 1 ? 'open' : 'closed'; }, get bufferedAmount() { return ws.bufferedAmount; }, send: d => typeof d === 'string' ? put(TEXT, enc.encode(d)) : put(BYTES, new Uint8Array(d)) };
    this.timer = setInterval(() => { const now = performance.now(); if (now - this.heard > 12000) return this.close(); for (const [n, q] of this.sent) if (now - q.t > 700) { q.t = now; put(DATA, q.b); } }, 250);
  }
  on(k, f) { (this.ears[k] ??= []).push(f); } tell(k, v) { for (const f of this.ears[k] ?? []) f(v); }
  begin() { if (this.open || this.over) return; this.open = true; this.tell('open'); }
  send(m) { if (!this.open) return; const n = this.out++, b = glue([n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255], enc.encode(JSON.stringify(m))); this.sent.set(n, { b, t: performance.now() }); this.put(DATA, b); }
  take(kind, d) {
    if (this.over) return; this.heard = performance.now(); const num = () => (d[0] << 24 | d[1] << 16 | d[2] << 8 | d[3]) >>> 0;
    if (kind === DATA) { const n = num(); if (n >= this.want && this.held.size < 400) this.held.set(n, d.slice(4)); const ready = []; while (this.held.has(this.want)) { ready.push(this.held.get(this.want)); this.held.delete(this.want++); } const w = this.want; this.put(ACK, [w >>> 24, w >> 16 & 255, w >> 8 & 255, w & 255]); for (const b of ready) this.tell('data', JSON.parse(dec.decode(b))); }
    else if (kind === ACK) { const w = num(); for (const n of this.sent.keys()) if (n < w) this.sent.delete(n); }
    else if (kind === TEXT) this.tell('fast', JSON.parse(dec.decode(d))); else if (kind === BYTES) this.tell('fast', { bin: d }); else if (kind === BYE) this.end();
  }
  end() { if (this.over) return; this.over = true; this.open = false; clearInterval(this.timer); this.gone?.(); this.tell('close'); }
  close() { if (this.over) return; this.put(BYE, []); this.end(); }
}

// Host: wait for guests on every server. met(way) for each one.
export function host(name, met) {
  let off = false; const lines = []; SERVERS.forEach((url, i) => { const ways = new Map(), open = (pause = 3000) => {
    if (off) return; const line = lines[i] = new Line(url, `kavmaga/${name}/host`, b => {
      const id = dec.decode(b.subarray(0, ID)), kind = b[ID]; if (!/^[a-z2-7]{12}$/.test(id)) return; let w = ways.get(id);
      if (kind === HELLO) { if (!w) { if (ways.size >= CROWD) return; w = new Way((k, d) => line.publish(`kavmaga/${name}/${id}`, glue([k], d)), line); w.gone = () => ways.delete(id); ways.set(id, w); met(w); } w.put(WELCOME, []); w.begin(); w.heard = performance.now(); } else w?.take(kind, b.subarray(ID + 1));
    }, () => { pause = 3000; }, () => { for (const w of [...ways.values()]) w.end(); setTimeout(() => open(Math.min(60000, pause * 2)), pause); });
  }; open(); });
  return { close() { off = true; for (const l of lines) l?.close(); } };
}
// Guest: a connection to the host of `name`, through the first server that answers
export function call(name) {
  const id = newId(), me = enc.encode(id); let way = null, tries = 0, over = false; const ears = [], self = { on: (k, f) => { ears.push([k, f]); const w = way; w?.on(k, v => f(v, w)); }, close: () => { over = true; clearInterval(knock); way?.close(); line?.close(); } }; let line, knock;
  const dial = () => {
    if (over || tries >= SERVERS.length) return; const mine = line = new Line(SERVERS[tries++], `kavmaga/${name}/${id}`, b => { if (b[0] === WELCOME) { clearInterval(knock); w.heard = performance.now(); w.begin(); } else w.take(b[0], b.subarray(1)); },
      () => { const hello = () => mine.publish(`kavmaga/${name}/host`, glue(me, [HELLO])); hello(); let n = 0; knock = setInterval(() => { if (++n > 5) { clearInterval(knock); if (!w.open) { w.over = true; clearInterval(w.timer); mine.close(); dial(); } } else hello(); }, 700); }, () => { clearInterval(knock); if (w.open) w.end(); else { w.over = true; clearInterval(w.timer); dial(); } });
    const w = way = new Way((k, d) => mine.publish(`kavmaga/${name}/host`, glue(me, [k], d)), mine); w.gone = () => mine.close(); for (const [k, f] of ears) w.on(k, v => f(v, w));
  }; dial(); return self;
}
