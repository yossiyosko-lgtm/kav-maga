"""Builds assets/soldier.glb. Body: MakeHuman (CC0). Uniform, gear, textures and rig reduction: this script.
Run: python art/build_character.py"""
import io, json, os, struct, sys, time
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image, ImageFilter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mhbody
from mhbody import BONES, PARENT
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets'); os.makedirs(OUT, exist_ok=True)
RES = int(os.environ.get('RES', 1536)); FACE = RES*2//3; POOL = ThreadPoolExecutor(4)   # RES=768 gives a quick preview
T0 = time.time(); rng = np.random.default_rng(7); NB = len(BONES); BI = {b: i for i, b in enumerate(BONES)}
def log(*a): print(f'{time.time()-T0:5.1f}s', *a, flush=True)

# ---------- helpers ----------
LAT = rng.random((64, 64, 64)).astype(np.float32)
LF = LAT.ravel()
def _noise(p):
    fl = np.floor(p); f = (p-fl).astype(np.float32); i = fl.astype(np.int32) & 63; j = (i+1) & 63; f = f*f*(3-2*f); x, y, z = f[:, 0], f[:, 1], f[:, 2]
    x0, x1, y0, y1, z0, z1 = i[:, 0] << 12, j[:, 0] << 12, i[:, 1] << 6, j[:, 1] << 6, i[:, 2], j[:, 2]; g = LF.take
    lx = lambda a: (lambda u, v: u+(v-u)*x)(g(x0+a), g(x1+a)); a, b, c, d = lx(y0+z0), lx(y1+z0), lx(y0+z1), lx(y1+z1); a += (b-a)*y; c += (d-c)*y; return a+(c-a)*z
def noise(p):                                             # threaded value noise
    p = np.asarray(p); sh = p.shape[:-1]; q = p.reshape(-1, 3)
    return (_noise(q) if len(q) < 60000 else np.concatenate(list(POOL.map(_noise, [q[k:k+60000] for k in range(0, len(q), 60000)])))).reshape(sh)
def fbm(p, o=4):
    return sum(noise(p*2**k+k*17.3)*.5**k for k in range(o))/(2-.5**(o-1))
unit = lambda v: v/np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
smooth = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))
def vnormals(V, F):
    n = np.cross(V[F[:, 1]]-V[F[:, 0]], V[F[:, 2]]-V[F[:, 0]]); N = np.zeros_like(V)
    for k in range(3): np.add.at(N, F[:, k], n)
    return unit(N)
def tri(Q): return np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]])
def edges(Q):
    e = np.concatenate([Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]], Q[:, [3, 0]]]); u, inv, c = np.unique(np.sort(e, 1), axis=0, return_inverse=True, return_counts=True); return u, inv.ravel(), c
def laplace(V, Q, it, lam=.5):
    E, _, c = edges(Q); V = V.copy(); bnd = np.zeros(len(V), bool); bnd[E[c == 1]] = True
    A = E[c == 1]; I = E
    for _ in range(it):
        S = np.zeros_like(V); n = np.zeros(len(V))
        for a, b, sel in ((I[:, 0], I[:, 1], None), (I[:, 1], I[:, 0], None)):
            ok = ~bnd[a]; np.add.at(S, a[ok], V[b[ok]]); np.add.at(n, a[ok], 1)
        for a, b in ((A[:, 0], A[:, 1]), (A[:, 1], A[:, 0])): np.add.at(S, a, V[b]); np.add.at(n, a, 1)
        m = n > 0; V[m] += lam*(S[m]/n[m, None]-V[m])
    return V
def subdivide(Q, *attrs):
    E, inv, _ = edges(Q); nv = len(attrs[0]); nq = len(Q); e = (inv.reshape(4, nq)+nv).T; c = np.arange(nq)+nv+len(E)
    out = [np.concatenate([a, a[E].mean(1), a[Q].mean(1)]) for a in attrs]
    return np.concatenate([np.stack([Q[:, k], e[:, k], c, e[:, k-1]], 1) for k in range(4)]), out
prims = {}
def add(mat, V, F, UV, W, C=(1, 1, 1), N=None):
    V = np.asarray(V, float); F = np.asarray(F); N = vnormals(V, F) if N is None else N
    C = np.asarray(C, float); C = np.broadcast_to(C if C.shape[-1] == 4 else np.concatenate([C, np.full(C.shape[:-1]+(1,), .5 if C.ndim == 1 and C.max() < .1 else .1)], -1), (len(V), 4)); W = np.broadcast_to(np.asarray(W, float), (len(V), NB))
    prims.setdefault(mat, []).append((V, N, np.asarray(UV, float), W, C, F))
def bone(*pairs):
    w = np.zeros(NB)
    for b, x in pairs: w[BI[b]] += x
    return w/w.sum()

# ---------- body ----------
MV, VT, G = mhbody.load(); JP, W, marks = mhbody.rig(MV)
Y0 = MV[np.unique([c[0] for f in G['body'] for c in f])][:, 1].min()
M = lambda p: (np.asarray(p, float)-[0, Y0, 0])/10+[0, .022, 0]      # MakeHuman decimetres -> metres, feet on a 22 mm sole
BV = M(MV); JM = {b: M(p) for b, p in JP.items()}; dom = W.argmax(1)
BQ = np.array([[c[0] for c in f] for f in G['body']]); BT = np.array([[c[1] for c in f] for f in G['body']])
# ---------- eyes and eyelids ----------
ev, et, ef = [], [], []
for l in open(mhbody.P('high-poly.obj'), encoding='utf-8'):
    s = l.split()
    if not s: continue
    if s[0] == 'v': ev.append(1)
    elif s[0] == 'vt': et.append([float(s[1]), float(s[2])])
    elif s[0] == 'f': ef.append([[int(x) - 1 for x in c.split('/')[:2]] for c in s[1:]])
sc = np.ones(3); fit = []
for l in open(mhbody.P('high-poly.mhclo'), encoding='utf-8'):
    s = l.split()
    if s and s[0] in ('x_scale', 'y_scale', 'z_scale'): i = 'xyz'.index(s[0][0]); sc[i] = abs(MV[int(s[1]), i]-MV[int(s[2]), i])/float(s[3])
    elif len(s) == 9 and s[0].isdigit(): fit.append([float(x) for x in s])
fit = np.array(fit); ei = fit[:, :3].astype(int); EV = M((MV[ei]*fit[:, 3:6, None]).sum(1)+fit[:, 6:]*sc)
for sd in (-1, 1):                                       # relaxed upper lids and slightly raised lower ones instead of a stare
    ball = EV[EV[:, 0]*sd > 0]; c = (ball.min(0)+ball.max(0))/2; R_ = (ball[:, 0].max()-ball[:, 0].min())/2; d_ = BV-c; dist = np.linalg.norm(d_, axis=1); el = np.arctan2(d_[:, 1], d_[:, 2]); near = np.clip(1-(dist-R_*1.02)/(R_*.75), 0, 1)*(d_[:, 2] > 0)
    turn = near*(np.where(el > .02, .15*np.clip(1-(el-.5)/.9, 0, 1), -.07*np.clip(1+(el+.45)/.9, 0, 1))); ca, sa = np.cos(turn), np.sin(turn); BV[:, 1], BV[:, 2] = np.where(near > 0, c[1]+d_[:, 1]*ca-d_[:, 2]*sa, BV[:, 1]), np.where(near > 0, c[2]+d_[:, 1]*sa+d_[:, 2]*ca, BV[:, 2])
BV[:, 1] -= .0035*np.exp(-((BV[:, 1]-M([0, 8.42, 0])[1])/.010)**2-(np.abs(BV[:, 0])/.05)**2)*(BV[:, 2] > .08)      # lower brow
fdom = dom[BQ]; fc = BV[BQ].mean(1); names = np.array(BONES)
isin = lambda bs: np.isin(fdom, [BI[b] for b in bs])
def split(Q, T):  # unique (vertex, uv) pairs
    k, inv = np.unique(np.stack([Q.ravel(), T.ravel()], 1), axis=0, return_inverse=True); return k[:, 0], k[:, 1], inv.reshape(Q.shape)

# ---------- rasteriser: vertex attributes into UV space ----------
def raster(uv, F, attr, S):
    img = np.zeros((S, S, attr.shape[1]), np.float32); mask = np.zeros((S, S), bool); p = uv*[S, -S]+[-.5, S-.5]
    for f in F:
        a, b, c = p[f]; d = (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
        if abs(d) < 1e-9: continue
        x0, y0 = np.maximum(np.floor(p[f].min(0)).astype(int), 0); x1, y1 = np.minimum(np.ceil(p[f].max(0)).astype(int), S-1)
        X, Y = np.meshgrid(np.arange(x0, x1+1), np.arange(y0, y1+1))
        w1 = ((X-a[0])*(c[1]-a[1])-(Y-a[1])*(c[0]-a[0]))/d; w2 = ((b[0]-a[0])*(Y-a[1])-(b[1]-a[1])*(X-a[0]))/d; w0 = 1-w1-w2
        k = (w0 > -.02) & (w1 > -.02) & (w2 > -.02)
        if k.any(): img[Y[k], X[k]] = np.stack([w0[k], w1[k], w2[k]], 1)@attr[f]; mask[Y[k], X[k]] = True
    return img, mask
def dilate(img, mask, n=10):
    img = img.copy(); mask = mask.copy()
    for _ in range(n):
        for ax, s in ((0, 1), (0, -1), (1, 1), (1, -1)):
            r = np.roll(mask, s, ax); k = r & ~mask; img[k] = np.roll(img, s, ax)[k]; mask |= k
    return img
def normalmap(pos, h, mask, strength=1):
    du = np.linalg.norm(np.gradient(pos, axis=1), axis=2); dv = np.linalg.norm(np.gradient(pos, axis=0), axis=2)
    ok = mask & np.roll(mask, 1, 0) & np.roll(mask, -1, 0) & np.roll(mask, 1, 1) & np.roll(mask, -1, 1) & (du < .02) & (dv < .02)
    gx = np.where(ok, np.gradient(h, axis=1)/np.maximum(du, 1e-5), 0); gy = np.where(ok, np.gradient(h, axis=0)/np.maximum(dv, 1e-5), 0)
    lim = lambda g: np.tanh(g*strength/1.6)*1.6
    return unit(np.stack([-lim(gx), lim(gy), np.ones_like(h)], 2))*.5+.5
def jpg(a, q=90):
    b = io.BytesIO(); Image.fromarray((np.clip(a, 0, 1)*255).astype(np.uint8)).save(b, 'WEBP', quality=q, method=5); return b.getvalue()

def camo(p, fine=True):
    p = np.asarray(p); q = p*[1, 1.7, 1]; warp = (fbm(p*24, 2)[:, None]-.5)*.05; grain = (noise(p*330)-.5)*.055 if fine else 0; q = q+warp; w = .016 if fine else .05
    mix = lambda c, k, t: c*(1-k)+np.array(t)*k; st = lambda f, o, t, oc=4: smooth(t-w, t+w, fbm(q*f+o, oc)+grain)[:, None]; soft = lambda f, o, a, b: smooth(a, b, fbm(q*f+o, 3))[:, None]
    c = np.array([.455, .415, .315])*np.ones((len(p), 1)); c = mix(c, soft(8, 5, .40, .62), [.385, .375, .27]); c = mix(c, st(10, 31, .55), [.29, .30, .205]); c = mix(c, st(13, 67, .60), [.265, .21, .155]); c = mix(c, st(21, 90, .645, 3), [.545, .505, .40]); return mix(c, st(27, 140, .69, 3), [.15, .135, .105])
# ---------- uniform ----------
COLLAR, SHAFT = 1.485, .27
torso = ['hips', 'spine', 'spine1', 'chest', 'neck', 'clavL', 'clavR', 'uarmL', 'uarmR']; limbs = [b+s for b in ('larm', 'uleg', 'lleg') for s in 'LR']
um = isin(torso+limbs).all(1) & ~((fc[:, 1] > COLLAR) & (abs(fc[:, 0]) < .1)) & (fc[:, 1] > SHAFT-.06)
vi, inv = np.unique(BQ[um], return_inverse=True); UQ = inv.reshape(-1, 4); UW = W[vi].copy()
raw = BV[vi]; UV_ = laplace(raw, UQ, 26); N = vnormals(UV_, tri(UQ)); N = unit(laplace(N, UQ, 4))
g = {b: UW[:, BI[b]] for b in BONES}; both = lambda b: g[b+'L']+g[b+'R']
loose = .013+.004*both('uarm')+.010*both('larm')+.015*both('uleg')+.021*both('lleg')
wrist = np.minimum(np.linalg.norm(UV_-JM['handL'], axis=1), np.linalg.norm(UV_-JM['handR'], axis=1)); loose *= .55+.45*smooth(.03, .12, wrist)
UV_ = UV_+N*(loose+np.maximum(0, ((raw-UV_)*N).sum(1)))[:, None]; UV_ = laplace(UV_, UQ, 2)
GROUPS = [('torso', None)]+[(b+s, unit(JM[c+s]-JM[b+s])) for s in 'LR' for b, c in (('uarm', 'larm'), ('larm', 'hand'), ('uleg', 'lleg'), ('lleg', 'foot'))]
GW = np.stack([1-sum(g[n] for n, _ in GROUPS[1:])]+[g[n] for n, _ in GROUPS[1:]], 1)
def folds(p, gw):
    p = p.astype(np.float32); base = 1-abs(2*fbm(p*[9, 7, 9]+fbm(p*6, 2)[..., None]*2.2, 3)-1); h = .0062*base**2; knots = np.zeros(len(p), np.float32)
    for k, (n, d) in enumerate(GROUPS):
        if d is None: d = np.array([0, 1., 0]); near = np.exp(-((p[:, 1]-1.03)/.07)**2)+.7*np.exp(-((np.linalg.norm(p-[0, .86, .05], axis=1))/.14)**2)
        else:
            s = n[-1]; ends = {'uarm': [(JM['larm'+s], .085), (JM['uarm'+s], .09)], 'larm': [(JM['larm'+s], .085), (JM['hand'+s], .07)], 'uleg': [(JM['lleg'+s], .11), (JM['uleg'+s], .13)], 'lleg': [(JM['lleg'+s], .1), (JM['foot'+s]+[0, .2, 0], .13)]}[n[:-1]]
            near = sum(np.exp(-(np.linalg.norm(p-c, axis=1)/r)**2) for c, r in ends)
        m = gw[:, k] > .01
        if not m.any(): continue
        q = p[m]; al = q@d; r = noise(q*7+d*al[:, None]*24+noise(q*11)[:, None]*1.6+k*9); r = 1-abs(2*r-1)
        h[m] += .0165*gw[m, k]*near[m]*r**1.6; knots[m] += gw[m, k]*near[m]
    return h, knots
vv, vt, UQs = split(UQ, BT[um]); vv0 = vv; STx = VT[vt]; S = RES
att, mask = raster(STx, tri(UQs), np.concatenate([UV_[vv], N[vv], GW[vv]], 1), S); log('uniform raster', mask.mean())
q = att[mask]; pos = q[:, :3]; h, knots = folds(pos, q[:, 6:])
seam = np.zeros(len(pos))                                      # stitched seams and a button placket
for s in 'LR':
    a, b, c = JM['uleg'+s], JM['lleg'+s], JM['foot'+s]; hip = q[:, 6+1+(0 if s == 'L' else 4)+2]+q[:, 6+1+(0 if s == 'L' else 4)+3]
    seam = np.maximum(seam, (hip > .5)*np.exp(-(q[:, 5]/.045)**2)*(np.sign(pos[:, 0])*q[:, 3] > 0))
seam = np.maximum(seam, (abs(pos[:, 0]) < .1)*(pos[:, 1] > 1)*(pos[:, 2] > 0)*np.exp(-((abs(pos[:, 0])-.02)/.0022)**2))
H = np.zeros((S, S), np.float32); H[mask] = h*1.5-seam*.0012+.00045*fbm(pos*160, 2)
yy, xx = np.mgrid[:S, :S]; H += .00016*((xx//2+yy//2) % 2)
col = camo(pos); mix = lambda c, k, t: c*(1-k)+np.array(t)*k
lum = .78+.44*np.clip(h/.015, 0, 1)[:, None]; dirt = np.maximum(smooth(.75, .28, pos[:, 1]), .55*knots)*(.25+.75*fbm(pos*12, 3))+.35*smooth(.58, .75, fbm(pos*5+40, 4)); col = col*lum*(.93+.14*noise(pos*420))[:, None]*(1-.22*seam[:, None]); col = mix(col, dirt[:, None]*.5, [.40, .345, .265]); col = mix(col, .22*smooth(.007, .014, h)[:, None], [.60, .56, .47])
col *= (1-.38*np.exp(-(np.linalg.norm(pos-[0, .87, .0], axis=1)/.1)**2))[:, None]
IMG = np.zeros((S, S, 3), np.float32); IMG[mask] = col; pi = np.zeros((S, S, 3), np.float32); pi[mask] = pos
CLOTH = (IMG, mask, pos, q[:, 3:6]); TEX = {'cloth': None, 'cloth_n': jpg(dilate(normalmap(pi, H, mask, .85)*mask[..., None]+(~mask)[..., None]*[.5, .5, 1], mask), 92)}; log('uniform textures')
h0, _ = folds(UV_, GW); Q2, (V2, W2, G2, N2) = subdivide(UQ, UV_, UW, GW, N); T2, (ST2,) = subdivide(UQs, STx)
V2 = laplace(V2, Q2, 1, .4); h2, _ = folds(V2, G2); V2 = V2+unit(N2)*(h2*1.05-.002)[:, None]; Nn = vnormals(V2, tri(Q2))
UNI = V2; k, inv2 = np.unique(np.stack([Q2.ravel(), T2.ravel()], 1), axis=0, return_inverse=True); FQ = inv2.reshape(-1, 4)
arm = (W2[:, [BI[b+s] for b in ('uarm', 'larm') for s in 'LR']].sum(1) > .5)[k[:, 0]]; fa = arm[FQ].sum(1) >= 2
for m, sel in (('sleeves', fa), ('cloth', ~fa)):
    u, iv = np.unique(FQ[sel], return_inverse=True); add(m, V2[k[u, 0]], tri(iv.reshape(-1, 4)), ST2[k[u, 1]], W2[k[u, 0]], N=Nn[k[u, 0]])

LODCLOTH = (UV_[vv0]+N[vv0]*(h0*.9)[vv0][:, None], N[vv0], STx, UW[vv0], np.ones((len(vv0), 4)), tri(UQs))
# ---------- skin: head and neck ----------
sm = isin(['head', 'neck', 'chest']).all(1) & (fc[:, 1] > 1.42) & (abs(fc[:, 0]) < .12)
vv, vt, SQ = split(BQ[sm], BT[sm]); SV = BV[vv]; st0 = VT[vt]; full = vnormals(BV, tri(BQ)); lo, hi = st0.min(0), st0.max(0)
SN = full[vv]; E, _, _ = edges(BQ); lap = np.zeros(len(BV)); cnt = np.zeros(len(BV))
for a, b in ((0, 1), (1, 0)): np.add.at(lap, E[:, a], ((BV[E[:, b]]-BV[E[:, a]])*full[E[:, a]]).sum(1)); np.add.at(cnt, E[:, a], 1)
lap /= np.maximum(cnt, 1); S = FACE
att, mask = raster(st0, tri(SQ), np.concatenate([SV, SN, lap[vv, None]], 1), S); q = att[mask]; pos = q[:, :3]; d = (pos-[0, .022, 0])*10+[0, Y0, 0]; ax, y, z = abs(d[:, 0]), d[:, 1], d[:, 2]; log('skin raster', mask.mean())
gau = lambda cx, cy, rx, ry: np.exp(-((ax-cx)/rx)**2-((y-cy)/ry)**2)
front = smooth(.9, 1.25, z); f1 = fbm(pos*55, 3); f2 = noise(pos*900); f3 = fbm(pos*16, 3)
col = np.array([.64, .50, .42])*np.ones((len(pos), 1)); col *= (1+.16*(f3-.5)+.12*(f1-.5)+.05*(f2-.5))[:, None]
red = front*(.55*gau(.42, 7.88, .2, .2)+.6*gau(0, 7.84, .13, .1)+.25*gau(0, 8.75, .5, .15))+.5*smooth(.68, .8, ax)*(y > 7.6); col = mix(col, (.5*red)[:, None], [.60, .335, .275]); fr = smooth(.62, .72, noise(pos*420))*smooth(.45, .6, fbm(pos*40+9, 2))*front; col *= (1-.13*fr)[:, None]; crease = front*(np.exp(-((ax-.20-.36*(7.9-y))/.03)**2)*smooth(7.48, 7.62, y)*smooth(7.95, 7.8, y)+.55*np.exp(-((y-8.045+.05*np.cos((ax-.31)*9))/.014)**2)*(abs(ax-.31) < .17)+.5*np.exp(-((ax-.075)/.014)**2)*(abs(y-8.45) < .07)); col *= (1-.20*crease)[:, None]
lh = np.where(y > 7.53, .10*(1-.25*np.exp(-(ax/.035)**2)), .115); lip = front*smooth(1.08, .82, np.sqrt((ax/.255)**2+((y-7.53-.03*(ax/.25)**2)/lh)**2)); col = mix(col, (.5*lip)[:, None], [.52, .30, .265])
line = front*np.exp(-((y-7.535)/.02)**2)*(ax < .25); col *= (1-.55*line)[:, None]
socket = front*gau(.31, 8.2, .22, .13); col *= (1-.22*socket)[:, None]; lid = front*np.exp(-((np.sqrt(((ax-.31)/.165)**2+((y-8.215)/.075)**2)-1)/.16)**2); col *= (1-.42*lid*np.where(y > 8.2, 1, .45))[:, None]
bx = [.07, .16, .30, .45, .60]; by = np.interp(ax, bx, [8.395, 8.415, 8.445, 8.43, 8.365]); bt = np.interp(ax, bx, [.022, .038, .036, .026, .008])
strand = noise(np.stack([ax*70+(y*32), y*18, z*8], 1)); brow = front*(ax > .06)*(ax < .62)*smooth(1.25, .5, abs(y-by)/bt)*(.55+.45*strand); col = mix(col, np.clip(brow*.8, 0, 1)[:, None], [.13, .085, .06])
beard = smooth(8.0, 7.55, y-.22*smooth(.42, .66, ax))*smooth(6.72, 7.0, y+.12*smooth(1.0, .4, z))*smooth(.05, .5, z)*(1-lip)*(1-.75*gau(.36, 7.72, .13, .1)*front)*(1-gau(0, 7.86, .16, .1)*front)*smooth(.92, .8, ax)
dots = smooth(.5, .75, noise(pos*np.array([1500, 1000, 1500])))*.5+.5; col = mix(col, (.40*beard*dots*(.7+.6*f3))[:, None], [.17, .125, .10])
hair = np.maximum(smooth(8.80, 8.92, y+.35*smooth(.95, .2, z)), smooth(.42, .22, z)*smooth(7.35, 7.7, y)*(ax < .72)); hair = np.maximum(hair, smooth(.75, .62, z)*smooth(8.0, 8.25, y)*(ax < .76)); col = mix(col, (.88*hair*(.75+.5*noise(pos*600)))[:, None], [.10, .07, .05])
cav = np.clip(q[:, 6]*260, -.5, 1); col *= (1-.34*np.maximum(cav, 0)+.1*np.minimum(cav, 0))[:, None]; col *= (1-.32*smooth(6.95, 6.6, y))[:, None]
col *= (1-.7*((abs(z) < 1.45) & (y > 7.3) & (y < 7.8) & (ax < .28) & (q[:, 5] < .2)*(z > .5)))[:, None]
IMG = np.zeros((S, S, 3), np.float32); IMG[mask] = np.clip(col, 0, 1); pi = np.zeros_like(IMG); pi[mask] = pos; H = np.zeros((S, S), np.float32)
pores = noise(pos*1100); H[mask] = .00012*pores+.0002*fbm(pos*170, 3)*(1+front)+.0005*brow+.00022*beard*dots-.0009*crease+.0006*hair*noise(pos*np.array([700, 200, 700]))-.0004*lip*(noise(np.stack([d[:, 0]*55, y*6, z*4], 1)) > .62)
SKINT = (IMG, mask, pos, q[:, 3:6]); TEX.update(skin=None, skin_n=jpg(dilate(normalmap(pi, H, mask, 1.1)*mask[..., None]+(~mask)[..., None]*[.5, .5, 1], mask), 94)); log('skin textures')
add('skin', SV, tri(SQ), st0, W[vv], N=SN)

# ---------- eyes ----------
Q = np.array([[c[0] for c in f] for f in ef if len(f) == 4]); Tq = np.array([[c[1] for c in f] for f in ef if len(f) == 4]); eye_im = Image.open(mhbody.P('brown_eye.png')).convert('RGBA'); al = np.array(eye_im)[..., 3]; uvc = np.array(et)[Tq].mean(1)
solid = al[np.clip(((1-uvc[:, 1])*al.shape[0]).astype(int), 0, al.shape[0]-1), np.clip((uvc[:, 0]*al.shape[1]).astype(int), 0, al.shape[1]-1)] > 128; log('eye faces kept', solid.sum(), 'of', len(solid)); Q, Tq = Q[solid], Tq[solid]   # drop the clear cornea shell
a, b, fq = split(Q, Tq); F = tri(fq)
t3 = [f for f in ef if len(f) == 3]
if t3: log('eye triangles skipped', len(t3))
add('eyes', EV[a], F, np.array(et)[b], bone(('head', 1)))
b = io.BytesIO(); Image.fromarray(((lambda e: (e*.5+e.mean(2, keepdims=True)*.5)**.62*[.66, .63, .60]*255)(np.array(eye_im.convert('RGB'))/255.)).astype(np.uint8)).resize((256, 256), Image.LANCZOS).save(b, 'WEBP', quality=88); TEX['eyes'] = b.getvalue()

# ---------- gear: procedural shapes, one weave texture, colour per vertex ----------
OLIVE, TAN, COY, BLACK, RUB = [.27, .285, .205], [.52, .44, .31], [.40, .325, .215], [.055, .058, .06], [.085, .075, .065]
s = 512; yy, xx = np.mgrid[:s, :s]; weave = .5+.5*np.sin(xx*2*np.pi/8)*np.sin(yy*2*np.pi/8); rn = np.array(Image.fromarray((rng.random((s, s))*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1)))/255.
wh = weave*.7+rn*.6
def tile(f, k): g_ = np.random.default_rng(k).random((f, f)); return np.array(Image.fromarray((np.tile(g_, (3, 3))*255).astype(np.uint8)).resize((3*s, 3*s), Image.BICUBIC))[s:2*s, s:2*s]/255.
gr = .5*tile(5, 1)+.3*tile(13, 2)+.2*tile(40, 3); TEX['gear'] = jpg(np.repeat(((.80+.14*wh)*(.72+.5*gr))[..., None], 3, 2)*[1, .985, .955]); gx = (np.roll(wh, -1, 1)-np.roll(wh, 1, 1)); gy = (np.roll(wh, -1, 0)-np.roll(wh, 1, 0)); TEX['gear_n'] = jpg(unit(np.stack([-gx*.7, gy*.7, np.ones((s, s))], 2))*.5+.5)
def boxuv(V, N): a = abs(N).argmax(1); return np.where((a == 0)[:, None], V[:, [2, 1]], np.where((a == 1)[:, None], V[:, [0, 2]], V[:, [0, 1]]))*9
def part(V, F, w, c, mat='gear'):
    V = np.asarray(V, float); add(mat, V, F, boxuv(V, vnormals(V, F)), w, c)
def rbox(center, size, r, R=None, n=2, taper=0):      # rounded box
    g = np.linspace(-1, 1, 2*n+2); hs = np.array(size)/2; pts, fs, o = [], [], 0; m = len(g)
    for ax_ in range(3):
        for sg in (-1, 1):
            u, v = np.meshgrid(g, g, indexing='ij'); p = np.zeros((m*m, 3)); p[:, ax_] = sg; p[:, (ax_+1) % 3] = u.ravel(); p[:, (ax_+2) % 3] = v.ravel(); pts.append(p)
            i = np.arange(m*m).reshape(m, m); q = np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], -1).reshape(-1, 4)+o; fs.append(q if sg > 0 else q[:, ::-1]); o += m*m
    p = np.concatenate(pts); F = np.concatenate(fs); key, inv = np.unique(p.round(5), axis=0, return_inverse=True); F = inv.ravel()[F]; p = key
    core = hs-r; q = np.sign(p)*np.where(abs(p) > 1/(2*n+1)+1e-6, 1, 0); e = np.where(abs(p) > 1/(2*n+1)+1e-6, (abs(p)-1/(2*n+1))/(1-1/(2*n+1)), 0)
    V = q*core+np.sign(p)*e/np.maximum(np.linalg.norm(e, axis=1, keepdims=True), 1e-9)*r; V[:, 0] *= 1-taper*V[:, 1]/hs[1]
    V = V if R is None else V@np.asarray(R).T; return V+center, tri(F)
def loft(rings, cap=True):
    R = np.array(rings); m, n, _ = R.shape; i = np.arange(m*n).reshape(m, n); j = np.roll(i, -1, 1); Q = np.stack([i[:-1], j[:-1], j[1:], i[1:]], -1).reshape(-1, 4); V = R.reshape(-1, 3); F = tri(Q)
    if cap:
        V = np.concatenate([V, [R[0].mean(0), R[-1].mean(0)]]); a, b = m*n, m*n+1
        F = np.concatenate([F, np.stack([np.full(n, a), j[0], i[0]], 1), np.stack([np.full(n, b), i[-1], j[-1]], 1)])
    c = V[F].mean(1)-V.mean(0); nn = np.cross(V[F[:, 1]]-V[F[:, 0]], V[F[:, 2]]-V[F[:, 0]])
    vol = (np.cross(V[F[:, 0]]-V.mean(0), V[F[:, 1]]-V.mean(0))*(V[F[:, 2]]-V.mean(0))).sum(); return V, (F if vol > 0 else F[:, ::-1])
def basis(d, up=(0, 0, 1)): d = unit(np.array(d, float)); a = unit(np.cross(up, d)); return a, np.cross(d, a), d
def limbring(A, B, t0, t1, off, bones, nseg=28, rows=4, th=.004, src=None):   # band hugging the cloth around a limb
    P = UNI if src is None else src; Wt = W2; a, b, d = basis(B-A); L = np.linalg.norm(B-A); sel = Wt[:, [BI[x] for x in bones]].sum(1) > .5; p = P[sel]-A; t = p@d/L; out = []
    ang = np.arctan2(p@b, p@a); rad = np.hypot(p@a, p@b); th_ = np.linspace(-np.pi, np.pi, nseg, endpoint=False)
    def ring(t_, o):
        k = abs(t-t_) < .07; r = np.array([np.percentile(rad[k][abs(np.angle(np.exp(1j*(ang[k]-x)))) < .4], 85) for x in th_]); r = (np.roll(r, 1)+2*r+np.roll(r, -1))/4
        return A+d*L*t_+(np.cos(th_)[:, None]*a+np.sin(th_)[:, None]*b)*(r+o)[:, None]
    ts = np.linspace(t0, t1, rows); R = [ring(t0, off-th)]+[ring(x, off) for x in ts]+[ring(t1, off-th)]; return loft(R, False)
tsel = W2[:, [BI[b] for b in ('hips', 'spine', 'spine1', 'chest', 'clavL', 'clavR')]].sum(1) > .55; TV = UNI[tsel]
ys = np.linspace(.86, 1.5, 33); prof = np.array([[TV[k][:, 2].max(), TV[k][:, 2].min(), abs(TV[k][:, 0]).max()] for k in (abs(TV[:, 1]-y_) < .022 for y_ in ys)]); prof = np.apply_along_axis(lambda c: np.convolve(np.pad(c, 2, 'edge'), [.1, .2, .4, .2, .1], 'valid'), 0, prof)
zf, zb, wd = (lambda i: (lambda y: np.interp(y, ys, prof[:, i])))(0), (lambda y: np.interp(y, ys, prof[:, 1])), (lambda y: np.interp(y, ys, prof[:, 2]))
spine_w = [('hips', JM['hips'][1]-.03), ('spine', JM['spine'][1]+.06), ('spine1', JM['chest'][1]-.03), ('chest', JM['chest'][1]+.08)]
def torsoW(y):
    y = np.atleast_1d(y); w = np.zeros((len(y), NB)); ky = [k[1] for k in spine_w]
    for i, (b, _) in enumerate(spine_w): w[:, BI[b]] = np.interp(y, ky, np.eye(4)[i])
    return w
def torsoring(y, o, n=48, e=2.5):
    a = np.linspace(0, 2*np.pi, n, endpoint=False); c, s_ = np.cos(a), np.sin(a); f = lambda v: np.sign(v)*abs(v)**(2/e); mz = (zf(y)+zb(y))/2; hz = (zf(y)-zb(y))/2
    return np.stack([f(c)*(min(wd(y), .185)+o), np.full(n, y), mz+f(s_)*(hz+o)], 1)
def band(y0, y1, o, c, rows=6, th=.008):
    yy_ = np.linspace(y0, y1, rows); V, F = loft([torsoring(y0+.003, o-th)]+[torsoring(v, o) for v in yy_]+[torsoring(y1-.003, o-th)], False); part(V, F, torsoW(V[:, 1]), c)
band(1.09, 1.25, .013, OLIVE); band(.955, 1.0, .012, COY, 4, .007)
def panel(y0, y1, hw, side, off, bulge):               # plate bag, chamfered top corners
    n, m = 21, 27; u, v = np.meshgrid(np.linspace(-1, 1, n), np.linspace(0, 1, m)); y = y0+(y1-y0)*v; w = hw*(1-.34*smooth(.62, 1, v)); x = u*w
    edge = np.minimum(1-abs(u), np.minimum(v, 1-v)*1.5); lift = np.sqrt(np.clip(1-(1-np.clip(edge/.16, 0, 1))**2, 0, 1)); z0 = (zf if side > 0 else zb)(np.clip(y, y0+.02, 1.36)); zz = z0+side*(-.012+(off+.012)*lift)-side*bulge*x*x
    V = np.stack([x, y, zz], -1).reshape(-1, 3); i = np.arange(n*m).reshape(m, n); F = tri(np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)); part(V, F if side > 0 else F[:, ::-1], torsoW(y.ravel()), camo(V, False)*.92)
panel(1.085, 1.405, .137, 1, .034, 1.5); panel(1.085, 1.42, .142, -1, .034, 1.2)
for yy_ in np.arange(1.13, 1.38, .038):                  # MOLLE webbing on the back
    n = 13; x = np.linspace(-.1, .1, n); zz = zb(min(yy_, 1.36))-.0365+1.2*x*x; V = np.concatenate([np.stack([x, np.full(n, yy_+o), zz], 1) for o in (-.0115, .0115)]); i = np.arange(n-1); part(V, np.concatenate([np.stack([i, i+n, i+1], 1), np.stack([i+1, i+n, i+n+1], 1)]), torsoW(V[:, 1]), [.33, .34, .25])
for x in (-.075, 0, .075):                               # rifle magazines in open-top pouches
    zc = zf(1.16)+.034-1.5*x*x+.017; w = torsoW(1.16)[0]
    part(*rbox([x, 1.158, zc], [.069, .125, .036], .009, taper=.03), w, COY); part(*rbox([x, 1.232, zc-.002], [.056, .05, .02], .005), w, BLACK); part(*rbox([x, 1.18, zc+.0185], [.024, .11, .004], .0018), w, [.30, .26, .18])
part(*rbox([0, 1.315, zf(1.31)+.043], [.15, .072, .02], .008), torsoW(1.31)[0], OLIVE)
part(*rbox([-.098, 1.335, zf(1.33)+.037], [.05, .10, .034], .008), torsoW(1.33)[0], BLACK)    # radio
a = np.linspace(0, 6.283, 8, endpoint=False); part(*loft([np.stack([-.112+.0035*np.cos(a), np.full(8, y_), zf(1.33)+.037+.0035*np.sin(a)], 1) for y_ in (1.38, 1.5)]), torsoW(1.33)[0], BLACK)
part(*rbox([min(wd(1.165), .185)+.026, 1.165, .0], [.045, .13, .10], .014), torsoW(1.165)[0], COY); part(*rbox([-min(wd(1.165), .185)-.026, 1.165, .0], [.045, .13, .10], .014), torsoW(1.165)[0], COY)
part(*rbox([0, 1.27, zb(1.27)-.066], [.20, .26, .062], .024, taper=.06), torsoW(1.27)[0], [.30, .31, .225]); part(*rbox([0, 1.225, zb(1.24)-.10], [.155, .12, .026], .011), torsoW(1.24)[0], [.28, .29, .21])
part(*rbox([.155, .955, zf(.96)*.55], [.075, .09, .045], .012, basis([.75, 0, .65], (0, 1, 0)) and np.stack([unit([.65, 0, -.75]), [0, 1, 0], unit([.75, 0, .65])], 1)), bone(('hips', 1)), COY)
part(*rbox([0, .978, zf(.978)+.013], [.05, .036, .01], .004), bone(('hips', 1)), BLACK)
for sd in (-1, 1):                                       # shoulder straps follow the cloth over the trapezius
    pts = []; xs = .088
    for t in np.linspace(0, 1, 15):
        y0_ = 1.385; ang = np.pi*t; zc = (zf(1.36)+zb(1.36))/2; dirv = np.array([0, np.sin(ang), np.cos(ang)]); c0 = np.array([sd*xs, 1.36, zc]); p = TV[abs(TV[:, 0]-sd*xs) < .03]-c0
        near = (p@dirv)/np.maximum(np.linalg.norm(p[:, 1:], axis=1), 1e-6) > .97; r = np.linalg.norm(p[near][:, 1:], axis=1).max() if near.any() else .12; pts.append((c0, dirv, r))
    rr = np.convolve(np.pad([p[2] for p in pts], 2, 'edge'), [.1, .2, .4, .2, .1], 'valid'); rings = []
    for (c0, dv, _), r in zip(pts, rr): rings.append(np.array([c0+dv*(r+o)+[x, 0, 0] for x, o in ((-.028, .001), (-.024, .014), (.024, .014), (.028, .001))]))
    V, F = loft(rings); part(V, F, bone(('chest', .85), ('clav'+('L' if sd > 0 else 'R'), .15)), OLIVE)
nk = JM['neck']; A, B = np.array([0, 1.455, -.005]), np.array([0, 1.535, .018])                              # collar
nv = SV[(SV[:, 1] > 1.42) & (SV[:, 1] < 1.56) & (np.hypot(SV[:, 0], SV[:, 2]) < .11)]; th_ = np.linspace(0, 2*np.pi, 32, endpoint=False); rings = []
for t, o in ((0, .010), (.45, .013), (1, .0135), (1.06, .009), (.9, .002)):
    c = A+(B-A)*t; p = nv[abs(nv[:, 1]-min(c[1], 1.545)) < .02]-c; an = np.arctan2(p[:, 2], p[:, 0]); rd = np.hypot(p[:, 0], p[:, 2]); r = np.array([np.max(rd[abs(np.angle(np.exp(1j*(an-x)))) < .35], initial=.055) for x in th_]); r = (np.roll(r, 1)+2*r+np.roll(r, -1))/4
    r = r*(.97-.05*t); rings.append(np.stack([np.cos(th_)*(r+o), np.full(32, c[1])-.022*np.sin(th_)*(t > .3), np.sin(th_)*(r+o)], 1)+[0, 0, c[2]])
V, F = loft(rings, False); part(V, F, bone(('chest', .45), ('neck', .55)), camo(V, False))

# helmet, headset, strap
eye = M(JP['head'])*0+[0, M([0, 8.22, 0])[1], 0]; hd = SV[(SV[:, 1] > eye[1]+.055)]; top = SV[:, 1].max(); hz0, hz1 = hd[:, 2].min(), hd[:, 2].max(); hx = abs(hd[:, 0]).max(); cz = (hz0+hz1)/2; cy = eye[1]+.028
ear = SV[(abs(SV[:, 1]-eye[1]+.02) < .05) & (abs(SV[:, 2]-.05) < .05)]; ex = abs(ear[:, 0]).max(); ec = ear[abs(ear[:, 0]) > ex-.006].mean(0); log('head', top.round(3), hx.round(3), hz0.round(3), hz1.round(3), 'ear', ex.round(3), ec.round(3))
n = 48; a = np.linspace(0, 2*np.pi, n, endpoint=False)    # a=0 faces +Z
rim = eye[1]+np.interp(np.degrees(np.abs(np.angle(np.exp(1j*a)))), [0, 35, 62, 80, 112, 135, 180], [.052, .050, .046, .040, .034, -.012, -.022])
def dome(o, m=16):
    rx, ry, rz = hx+o, top-cy+o, (hz1-hz0)/2+o; R = []
    for t in np.linspace(.04, 1, m):
        ph = t*np.arccos(np.clip((rim-cy)/ry, -.6, 1)); s_ = np.sin(ph)**.88; R.append(np.stack([np.sin(a)*s_*rx, cy+ry*np.cos(ph), cz+np.cos(a)*s_*rz], 1))
    return R
out, inn = dome(.024), dome(.012); lip_ = out[-1]*.5+inn[-1]*.5-[0, .004, 0]; V, F = loft(out+[lip_]+inn[::-1][:4], True); rm = np.linalg.norm((V-[0, cy, cz])*[1, .9, .85], axis=1); hc = camo(V, False); hc *= (.88+.24*noise(V*60))[:, None]; hc[len(V)-2-4*n-n:] = [.10, .10, .09]; part(V, F, bone(('head', 1)), hc); hb = bone(('head', 1))
def helm(az, el, o=.024):
    rx, ry, rz = hx+o, top-cy+o, (hz1-hz0)/2+o; s_ = np.cos(el)**.88; return np.array([np.sin(az)*s_*rx, cy+ry*np.sin(el), cz+np.cos(az)*s_*rz])
part(*rbox(helm(0, .42, .027), [.05, .055, .014], .005, np.stack([[1, 0, 0], unit([0, .85, -.45]), unit([0, .45, .85])], 1)), hb, BLACK); part(*rbox(helm(0, .42, .037), [.026, .03, .014], .004, np.stack([[1, 0, 0], unit([0, .85, -.45]), unit([0, .45, .85])], 1)), hb, BLACK)
for sd in (-1, 1):
    R = []
    for az in np.linspace(.95, 2.05, 9): c = helm(sd*az, .27, .024); o = unit(c-[0, cy, cz]); R.append(np.array([c+[0, -.011, 0], c+[0, -.009, 0]+o*.009, c+[0, .009, 0]+o*.009, c+[0, .011, 0]]))
    part(*loft(R), hb, BLACK)
    cx = sd*(ex-.002); part(*rbox([cx, ec[1]-.002, ec[2]+.004], [.036, .072, .056], .016), hb, [.23, .24, .18]); part(*rbox([cx+sd*.017, ec[1]-.002, ec[2]+.004], [.012, .050, .038], .005), hb, BLACK)
    part(*rbox([cx-sd*.002, ec[1]+.05, ec[2]+.002], [.01, .05, .014], .004), hb, BLACK)
T3 = SV[tri(SQ)]
def raycast(o, dv):
    e1, e2 = T3[:, 1]-T3[:, 0], T3[:, 2]-T3[:, 0]; p = np.cross(dv, e2); det = (e1*p).sum(1); det = np.where(abs(det) < 1e-12, 1e-12, det); t_ = o-T3[:, 0]; u = (t_*p).sum(1)/det; q_ = np.cross(t_, e1); v_ = (q_@dv)/det; t = (e2*q_).sum(1)/det; k_ = (u > -1e-4) & (v_ > -1e-4) & (u+v_ < 1.0001) & (t > 0); return t[k_].max() if k_.any() else None
chin = M([0, 7.02, 1.2]); org = np.array([0, chin[1]+.045, .06]); R = []
for t in np.linspace(-1, 1, 33):
    tgt = np.array([np.sign(t)*np.interp(abs(t), [0, .3, .65, 1], [0, .040, .066, .078]), np.interp(abs(t), [0, .3, .65, 1], [chin[1]-.012, chin[1]+.004, chin[1]+.055, eye[1]+.03]), np.interp(abs(t), [0, .3, .65, 1], [.098, .092, .085, .07])])
    dv = unit(tgt-org); r = raycast(org, dv) or .09; c = org+dv*(r+.003); R.append((c, dv))
C = np.array([c for c, _ in R]); C = (np.roll(C, 1, 0)+C*2+np.roll(C, -1, 0))/4; C[0], C[-1] = R[0][0], R[-1][0]; tg = unit(np.gradient(C, axis=0)); rings = []
for c, (_, dv), t_ in zip(C, R, tg): s_ = unit(np.cross(t_, dv)); rings.append(np.array([c-s_*.0085, c-s_*.007+dv*.0028, c+s_*.007+dv*.0028, c+s_*.0085]))
V, F = loft(rings); part(V, F, bone(('head', 1)), [.15, .15, .115])

for sd in (-1, 1):                                       # helmet cover seams and strap loops
    R = []
    for el in np.linspace(.35, 1.45, 14): c = helm(sd*.62, el, .0246); o = unit(c-[0, cy, cz]); t_ = unit(np.cross(o, helm(sd*.62, el+.05)-c)); R.append(np.array([c-t_*.0035-o*.001, c-t_*.0025+o*.0016, c+t_*.0025+o*.0016, c+t_*.0035-o*.001]))
    part(*loft(R), hb, [.25, .245, .18])
R = []
for az in np.linspace(-2.2, 2.2, 41): c = helm(az+np.pi, .38, .0245); o = unit(c-[0, cy, cz]); R.append(np.array([c+[0, -.012, 0], c+[0, -.010, 0]+o*.0035, c+[0, .010, 0]+o*.0035, c+[0, .012, 0]]))
part(*loft(R), hb, [.20, .20, .155])
def visor(y, th, o):                                      # wrap-around lens, clear of the brow and the cheeks
    a_ = th*1.18; return np.array([np.sin(a_)*(.0665+o), y, .004+zn-.052+np.cos(a_)*(.055+o)-abs(y-eye[1])*.10])
zn = np.interp(0, [0], [SV[(abs(SV[:, 0]) < .006) & (abs(SV[:, 1]-eye[1]-.006) < .008)][:, 2].max()])+.007
G_, H_ = np.meshgrid(np.linspace(-1, 1, 37), np.linspace(-1, 1, 9)); V = np.array([visor(eye[1]+.002+h_*(.0205 if h_ > 0 else .0235-.014*np.exp(-(g_/.13)**2))*(1-.42*abs(g_)**5), g_, 0) for g_, h_ in zip(G_.ravel(), H_.ravel())]); i = np.arange(37*9).reshape(9, 37); part(V, tri(np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)), hb, [.05, .05, .055, 1], 'glasses')
R = [np.array([visor(eye[1]+.0225*(1-.42*abs(g_)**5)+dy, g_, do) for dy, do in ((-.003, .0012), (.003, .0012), (.003, -.002), (-.003, -.002))]) for g_ in np.linspace(-1, 1, 37)]; part(*loft(R), hb, [.04, .04, .04, .4], 'glasses')
for sd in (-1, 1): a_, b_ = visor(eye[1]+.006, sd, 0), np.array([sd*(ex-.012), eye[1]+.006, ec[2]+.01]); d_ = b_-a_; part(*loft([np.array([a_+d_*t+[0, y_, 0]+np.array([sd*x_, 0, 0]) for x_, y_ in ((0, -.004), (.002, -.004), (.002, .004), (0, .004))]) for t in np.linspace(0, 1, 5)]), hb, [.04, .04, .04, .4], 'glasses')
wq = isin(['head', 'neck', 'chest']).all(1) & (fc[:, 1] > 1.44) & (fc[:, 1] < M([0, 7.93, 0])[1]-.018*0) & (abs(fc[:, 0]) < .12); u, iv = np.unique(BQ[wq], return_inverse=True); WQ = iv.reshape(-1, 4); c_ = np.unique(WQ[:, :])
WV = laplace(BV[u], WQ, 30, .5); wn = vnormals(WV, tri(WQ)); WV = WV+wn*(np.maximum(0, ((BV[u]-WV)*wn).sum(1))+.0035)[:, None]; WV = laplace(WV, WQ, 3, .5); wn = vnormals(WV, tri(WQ)); wq2, WW = WQ, W[u]; keep = (abs(WV[:, 0]) < ex-.004)[wq2].all(1); wq2 = wq2[keep]
wr = 1-abs(2*fbm(WV*[14, 46, 14]+3, 2)-1); WV = WV+unit(wn)*(.0055*wr**2*smooth(M([0, 7.9, 0])[1], M([0, 7.4, 0])[1], WV[:, 1]))[:, None]; part(WV, tri(wq2), WW, np.array([.215, .205, .165])*(.8+.35*wr)[:, None], 'wrap')
for y_ in (1.115, 1.262):                                # straps over the front of the carrier
    x = np.linspace(-.125, .125, 17); zz = zf(y_)+.036-1.5*x*x; V = np.concatenate([np.stack([x, np.full(17, y_+o), zz], 1) for o in (-.011, .011)]); i = np.arange(16); part(V, np.concatenate([np.stack([i, i+1, i+17], 1), np.stack([i+1, i+18, i+17], 1)]), torsoW(V[:, 1]), [.27, .275, .20])
for x in (-.045, -.015, .015, .045): part(*rbox([x, 1.262, zf(1.262)+.0375-1.5*x*x], [.005, .024, .003], .001, n=1), torsoW(1.262)[0], [.19, .19, .145])
part(*rbox([.035, 1.318, zf(1.31)+.054], [.062, .026, .003], .001), torsoW(1.31)[0], [.13, .135, .10]); part(*rbox([.105, 1.30, zf(1.3)+.024], [.026, .095, .026], .011), torsoW(1.3)[0], [.075, .075, .07])
part(*rbox([.105, 1.30, zf(1.3)+.038], [.030, .016, .006], .0025), torsoW(1.3)[0], [.45, .16, .10])
for x, y_ in ((-.06, 1.40), (.06, 1.40)): part(*rbox([x, y_-.02, zf(1.36)+.028], [.03, .022, .012], .004), torsoW(1.36)[0], BLACK)

# gloves, boots, pads, team bands
hm = isin([b+s for b in ('hand', 'fing1', 'fing2', 'index1', 'index2', 'thumb1', 'thumb2', 'larm') for s in 'LR']).all(1) & (np.minimum(np.linalg.norm(fc-JM['handL'], axis=1), np.linalg.norm(fc-JM['handR'], axis=1)) < .24) & ((~isin(['larmL', 'larmR']).all(1)) | (np.minimum(np.linalg.norm(fc-JM['handL'], axis=1), np.linalg.norm(fc-JM['handR'], axis=1)) < .035))
u, iv = np.unique(BQ[hm], return_inverse=True); HQ = iv.reshape(-1, 4); HV = laplace(BV[u], HQ, 2, .4); HV = HV+vnormals(HV, tri(HQ))*.0022; kn = np.maximum(W[u][:, [BI['fing1L'], BI['fing1R'], BI['index1L'], BI['index1R']]].max(1), 0)[:, None]; add('gloves', HV, tri(HQ), boxuv(HV, vnormals(HV, tri(HQ))), W[u], np.concatenate([np.array([.285, .25, .185])*(1-.62*kn)*(.82+.36*fbm(HV*60, 3))[:, None], .1+.2*kn], 1))
def boot(s):
    sd = 1 if s == 'L' else -1; fx = JM['foot'+s]; tx = JM['toe'+s]; fv = BV[isin(['foot'+s, 'toe'+s]).all(1).nonzero()[0]] if 0 else BV[BQ[isin(['foot'+s, 'toe'+s]).all(1)].ravel()]; z0, z1 = fv[:, 2].min()-.012, fv[:, 2].max()+.012; L = z1-z0; n = 26; an = np.linspace(0, 2*np.pi, n, endpoint=False)
    ss = np.array([0, .015, .05, .12, .22, .34, .46, .58, .70, .80, .88, .94, .98, 1]); hwid = np.interp(ss, [0, .015, .05, .15, .35, .6, .72, .88, .96, 1], [.012, .024, .033, .038, .037, .047, .051, .044, .028, .010]); ht = np.interp(ss, [0, .02, .06, .2, .34, .5, .7, .85, .95, 1], [.05, .075, .10, .125, .125, .098, .070, .060, .046, .026])
    cxz = lambda t: np.array([np.interp(t, [0, .3, .72, 1], [fx[0]-sd*.002, fx[0], tx[0]+sd*.002, tx[0]-sd*.004]), 0, z0+L*t]); up, sole = [], []
    for t, w_, h_ in zip(ss, hwid, ht):
        c = cxz(t); x, y = np.cos(an), np.sin(an); X = np.sign(x)*abs(x)**.8*w_; Y = np.where(y > 0, abs(y)**.95*(h_-.03), y*.012)+.03; up.append(np.stack([X, Y, np.zeros(n)], 1)+c); g_ = w_+.0045; X = np.sign(x)*abs(x)**.6*g_; arch = .008*np.exp(-((t-.38)/.09)**2); toe_ = .012*smooth(.82, 1, t); sole.append(np.stack([X, np.where(y > 0, .031+.004*(1-t), 0+arch)+toe_, np.zeros(n)], 1)+c)
    def fw(V): k_ = smooth(.62, .76, (V[:, 2]-z0)/L)[:, None]; return bone(('foot'+s, 1))*(1-k_)+bone(('toe'+s, 1))*k_
    V, F = loft(up); part(V, F, fw(V), [.36, .285, .19]); V, F = loft(sole); part(V, F, fw(V), RUB)
    R = []; A = fx+[0, -.02, -.012]; top_ = np.array([fx[0]+(JM['lleg'+s][0]-fx[0])*.5, SHAFT+.02, fx[2]-.006])
    for t, rx, rz in ((0, .036, .047), (.12, .037, .049), (.3, .039, .050), (.55, .046, .054), (.8, .054, .060), (1, .058, .064), (1.02, .053, .059)): R.append(A+(top_-A)*t+np.stack([np.cos(an)*rx, np.zeros(n), np.sin(an)*rz], 1))
    V, F = loft(R); k_ = smooth(.10, .16, V[:, 1])[:, None]; part(V, F, bone(('foot'+s, 1))*(1-k_)+bone(('lleg'+s, 1))*k_, [.36, .285, .19])
    for i, y_ in enumerate(np.linspace(.105, .255, 7)):   # laces
        t = (y_-A[1])/(top_[1]-A[1]); c = A+(top_-A)*t; r = np.interp(t, [.12, .3, .55, .8, 1], [.049, .05, .054, .06, .064]); part(*rbox(c+[0, 0, r+.001], [.04, .006, .006], .0025, n=1), bone(('foot'+s, 1)) if y_ < .13 else bone(('lleg'+s, 1)), [.16, .13, .10])
for s in 'LR':
    boot(s); A, B = JM['lleg'+s], JM['foot'+s]; sd = 1 if s == 'L' else -1
    V, F = limbring(A+[0, .0, 0], B, .67, .72, .001, ['lleg'+s], th=.012); 
    part(V, F, bone(('lleg'+s, 1)), OLIVE)
    V, F = limbring(JM['larm'+s], JM['hand'+s], .84, .97, .002, ['larm'+s], th=.010); add('gloves', V, F, boxuv(V, vnormals(V, F)), bone(('larm'+s, .8), ('hand'+s, .2)), [.36, .34, .25])
    c = JM['lleg'+s]+[0, .005, 0]; kv = UNI[(np.linalg.norm(UNI[:, :2]-c[:2], axis=1) < .03)]; kz = kv[:, 2].max(); u_, v_ = np.meshgrid(np.linspace(-1, 1, 13), np.linspace(-1, 1, 13)); rr = np.maximum(abs(u_), abs(v_)); sq = np.maximum(np.hypot(u_, v_), 1e-6); uu, vv_ = u_*rr/sq, v_*rr/sq; lift = np.sqrt(np.clip(1-rr**3, 0, 1))
    V = np.stack([c[0]+uu*.056, c[1]+vv_*.078, kz-.022+.034*lift-3.5*(uu*.062)**2], -1).reshape(-1, 3); i = np.arange(169).reshape(13, 13); part(V, tri(np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)), bone(('lleg'+s, .55), ('uleg'+s, .45)), COY)
    V, F = limbring(JM['uarm'+s], JM['larm'+s], .40, .56, .0035, ['uarm'+s]); add('team', V, F, boxuv(V, vnormals(V, F)), bone(('uarm'+s, 1)))
part(*rbox(helm(np.pi, .30, .0265), [.06, .035, .008], .003, np.stack([[1, 0, 0], unit([0, .9, .4]), unit([0, .4, -.9])], 1)*[1, 1, -1]), hb, [1, 1, 1], 'team')
V, F = rbox([JM['ulegR'][0]-.115, .80, JM['ulegR'][2]+.005], [.04, .17, .075], .013); part(V, F, bone(('ulegR', 1)), BLACK); V, F = limbring(JM['ulegR'], JM['llegR'], .27, .33, .004, ['ulegR']); part(V, F, bone(('ulegR', 1)), BLACK)
log('gear')

# ---------- ambient occlusion: how much sky each point sees, from depth pictures out of 72 directions ----------
def samples(step=.0028):
    out = []
    for k, ps in prims.items():
        if k in ('glasses', 'wrap', 'eyes'): continue
        for V, _, _, _, _, F in ps:
            a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]; n = np.ceil(np.linalg.norm(np.cross(b-a, c-a), axis=1)/2/step**2*1.6).astype(int)+1; i = np.repeat(np.arange(len(F)), n); u = rng.random((len(i), 2)); f = u.sum(1) > 1; u[f] = 1-u[f]; out.append(a[i]+(b-a)[i]*u[:, :1]+(c-a)[i]*u[:, 1:]); out.append(V)
    return np.concatenate(out).astype(np.float32)
OCC = samples(); log('occluder points', len(OCC)); k = np.arange(72)+.5; yy_ = 1-1.55*k/72; ph = k*2.39996; DIRS = np.stack([np.sqrt(1-yy_**2)*np.cos(ph), yy_, np.sqrt(1-yy_**2)*np.sin(ph)], 1); CELL = .005; NG = 480; DEEP = []
def grid(d): a, b, _ = basis(d, (.31, .2, .93)); return a.astype(np.float32), b.astype(np.float32)
def plane(d):
    a, b = grid(d); f = lambda p: (np.clip((p@a+1.2)/CELL, 0, NG-1).astype(np.int64)*NG+np.clip(((p-[0, .95, 0]).astype(np.float32)@b+1.2)/CELL, 0, NG-1).astype(np.int64)); z = np.full(NG*NG, -9, np.float32); np.maximum.at(z, f(OCC), OCC@d.astype(np.float32)); return z, f
DEEP = list(POOL.map(plane, DIRS)); log('depth pictures')
def occlusion(P, N, floor=.0):
    P = np.asarray(P, np.float32); N = unit(np.asarray(N, float)).astype(np.float32); Q_ = P+N*.007
    def one(i): d = DIRS[i].astype(np.float32); z, f = DEEP[i]; c = np.maximum(N@d, 0)*(1 if d[1] > -.1 else .55); return c*(z[f(Q_)] <= Q_@d+.009), c
    num = np.zeros(len(P), np.float32); den = np.zeros(len(P), np.float32)
    for a_, c in POOL.map(one, range(len(DIRS))): num += a_; den += c
    return num/np.maximum(den, 1e-6)
def blur(a, r_=3):
    for ax_ in (0, 1): a = sum(np.roll(a, k_, ax_) for k_ in range(-r_, r_+1))/(2*r_+1)
    return a
def shade(T, lo, q, dark=(1, .93, .88)):                    # dark places turn a little warmer, like light bouncing off cloth and skin
    IMG, mask, pos, N = T; ao = np.zeros(mask.shape, np.float32); ao[mask] = occlusion(pos, N); ao = blur(ao)/np.maximum(blur(mask.astype(np.float32)), 1e-3); k = np.clip(lo+(1-lo)*ao**.9, 0, 1)[mask][:, None]; IMG = IMG.copy(); IMG[mask] *= k+(1-k)*k*(np.array(dark)-.9); return jpg(dilate(IMG, mask), q)
TEX['cloth'] = shade(CLOTH, .22, 93); TEX['skin'] = shade(SKINT, .25, 95)
for k in ('gear', 'gloves', 'glasses', 'wrap'):
    for i, (V, N, U, Wt, C, F) in enumerate(prims[k]): ao = occlusion(V, N); C = C.copy(); C[:, :3] *= (.30+.70*np.clip(ao*1.15, 0, 1)[:, None])*(.86+.28*fbm(V*38, 3)[:, None]); prims[k][i] = (V, N, U, Wt, C, F)
log('occlusion baked')

# ---------- GLB ----------
blob = bytearray(); views, acc = [], []
def view(b, target=None, stride=None):
    while len(blob) % 4: blob.append(0)
    views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(b), **({'target': target} if target else {}), **({'byteStride': stride} if stride else {})}); blob.extend(b); return len(views)-1
def accessor(a, ct, ty, target=None, mm=False, norm=False):
    pad = -a[0].nbytes % 4 if target == 34962 else 0; raw_ = np.concatenate([a, np.zeros((len(a), pad//a.itemsize), a.dtype)], 1) if pad else a
    d_ = {'bufferView': view(raw_.tobytes(), target, raw_[0].nbytes if pad else None), 'componentType': ct, 'count': len(a), 'type': ty}
    if mm: d_.update(min=a.min(0).tolist(), max=a.max(0).tolist())
    if norm: d_['normalized'] = True
    acc.append(d_); return len(acc)-1
imgs = list(TEX); images = [{'bufferView': view(TEX[k]), 'mimeType': 'image/webp', 'name': k} for k in imgs]; tx = lambda k, **o: {'index': imgs.index(k), **o}
def material(n, col=None, nrm=None, r=.9, ns=1, mr=None, f=(1, 1, 1), ds=False):
    p = {'baseColorFactor': [*f, 1], 'metallicFactor': 0 if not mr else 1, 'roughnessFactor': r}
    if col: p['baseColorTexture'] = tx(col)
    if mr: p['metallicRoughnessTexture'] = tx(mr)
    return {'name': n, 'pbrMetallicRoughness': p, **({'normalTexture': tx(nrm, scale=ns)} if nrm else {}), **({'doubleSided': True} if ds else {})}
MATS = {'skin': material('skin', 'skin', 'skin_n', .55, .9), 'eyes': material('eyes', 'eyes', r=.12), 'cloth': material('cloth', 'cloth', 'cloth_n', .95), 'sleeves': None, 'gear': material('gear', 'gear', 'gear_n', .82, .8, ds=True), 'gloves': None, 'glasses': None, 'wrap': None, 'shadow': None, 'team': material('team', 'gear', 'gear_n', .8, ds=True)}
mats = [m for m in MATS.values() if m]; mi = lambda k: [m['name'] for m in mats].index({'sleeves': 'cloth', 'gloves': 'gear', 'glasses': 'gear', 'wrap': 'gear', 'shadow': 'gear'}.get(k, k))
nodes = [{'name': b, 'translation': (JM[b]-(JM[PARENT[b]] if PARENT[b] else 0)).tolist()} for b in BONES]
for b in BONES:
    if PARENT[b]: nodes[BI[PARENT[b]]].setdefault('children', []).append(BI[b])
SC = 2.2; ib = np.tile(np.diag([SC, SC, SC, 1.]), (NB, 1, 1)); ib[:, 3, :3] = [-JM[b] for b in BONES]; skin = {'inverseBindMatrices': accessor(ib.astype(np.float32).reshape(NB, 16), 5126, 'MAT4'), 'joints': list(range(NB)), 'skeleton': 0}
def cluster(ps, cell):                                    # cheap far version: merge vertices in a grid
    out = []
    for V, N_, U, Wt, C, F in ps:
        key = np.concatenate([np.floor(V/cell), np.floor(U*12) if ps is not prims.get('gear') and cell < .03 else abs(N_).argmax(1)[:, None]*2+(np.take_along_axis(N_, abs(N_).argmax(1)[:, None], 1) > 0)], 1)
        _, inv, cnt = np.unique(key, axis=0, return_inverse=True, return_counts=True); inv = inv.ravel(); m = lambda a: np.stack([np.bincount(inv, a[:, k])/cnt for k in range(a.shape[1])], 1)
        f = inv[F]; f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]; f = np.unique(f, axis=0)
        if len(f): out.append((m(V), unit(m(N_)), m(U), m(np.broadcast_to(Wt, (len(V), NB))), m(C), f))
    return out
shadow = [(V, N, np.zeros((len(V), 2)), Wt, C, F) for k in ('cloth', 'sleeves', 'gear', 'skin', 'gloves') for V, N, U, Wt, C, F in prims[k]]
for k, c in (('skin', .017), ('gear', .046), ('gloves', .021), ('team', .03), ('wrap', .024), ('glasses', .02)): prims['lod_'+k] = cluster(prims[k], c)
prims['lod_gear'] += prims.pop('lod_gloves')
prims['lod_cloth'] = cluster([LODCLOTH], .028); prims['shadow'] = cluster(shadow, .085)
meshes = []; roots = [0]; tot = 0
for k, ps in prims.items():
    o = 0; A = [[] for _ in range(6)]
    for p in ps:
        for i in range(5): A[i].append(p[i])
        A[5].append(p[5]+o); o += len(p[0])
    V, N_, U, Wt, C, F = [np.concatenate(a) for a in A]; idx = np.argsort(-Wt, 1)[:, :4]; w4 = np.take_along_axis(Wt, idx, 1); w4 /= w4.sum(1, keepdims=True); idx[w4 == 0] = 0; tot += len(F); U = np.stack([U[:, 0], 1-U[:, 1]], 1)
    w8 = np.floor(w4*255+.5).astype(int); w8[:, 0] += 255-w8.sum(1); tiled = k.replace('lod_', '') not in ('cloth', 'sleeves', 'skin', 'eyes')
    at = {'POSITION': accessor(np.round(V/SC*32767).astype(np.int16), 5122, 'VEC3', 34962, True, True), 'NORMAL': accessor(np.round(unit(N_)*127).astype(np.int8), 5120, 'VEC3', 34962, norm=True), 'JOINTS_0': accessor(idx.astype(np.uint8), 5121, 'VEC4', 34962), 'WEIGHTS_0': accessor(w8.astype(np.uint8), 5121, 'VEC4', 34962, norm=True)}
    if k != 'shadow': at['TEXCOORD_0'] = accessor(U.astype(np.float32), 5126, 'VEC2', 34962) if tiled else accessor(np.round(np.clip(U, 0, 1)*65535).astype(np.uint16), 5123, 'VEC2', 34962, norm=True)
    if tiled and k != 'shadow': at['COLOR_0'] = accessor(np.round(np.clip(np.concatenate([C[:, :3]**2.0, C[:, 3:]], 1), 0, 1)*65535).astype(np.uint16), 5123, 'VEC4', 34962, norm=True)
    big = len(V) > 65535
    meshes.append({'name': k, 'primitives': [{'attributes': at, 'indices': accessor(F.ravel().astype(np.uint32 if big else np.uint16), 5125 if big else 5123, 'SCALAR', 34963), 'material': mi(k.replace('lod_', ''))}]}); nodes.append({'name': 'mesh_'+k, 'mesh': len(meshes)-1, 'skin': 0}); roots.append(len(nodes)-1); print(f'  {k}: {len(V)} verts {len(F)} tris')
gl = {'asset': {'version': '2.0', 'generator': 'kav-maga build_character.py', 'copyright': 'Body: MakeHuman CC0. Uniform and gear: Kav Maga.'}, 'scene': 0, 'scenes': [{'nodes': roots}], 'nodes': nodes, 'meshes': meshes, 'skins': [skin], 'materials': mats, 'images': images, 'samplers': [{'wrapS': 10497, 'wrapT': 10497, 'magFilter': 9729, 'minFilter': 9987}], 'textures': [{'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': i}}} for i in range(len(imgs))], 'extensionsUsed': ['KHR_mesh_quantization', 'EXT_texture_webp'], 'extensionsRequired': ['KHR_mesh_quantization', 'EXT_texture_webp'], 'accessors': acc, 'bufferViews': views, 'buffers': [{'byteLength': 0}]}
while len(blob) % 4: blob.append(0)
gl['buffers'][0]['byteLength'] = len(blob); js = json.dumps(gl).encode(); js += b' '*(-len(js) % 4)
with open(os.path.join(OUT, 'soldier.glb'), 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 28+len(js)+len(blob))+struct.pack('<II', len(js), 0x4E4F534A)+js+struct.pack('<II', len(blob), 0x004E4942)+blob)
log('textures KB', {k: len(v)//1024 for k, v in TEX.items()}); log('total', tot, 'tris', (28+len(js)+len(blob))//1024, 'KB')
