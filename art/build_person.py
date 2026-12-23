"""Packs an extra character for the game. The source stays untouched; the result keeps its file names.
Run: python art/build_person.py "דמויות להוספה/אריה"      ->  assets/characters/<id>/<id>-v8.glb and the -mobile one
Source: the folder's character.json and models/*.glb (glTF, Y up, +Z front, metres, joints named Hips, Spine, Chest … with no turn at rest, clips Idle/Walk/Run/Talk/Wave).
What it does: dozens of small meshes with 25 materials become a few (the plain colours move into the vertices), fingers get joints, a light version for the distance and one that only throws the shadow,
shade in the corners, a team mark, arms for the first-person view, small textures and small numbers. The clips and the faces (morph targets) are copied as they are."""
import io, json, os, struct, sys, time
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); POOL = ThreadPoolExecutor(3); T0 = time.time(); SC = 2.2
def log(*a): print(f'{time.time()-T0:5.1f}s', *a, flush=True)
unit = lambda v: v/np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
smooth = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))
linear = lambda c: np.where(c <= .04045, c/12.92, ((c+.055)/1.055)**2.4)

class Source:
    TYPE = {5126: '<f4', 5123: '<u2', 5121: 'u1', 5125: '<u4', 5122: '<i2', 5120: 'i1'}; SIZE = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
    def __init__(s, path): b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; s.j = json.loads(b[20:20+n]); s.b = b[28+n:]
    def raw(s, view, type_, n, off=0): return np.frombuffer(s.b, type_, n, s.j['bufferViews'][view].get('byteOffset', 0)+off)
    def get(s, i):
        a = s.j['accessors'][i]; c = s.SIZE[a['type']]; t = s.TYPE[a['componentType']]
        if 'bufferView' in a: assert not s.j['bufferViews'][a['bufferView']].get('byteStride'); r = s.raw(a['bufferView'], t, a['count']*c, a.get('byteOffset', 0)).reshape(-1, c)
        else: r = np.zeros((a['count'], c), t)
        if 'sparse' in a: p = a['sparse']; r = r.copy(); r[s.raw(p['indices']['bufferView'], s.TYPE[p['indices']['componentType']], p['count'], p['indices'].get('byteOffset', 0))] = s.raw(p['values']['bufferView'], t, p['count']*c, p['values'].get('byteOffset', 0)).reshape(-1, c)
        return r
    def image(s, name): im = next(i for i in s.j['images'] if i['name'] == name); v = s.j['bufferViews'][im['bufferView']]; o = v.get('byteOffset', 0); return Image.open(io.BytesIO(s.b[o:o+v['byteLength']]))

def turn(q): x, y, z, w = np.array(q, float)/np.linalg.norm(q); return np.array([[1-2*(y*y+z*z), 2*(x*y-w*z), 2*(x*z+w*y)], [2*(x*y+w*z), 1-2*(x*x+z*z), 2*(y*z-w*x)], [2*(x*z-w*y), 2*(y*z+w*x), 1-2*(x*x+y*y)]])
def quat(m):
    k = np.array([[m[0, 0]-m[1, 1]-m[2, 2], 0, 0, 0], [m[0, 1]+m[1, 0], m[1, 1]-m[0, 0]-m[2, 2], 0, 0], [m[0, 2]+m[2, 0], m[1, 2]+m[2, 1], m[2, 2]-m[0, 0]-m[1, 1], 0], [m[2, 1]-m[1, 2], m[0, 2]-m[2, 0], m[1, 0]-m[0, 1], m[0, 0]+m[1, 1]+m[2, 2]]])/3; w, v = np.linalg.eigh(k); q = v[:, -1]; return q if q[3] >= 0 else -q

def pieces(n, F):  # which vertices hang together
    p = np.arange(n)
    while True:
        q = p.copy(); m = p[F].min(1)
        for k in range(3): np.minimum.at(q, F[:, k], m)
        q = q[q]
        if (q == p).all(): return p
        p = q

def cut(tris, side):  # keeps the part of each triangle where side() is positive
    out = []
    for t in tris:
        d = side(t); p = []
        for k in range(3):
            if d[k] >= 0: p.append(t[k])
            if d[k]*d[k-2] < 0: p.append(t[k]+(t[k-2]-t[k])*d[k]/(d[k]-d[k-2]))
        out += [np.stack([p[0], p[k], p[k+1]]) for k in range(1, len(p)-1)]
    return out

FINGERS = ['Index', 'Middle', 'Ring', 'Pinky']
def fingers(P, F, wrist, side, J, joints):
    """The hand has one joint. Finds the four fingers and the thumb by their shape, adds two joints to each, and shares the vertices between them."""
    sg = 1 if side == 'Left' else -1; Q = P*[sg, 1, 1]; w = wrist*[sg, 1, 1]; W = np.zeros((len(P), len(J)+10)); hand = J.index(side+'Hand'); W[:, hand] = 1; base = len(J); names = []
    _, first, inv = np.unique(np.round(Q, 5), axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); V = Q[first]; G = inv[F]
    drop = w[1]-.111; low = V[:, 1] < drop; c = pieces(len(V), G[low[G].all(1)]); ids = [i for i in np.unique(c[low]) if (c == i).sum() > 12]; ids.sort(key=lambda i: -V[c == i][:, 2].mean()); assert len(ids) == 4, ids
    axis0 = unit(np.mean([V[c == i].mean(0) for i in ids], 0)-w)
    def chain(name, pts, root, k):   # two joints: at the root and in the middle; weights change over about a centimetre
        tip = pts[np.argmax(np.linalg.norm(pts-root, axis=1))]; L = np.linalg.norm(tip-root); names.append((side+name+'1', root)); r = np.linalg.norm(pts-root, axis=1); ring = pts[abs(r-L*.5) < L*.08]; mid = ring.mean(0); names.append((side+name+'2', mid)); return unit(mid-root), unit(tip-mid), mid
    for f, i in enumerate(ids):
        pts = V[c == i]; top = pts[pts[:, 1] > pts[:, 1].max()-.006].mean(0); d = unit(top-w); root = top+unit(d+[0, .3, 0])*.012; a, b, mid = chain(FINGERS[f], pts, root, f)
        own = np.zeros(len(V), bool); own[c == i] = True; near = own | ((np.linalg.norm((V-root)-((V-root)@a)[:, None]*a, axis=1) < .0125) & (V[:, 1] < root[1]+.012) & ~low); t = (V-root)@a; u = (V-mid)@unit(a+b); k1 = smooth(-.008, .010, t)*near; k2 = smooth(-.006, .006, u)*near*own
        W[:, base+f*2] = (k1*(1-k2))[inv]; W[:, base+f*2+1] = (k1*k2)[inv]; W[:, hand] -= k1[inv]
    # thumb: whatever stands away from the palm on the inner side
    end = V[V[:, 1] > drop+.012]; end = end[np.argmin(end[:, 0])]; root = w+[-.004, -.045, .018]; a = unit(end-root); far = np.linalg.norm(end-root); t = (V-root)@a; off = np.linalg.norm((V-root)-t[:, None]*a, axis=1); near = (V[:, 1] > drop+.004) & (off < .021) & (t > -.004); mid = root+a*far*.56; ring = V[near & (abs(t-far*.56) < .005)]; mid = ring.mean(0) if len(ring) else mid
    names += [(side+'Thumb1', root), (side+'Thumb2', mid)]; k1 = smooth(.008, .034, t)*near; k2 = smooth(-.006, .007, (V-mid)@a)*near; W[:, base+8] = (k1*(1-k2))[inv]; W[:, base+9] = (k1*k2)[inv]; W[:, hand] -= k1[inv]; W = np.maximum(W, 0)
    joints += [(n, p*[sg, 1, 1], side+'Hand' if n.endswith('1') else n[:-1]+'1') for n, p in names]; return W

# --- shade in corners, seen from 60 directions ---
def shade(parts):
    rng = np.random.default_rng(3); pts = []
    for V, F in parts: a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]; n = np.ceil(np.linalg.norm(np.cross(b-a, c-a), axis=1)/2/.003**2*1.6).astype(int)+1; i = np.repeat(np.arange(len(F)), n); u = rng.random((len(i), 2)); f = u.sum(1) > 1; u[f] = 1-u[f]; pts.append(a[i]+(b-a)[i]*u[:, :1]+(c-a)[i]*u[:, 1:]); pts.append(V)
    O = np.concatenate(pts).astype(np.float32); k = np.arange(60)+.5; y = 1-1.55*k/60; h = k*2.39996; D = np.stack([np.sqrt(1-y**2)*np.cos(h), y, np.sqrt(1-y**2)*np.sin(h)], 1).astype(np.float32); N = 480
    def frame(d): a = unit(np.cross((.31, .2, .93), d)); return a.astype(np.float32), np.cross(d, a).astype(np.float32)
    def cell(d, p): a, b = frame(d); q = p-np.float32([0, .95, 0]); return np.clip((q@a+1.2)/.005, 0, N-1).astype(np.int64)*N+np.clip((q@b+1.2)/.005, 0, N-1).astype(np.int64)
    def deep(d): z = np.full(N*N, -9, np.float32); np.maximum.at(z, cell(d, O), O@d); return z
    Z = list(POOL.map(deep, D))
    def light(P, M):
        P = P.astype(np.float32); M = unit(M).astype(np.float32); q = P+M*.007; one = lambda i: (lambda c: (c*(Z[i][cell(D[i], q)] <= q@D[i]+.009), c))(np.maximum(M@D[i], 0)*(1 if D[i][1] > -.1 else .55)); s = list(POOL.map(one, range(len(D)))); return sum(a for a, _ in s)/np.maximum(sum(c for _, c in s), 1e-6)
    return light

def cluster(parts, cell, uv=12):  # light version: vertices in one small box, facing the same way, become one
    out = []
    for V, N, U, W, C, F in parts:
        a = abs(N).argmax(1); key = np.concatenate([np.floor(V/cell), np.floor(U*uv), a[:, None]*2+(np.take_along_axis(N, a[:, None], 1) > 0)], 1); _, inv, n = np.unique(key, axis=0, return_inverse=True, return_counts=True); inv = inv.ravel(); m = lambda x: np.stack([np.bincount(inv, x[:, k])/n for k in range(x.shape[1])], 1)
        f = inv[F]; f = np.unique(f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])], axis=0)
        if len(f): out.append((m(V), unit(m(N)), m(U), m(W), m(C), f))
    return out

def build(folder, name, fine, out, big):
    S = Source(os.path.join(folder, 'models', name)); j = S.j; arms = Source(fine) if fine else S; sk = j['skins'][0]; J = [j['nodes'][i]['name'] for i in sk['joints']]; up = {c: i for i, n in enumerate(j['nodes']) for c in n.get('children', [])}; REST = np.linalg.inv(S.get(sk['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1).astype(float))
    joints = [(J[k], REST[k][:3, 3], j['nodes'][up[sk['joints'][k]]].get('name')) for k in range(len(J))]; joints = [(n, p, u if u in J else None) for n, p, u in joints]; at = {n: p for n, p, _ in joints}
    tex = {n: linear(np.asarray(S.image(n).convert('RGB'), float)/255) for n in ('Olive ripstop',)}; dot = np.array([.5, .5]); h, w_ = tex['Olive ripstop'].shape[:2]; texel = tex['Olive ripstop'][int(dot[1]*h), int(dot[0]*w_)]
    GLOSS = {'Shoe_Black': .34, 'Buckle': .5, 'Button': .4, 'Glasses_Frame': .6, 'Kneepad_Shell': .22, 'Laces': .1, 'Sole': .08, 'Helmet_Liner': .05, 'Teeth': .6, 'Gums': .5, 'Tongue': .4, 'Lashes': .05}
    P = {}; extra = []; total = 0
    def read(src, m, q):
        a = q['attributes']; mat = src.j['materials'][q['material']]; V = src.get(a['POSITION']).astype(float); N = src.get(a['NORMAL']).astype(float); F = src.get(q['indices']).astype(int).reshape(-1, 3); ji, wt = src.get(a['JOINTS_0']), src.get(a['WEIGHTS_0']).astype(float)
        order = [src.j['nodes'][i]['name'] for i in src.j['skins'][0]['joints']]; W = np.zeros((len(V), len(J)+20)); np.add.at(W, (np.arange(len(V))[:, None], np.array([J.index(n) for n in order])[ji]), wt); W /= W.sum(1, keepdims=True)
        if m['name'] in ('Hand_L', 'Hand_R'):
            side = 'Left' if m['name'][-1] == 'L' else 'Right'; found = []; H = fingers(V, F, at[side+'Hand'], side, J, found); W[:] = 0; W[:, :len(J)] = H[:, :len(J)]; o = len(J)+(0 if side == 'Left' else 10); W[:, o:o+10] = H[:, len(J):]
            if not any(n == found[0][0] for n, _, _ in extra): extra.extend(found)
        f = np.array(mat['pbrMetallicRoughness'].get('baseColorFactor', [1, 1, 1, 1])[:3]); tiled = 'baseColorTexture' in mat['pbrMetallicRoughness'] and mat['name'] not in ('Skin_Face', 'Eye', 'Hair_Strands')
        U = src.get(a['TEXCOORD_0']).astype(float) if 'TEXCOORD_0' in a and (tiled or mat['name'] in ('Skin_Face', 'Eye', 'Hair_Strands')) else np.tile(dot, (len(V), 1)); g = GLOSS.get(mat['name'], .04)
        C = np.concatenate([np.tile(f if tiled or mat['name'] in ('Skin_Face', 'Eye', 'Hair_Strands') else f/texel, (len(V), 1)), np.full((len(V), 1), g)], 1)
        if 'COLOR_0' in a: C[:, :3] *= src.get(a['COLOR_0'])[:, :3]
        T = [src.get(t['POSITION']).astype(float) for t in q.get('targets', [])]; return mat['name'], [V, N, U, W, C, F], T
    morph = {}
    for m in j['meshes']:
        for q in m['primitives']:
            mat, p, T = read(S, m, q); n = m['name']; strap = bool(T) and n != 'Head'
            to = 'hands' if n.startswith('Hand_') else 'eyes' if mat == 'Eye' else 'hair' if mat == 'Hair_Strands' else 'lens' if mat == 'Glasses_Lens' else 'team' if n == 'Helmet_Band' else 'strap' if strap else 'face' if mat == 'Skin_Face' else 'mouth' if n == 'Head' else 'gear'
            P.setdefault(to, []).append(p); names = m.get('extras', {}).get('targetNames', []); T and morph.setdefault(to, (names, []))[1].append(T); total += len(p[5])
            if n == 'Shirt' and to == 'gear': shirt = p
    joints += extra; log(name, 'source triangles', total, {k: sum(len(p[5]) for p in v) for k, v in P.items()})
    light = shade([(p[0], p[5]) for k in ('gear', 'face', 'hands', 'team') for p in P[k]])
    for k, lo in (('gear', .34), ('strap', .5), ('team', .6), ('face', .45), ('hands', .5), ('mouth', .35)):
        for p in P[k]: p[4][:, :3] *= (lo+(1-lo)*np.clip(light(p[0], p[1])*1.12, 0, 1))[:, None]
    # arm bands in the team's colour, laid on the sleeves
    V, N, U, W, C, F = shirt
    for s in ('Left', 'Right'):
        a, b = at[s+'UpperArm'], at[s+'LowerArm']; d = unit(b-a); t = (V-a)@d/np.linalg.norm(b-a); own = W[:, J.index(s+'UpperArm')]+W[:, J.index(s+'LowerArm')] > .6; tri = [np.concatenate([V, unit(N), U, W, C], 1)[q] for q in F[own[F].all(1) & (t[F].max(1) > .40) & (t[F].min(1) < .66)]]
        tri = cut(cut(tri, lambda x: (x[:, :3]-a)@d/np.linalg.norm(b-a)-.42), lambda x: .62-(x[:, :3]-a)@d/np.linalg.norm(b-a)); K = np.concatenate(tri); _, first, f = np.unique(np.round(K[:, :3], 5), axis=0, return_index=True, return_inverse=True); K = K[first]; f = f.reshape(-1, 3); f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]; n = W.shape[1]; v, m, u, w, c = np.split(K, [3, 6, 8, 8+n], 1)
        c[:, :3] /= np.array(j['materials'][next(q['material'] for m in j['meshes'] if m['name'] == 'Shirt' for q in m['primitives'])]['pbrMetallicRoughness']['baseColorFactor'][:3]); P['team'].append([v+unit(m)*.006, m, u, w, c, f])
    for p in P['team'][:1]: p[4][:, :3] /= np.array(next(m for m in j['materials'] if m['name'] == 'Webbing')['pbrMetallicRoughness']['baseColorFactor'][:3])
    # first person: sleeves and hands of the fine model
    P['sleeves'], P['fp'] = [], []
    for m in arms.j['meshes']:
        if m['name'] in ('Shirt', 'Cuff_L', 'Cuff_R', 'Hand_L', 'Hand_R'):
            for q in m['primitives']:
                _, p, _ = read(arms, m, q); V, N, U, W, C, F = p; C[:, :3] *= (.55+.45*np.clip(light(V, N)*1.12, 0, 1))[:, None]
                if m['name'] == 'Shirt': k = sum(W[:, J.index(s+b)] for s in ('Left', 'Right') for b in ('UpperArm', 'LowerArm')) > .5; f = F[k[F].all(1)]; i, f = np.unique(f, return_inverse=True); p = [V[i], N[i], U[i], W[i], C[i], f.reshape(-1, 3)]
                P['fp' if m['name'].startswith('Hand') else 'sleeves'].append(p)
    # far away, and the shadow. The skin of the far version takes its colour from the same picture
    P['lod_gear'] = cluster(P['gear']+P['strap'], .034, 1); P['lod_face'] = cluster(P['face'], .02, 10); P['lod_hands'] = cluster(P['hands'], .019); P['lod_team'] = cluster(P['team'], .03, 1); flat = [(p[0], p[1], p[2]*0, p[3], p[4], p[5]) for k in ('gear', 'face', 'hands') for p in P[k]]; P['shadow'] = cluster(flat, .085)
    log('light versions', {k: sum(len(p[5]) for p in P[k]) for k in ('lod_gear', 'lod_face', 'lod_hands', 'lod_team', 'shadow')})
    write(out, S, P, morph, joints, big)

def write(out, S, P, morph, joints, big):
    blob = bytearray(); views, acc = [], []
    def view(b, target=None, stride=None):
        while len(blob) % 4: blob.append(0)
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(b), **({'target': target} if target else {}), **({'byteStride': stride} if stride else {})}); blob.extend(b); return len(views)-1
    def accessor(a, ct, ty, target=None, mm=False, norm=False):
        pad = -a[0].nbytes % 4 if target == 34962 else 0; r = np.concatenate([a, np.zeros((len(a), pad//a.itemsize), a.dtype)], 1) if pad else a; d = {'bufferView': view(r.tobytes(), target, r[0].nbytes if pad else None), 'componentType': ct, 'count': len(a), 'type': ty}
        if mm: d.update(min=np.atleast_1d(a.min(0)).tolist(), max=np.atleast_1d(a.max(0)).tolist())
        if norm: d['normalized'] = True
        acc.append(d); return len(acc)-1
    def web(name, size, q, alpha=False): im = S.image(name).convert('RGBA' if alpha else 'RGB'); im = im.resize(size, Image.LANCZOS) if im.size != size else im; b = io.BytesIO(); im.save(b, 'WEBP', quality=q, method=4, exact=alpha, alpha_quality=80); return b.getvalue()
    TEX = {'cloth': web('Olive ripstop', (256, 256), 92), 'cloth_n': web('Woven threads', (256, 256), 93), 'skin': web('skin', (2048, 2048) if big else (1024, 1024), 90), 'skin_n': web('skin_n', (1024, 1024), 88) if big else web('skin_n', (512, 512), 90), 'eyes': web('eye', (256, 256), 92), 'hair': web('hair', (1024, 512), 82, True)}
    images = [{'bufferView': view(b), 'mimeType': 'image/webp', 'name': k} for k, b in TEX.items()]; tx = lambda k, **o: {'index': list(TEX).index(k), **o}
    def mat(n, col=None, nrm=None, ns=1, r=.9, **o): return {'name': n, 'pbrMetallicRoughness': {'metallicFactor': 0, 'roughnessFactor': r, **({'baseColorTexture': tx(col)} if col else {}), **o.pop('pbr', {})}, **({'normalTexture': tx(nrm, scale=ns)} if nrm else {}), **o}
    MATS = [mat('gear', 'cloth', 'cloth_n', .65, .95, doubleSided=True), mat('team', 'cloth', 'cloth_n', .65, .95, doubleSided=True), mat('skin', 'skin', 'skin_n', 1, .6), mat('eyes', 'eyes', r=.16), mat('hair', 'hair', r=.92, doubleSided=True, alphaMode='MASK', alphaCutoff=.38), mat('lens', r=.1, doubleSided=True, alphaMode='BLEND', pbr={'baseColorFactor': [.021, .023, .027, .045]}), mat('shadow')]
    use = {'gear': 'gear', 'strap': 'gear', 'team': 'team', 'face': 'skin', 'mouth': 'gear', 'hands': 'skin', 'eyes': 'eyes', 'hair': 'hair', 'lens': 'lens', 'sleeves': 'gear', 'fp': 'skin', 'lod_gear': 'gear', 'lod_team': 'team', 'lod_face': 'skin', 'lod_hands': 'skin', 'shadow': 'shadow'}
    # hands have a plain colour: they use a quiet spot of the skin picture, brought to that colour
    im = linear(np.asarray(S.image('skin').convert('RGB').resize((512, 512)), float)/255); spot = np.array([.75, .70]); tone = im[int(spot[1]*512)-6:int(spot[1]*512)+6, int(spot[0]*512)-6:int(spot[0]*512)+6].reshape(-1, 3).mean(0); cloth = linear(np.asarray(S.image('Olive ripstop').convert('RGB'), float)/255); texel = cloth[cloth.shape[0]//2, cloth.shape[1]//2]
    for k in ('hands', 'fp', 'lod_hands'):
        for i, p in enumerate(P[k]): p = list(p); p[4] = p[4].copy(); p[4][:, :3] *= texel/tone; p[2] = np.tile(spot, (len(p[0]), 1)); P[k][i] = p
    P['lod_skin'] = P.pop('lod_face')+P.pop('lod_hands'); use['lod_skin'] = 'skin'
    nodes = [{'name': n, 'translation': (p-(next(q for m, q, _ in joints if m == u) if u else 0)).tolist()} for n, p, u in joints]; idx = {n: i for i, (n, _, _) in enumerate(joints)}
    for n, _, u in joints:
        if u: nodes[idx[u]].setdefault('children', []).append(idx[n])
    ib = np.tile(np.diag([SC, SC, SC, 1.]), (len(joints), 1, 1)); ib[:, 3, :3] = [-p for _, p, _ in joints]; skin = {'inverseBindMatrices': accessor(ib.astype(np.float32).reshape(-1, 16), 5126, 'MAT4'), 'joints': list(range(len(joints))), 'skeleton': 0}
    meshes = []; roots = [0]
    for k, ps in P.items():
        o = 0; A = [[] for _ in range(6)]
        for p in ps: [A[i].append(p[i]) for i in range(5)]; A[5].append(p[5]+o); o += len(p[0])
        V, N, U, W, C, F = [np.concatenate(a) for a in A]; ix = np.argsort(-W, 1)[:, :4]; w4 = np.take_along_axis(W, ix, 1); w4 /= w4.sum(1, keepdims=True); w8 = np.floor(w4*255+.5).astype(int); w8[:, 0] += 255-w8.sum(1); ix[w8 == 0] = 0
        a = {'POSITION': accessor(np.round(V/SC*32767).astype(np.int16), 5122, 'VEC3', 34962, True, True), 'NORMAL': accessor(np.round(unit(N)*127).astype(np.int8), 5120, 'VEC3', 34962, norm=True), 'JOINTS_0': accessor(ix.astype(np.uint8), 5121, 'VEC4', 34962), 'WEIGHTS_0': accessor(w8.astype(np.uint8), 5121, 'VEC4', 34962, norm=True)}
        if use[k] != 'shadow': a['TEXCOORD_0'] = accessor(U.astype(np.float32), 5126, 'VEC2', 34962) if use[k] in ('gear', 'team') else accessor(np.round(np.clip(U, 0, 1)*65535).astype(np.uint16), 5123, 'VEC2', 34962, norm=True)
        if use[k] in ('gear', 'team', 'skin'): a['COLOR_0'] = accessor(np.round(np.clip(C, 0, 1)*65535).astype(np.uint16), 5123, 'VEC4', 34962, norm=True)
        wide = len(V) > 65535; pr = {'attributes': a, 'indices': accessor(F.ravel().astype(np.uint32 if wide else np.uint16), 5125 if wide else 5123, 'SCALAR', 34963), 'material': next(i for i, m in enumerate(MATS) if m['name'] == use[k])}; me = {'name': k, 'primitives': [pr]}
        if k in morph:
            names, sets = morph[k]; pr['targets'] = []; me['extras'] = {'targetNames': names}
            for t in range(len(names)):
                D = np.round(np.concatenate([s[t] for s in sets])/SC*32767).astype(np.int16); i = np.flatnonzero(abs(D).max(1) > 0)
                if not len(i): i = np.array([0])
                acc.append({'componentType': 5122, 'normalized': True, 'count': len(D), 'type': 'VEC3', 'min': np.minimum(D.min(0), 0).tolist(), 'max': np.maximum(D.max(0), 0).tolist(), 'sparse': {'count': len(i), 'indices': {'bufferView': view(i.astype(np.uint16).tobytes()), 'componentType': 5123}, 'values': {'bufferView': view(D[i].tobytes())}}}); pr['targets'].append({'POSITION': len(acc)-1})
        meshes.append(me); nodes.append({'name': 'mesh_'+k, 'mesh': len(meshes)-1, 'skin': 0}); roots.append(len(nodes)-1); print(f'    {k}: {len(V)} verts, {len(F)} tris')
    # the clips. In the source every joint has its own turn at rest; here a joint at rest is not turned at all, so the turns are worked out again: measured from the person first, then from the joint above
    clips = []; sj = S.j; up = {c: i for i, n in enumerate(sj['nodes']) for c in n.get('children', [])}; order = [next(i for i, n in enumerate(sj['nodes']) if n['name'] == m) for m, _, _ in joints if any(n['name'] == m for n in sj['nodes'])]
    def local(n, o): t, r, z = (o.get(k, n.get(k, d)) for k, d in (('translation', [0, 0, 0]), ('rotation', [0, 0, 0, 1]), ('scale', [1, 1, 1]))); M = np.eye(4); M[:3, :3] = turn(r)*np.array(z); M[:3, 3] = t; return M
    def world(over): W = {}; f = lambda i: W[i] if i in W else W.setdefault(i, (f(up[i]) if i in up else np.eye(4))@local(sj['nodes'][i], over.get(i, {}))); [f(i) for i in order]; return W
    still = world({})
    for an in sj['animations']:
        time = max((S.get(q['input'])[:, 0].astype(float) for q in an['samplers']), key=len); K = []
        for c in an['channels']: q = an['samplers'][c['sampler']]; x, y = S.get(q['input'])[:, 0].astype(float), S.get(q['output']).astype(float); assert len(x) < 3 or (np.array_equal(x, time) and q.get('interpolation', 'LINEAR') == 'LINEAR'), (an['name'], c, len(x)); K.append((c['target']['node'], c['target']['path'], np.stack([np.interp(time, x, y[:, k]) for k in range(y.shape[1])], 1)))
        Q = {i: [] for i in order}; H = []
        for f in range(len(time)):
            over = {}; [over.setdefault(n, {}).__setitem__(k, v[f]) for n, k, v in K]; W = world(over); D = {i: W[i][:3, :3]@still[i][:3, :3].T for i in order}; H.append(W[order[0]][:3, 3])
            for i in order: q = quat((D[up[i]].T if up.get(i) in D else np.eye(3))@D[i]); Q[i].append(q if not Q[i] or q@Q[i][-1] >= 0 else -q)
        t = accessor(time.astype(np.float32)[:, None], 5126, 'SCALAR', mm=True); ch, sm = [], []
        for n, path, v, kind in [(idx[sj['nodes'][i]['name']], 'rotation', np.array(Q[i]), 'VEC4') for i in order]+[(0, 'translation', np.array(H), 'VEC3')]: sm.append({'input': t, 'output': accessor(v.astype(np.float32), 5126, kind), 'interpolation': 'LINEAR'}); ch.append({'sampler': len(sm)-1, 'target': {'node': n, 'path': path}})
        clips.append({'name': an['name'], 'channels': ch, 'samplers': sm})
    gl = {'asset': {'version': '2.0', 'generator': 'kav-maga build_person.py'}, 'scene': 0, 'scenes': [{'nodes': roots}], 'nodes': nodes, 'meshes': meshes, 'skins': [skin], 'materials': MATS, 'images': images, 'samplers': [{'wrapS': 10497, 'wrapT': 10497, 'magFilter': 9729, 'minFilter': 9987}], 'textures': [{'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': i}}} for i in range(len(images))], 'animations': clips, 'extensionsUsed': ['KHR_mesh_quantization', 'EXT_texture_webp'], 'extensionsRequired': ['KHR_mesh_quantization', 'EXT_texture_webp'], 'accessors': acc, 'bufferViews': views, 'buffers': [{'byteLength': 0}]}
    while len(blob) % 4: blob.append(0)
    gl['buffers'][0]['byteLength'] = len(blob); js = json.dumps(gl).encode(); js += b' '*(-len(js) % 4); os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 28+len(js)+len(blob))+struct.pack('<II', len(js), 0x4E4F534A)+js+struct.pack('<II', len(blob), 0x004E4942)+blob)
    log(os.path.relpath(out, ROOT), (28+len(js)+len(blob))//1024, 'KB', {k: len(v)//1024 for k, v in TEX.items()})

if __name__ == '__main__':
    folder = sys.argv[1]; info = json.load(open(os.path.join(folder, 'character.json'), encoding='utf8')); files = sorted(f for f in os.listdir(os.path.join(folder, 'models')) if f.endswith('.glb')); light_ = next(f for f in files if 'mobile' in f); full = next(f for f in files if 'mobile' not in f); only = sys.argv[2] if len(sys.argv) > 2 else ''
    for f in (light_, full):
        if only and only != ('mobile' if f == light_ else 'full'): continue
        build(folder, f, os.path.join(folder, 'models', full), os.path.join(ROOT, 'assets', 'characters', info['id'], f), f == full)
