# The pictures of the weapons, from the downloads to what the game loads (sheets.json says what goes where):
#   python -X utf8 -I art/weapons/paint.py "folder with the downloads" [layer ...]
# <layer>.webp: colour with the shade of the corners in it. <layer>-r.webp, grey, four pictures one under the other: slope across, slope up, roughness, metal.
# full/ is 2048 wide, half/ 1024 (phones and weak computers). all.webp and all-r.webp: every weapon at 512, five in a row, for the weapons of others.
import sys, os, json; import numpy as np; from PIL import Image
Image.MAX_IMAGE_PIXELS = None; here = os.path.dirname(os.path.abspath(__file__)); src = sys.argv[1]; out = os.path.join(here, '..', '..', 'assets', 'weapons'); conf = json.load(open(os.path.join(here, 'sheets.json'), encoding='utf8')); FULL = 2048
def pic(path, size, mode='RGB'):
    i = Image.open(os.path.join(src, path)); i = i.convert(mode); return np.asarray(i.resize((size, size), Image.BOX if i.width % size == 0 else Image.LANCZOS), dtype=np.float32) / 255
def load(s, n):
    if 'set' in s: b = s['set']; c, q, r, m, a = pic(b + '_Base_color.png', n), pic(b + '_Normal_OpenGL.png', n), pic(b + '_Roughness.png', n, 'L'), pic(b + '_Metallic.png', n, 'L'), pic(b + '_Mixed_AO.png', n, 'L')
    else:
        names = ('_BaseColor.jpg', '_Normal.jpg', '_ORM.jpg') if 'orm' in s else ('_diff_2k.jpg', '_nor_gl_2k.jpg', '_arm_2k.jpg'); b = s.get('orm') or s['arm']; c, q, o = (pic(b + x, n) for x in names); a, r, m = o[..., 0], o[..., 1], o[..., 2]
    if s.get('black'): # wood becomes black plastic
        wood = np.clip((c[..., 0] - c[..., 2] - .06) * 12, 0, 1)[..., None]; grey = c.mean(-1, keepdims=True); c = c * (1 - wood) + (.075 + grey * .16) * wood; r = r * (1 - wood[..., 0]) + np.clip(r + .18, 0, .8) * wood[..., 0]
    return np.clip(c * np.power(a, .8)[..., None], 0, 1), q, r, m
def save(a, name, q): os.makedirs(os.path.dirname(name), exist_ok=True); Image.fromarray(np.clip(a * 255 + .5, 0, 255).astype(np.uint8)).save(name, quality=q, method=5); return os.path.getsize(name) >> 10
def shrink(a, k): h, w = a.shape[0] // k, a.shape[1] // k; return a[:h * k, :w * k].reshape(h, k, w, k, *a.shape[2:]).mean((1, 3))
want = sys.argv[2:]; tiny = os.path.join(os.environ.get('TEMP', '.'), 'kav-weapons'); os.makedirs(tiny, exist_ok=True)
for li, layer in enumerate(conf['layers']):
    if want and layer not in want: continue
    c = np.zeros((FULL, FULL, 3), np.float32) + .1; q = np.zeros((FULL, FULL, 2), np.float32) + .5; r = np.zeros((FULL, FULL), np.float32) + .6; m = np.zeros((FULL, FULL), np.float32)
    for s in conf['skins']:
        if s['layer'] != li or s.get('same'): continue # same: a weapon that wears the picture of another
        x, y, w, h = (round(v * FULL) for v in s['rect']); a, b, d, e = load(s, w); at = (slice(y, y + h), slice(x, x + w)); c[at] = a; q[at] = b[..., :2]; r[at] = d; m[at] = e
    kb = []
    for folder, k in (('full', 1), ('half', 2)): S = FULL // k; C, Q, R, M = (shrink(v, k) if k > 1 else v for v in (c, q, r, m)); kb += [save(C, f'{out}/{folder}/{layer}.webp', 82), save(np.concatenate([Q[..., 0], Q[..., 1], R, M]), f'{out}/{folder}/{layer}-r.webp', 78)]
    np.savez(os.path.join(tiny, layer), c=shrink(c, 4), q=shrink(q, 4), r=shrink(r, 4), m=shrink(m, 4)); print(layer, 'full', kb[0], '+', kb[1], 'KB, half', kb[2], '+', kb[3], 'KB', flush=True)
have = [os.path.join(tiny, l + '.npz') for l in conf['layers']]
if all(os.path.exists(f) for f in have):
    A = [dict(np.load(f)) for f in have]; grid = lambda f: np.concatenate([np.concatenate([f(a) for a in A[i:i + 5]], 1) for i in range(0, len(A), 5)])
    print('all', save(grid(lambda a: a['c']), f'{out}/all.webp', 80), '+', save(np.concatenate([grid(lambda a: a['q'][..., 0]), grid(lambda a: a['q'][..., 1]), grid(lambda a: a['r']), grid(lambda a: a['m'])]), f'{out}/all-r.webp', 76), 'KB')
