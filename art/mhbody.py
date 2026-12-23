"""Loads the MakeHuman CC0 base mesh, shapes it, and reduces its rig to a small game skeleton."""
import json, os
import numpy as np
SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'makehuman')
P = lambda n: os.path.join(SRC, n)

def load():
    V, VT, groups, g = [], [], {}, None
    for l in open(P('base.obj'), encoding='utf-8'):
        s = l.split()
        if not s: continue
        if s[0] == 'v': V.append([float(x) for x in s[1:4]])
        elif s[0] == 'vt': VT.append([float(x) for x in s[1:3]])
        elif s[0] == 'g': g = s[1]; groups.setdefault(g, [])
        elif s[0] == 'f': groups[g].append([[int(y) - 1 for y in x.split('/')[:2]] for x in s[1:]])
    V = np.array(V); VT = np.array(VT)
    for n, w in (('caucasian-male-young', 1), ('universal-male-young-averagemuscle-averageweight', .45),
                 ('universal-male-young-maxmuscle-averageweight', .55), ('male-young-maxmuscle-averageweight-idealproportions', .55)):
        for l in open(P(n + '.target'), encoding='utf-8'):
            if l[0] == '#' or not l.strip(): continue
            i, x, y, z = l.split(); V[int(i)] += w * np.array([float(x), float(y), float(z)])
    return V, VT, groups

BONES = ['hips', 'spine', 'spine1', 'chest', 'neck', 'head']
for s in 'LR': BONES += [b + s for b in ('clav', 'uarm', 'larm', 'hand', 'fing1', 'fing2', 'index1', 'index2', 'thumb1', 'thumb2', 'uleg', 'lleg', 'foot', 'toe')]
PARENT = {'hips': None, 'spine': 'hips', 'spine1': 'spine', 'chest': 'spine1', 'neck': 'chest', 'head': 'neck'}
for s in 'LR': PARENT.update({'clav'+s: 'chest', 'uarm'+s: 'clav'+s, 'larm'+s: 'uarm'+s, 'hand'+s: 'larm'+s, 'fing1'+s: 'hand'+s, 'fing2'+s: 'fing1'+s, 'index1'+s: 'hand'+s, 'index2'+s: 'index1'+s, 'thumb1'+s: 'hand'+s, 'thumb2'+s: 'thumb1'+s, 'uleg'+s: 'hips', 'lleg'+s: 'uleg'+s, 'foot'+s: 'lleg'+s, 'toe'+s: 'foot'+s})

def rig(V):
    sk = json.load(open(P('default.mhskel'), encoding='utf-8')); J = sk['joints']; B = sk['bones']
    at = lambda b, end='head': V[J[B[b][end]]].mean(0)
    keep = {'root': 'hips', 'spine05': 'spine', 'spine03': 'spine1', 'spine02': 'chest', 'neck01': 'neck', 'head': 'head'}
    for s in 'LR':
        t = '.' + s
        keep.update({'clavicle'+t: 'clav'+s, 'shoulder01'+t: 'uarm'+s, 'lowerarm01'+t: 'larm'+s, 'wrist'+t: 'hand'+s, 'finger1-1'+t: 'thumb1'+s, 'finger1-2'+t: 'thumb2'+s,
                     'finger2-1'+t: 'index1'+s, 'finger2-2'+t: 'index2'+s, 'upperleg01'+t: 'uleg'+s, 'lowerleg01'+t: 'lleg'+s, 'foot'+t: 'foot'+s})
        for f in '345': keep['finger'+f+'-1'+t] = 'fing1'+s; keep['finger'+f+'-2'+t] = 'fing2'+s
        for f in '12345': keep['toe'+f+'-1'+t] = 'toe'+s
    pos = {'hips': at('root'), 'spine': at('spine05'), 'spine1': at('spine03'), 'chest': at('spine02'), 'neck': at('neck01'), 'head': at('head')}
    for s in 'LR':
        t = '.' + s
        pos.update({'clav'+s: at('clavicle'+t), 'uarm'+s: at('upperarm01'+t), 'larm'+s: at('lowerarm01'+t), 'hand'+s: at('wrist'+t), 'fing1'+s: at('finger3-1'+t)*.5+at('finger4-1'+t)*.5, 'fing2'+s: at('finger3-2'+t)*.5+at('finger4-2'+t)*.5,
                    'index1'+s: at('finger2-1'+t), 'index2'+s: at('finger2-2'+t), 'thumb1'+s: at('finger1-1'+t), 'thumb2'+s: at('finger1-2'+t), 'uleg'+s: at('upperleg01'+t), 'lleg'+s: at('lowerleg01'+t), 'foot'+s: at('foot'+t), 'toe'+s: at('toe3-1'+t)})
    W = np.zeros((len(V), len(BONES)))
    def owner(b):
        while b not in keep: b = B[b]['parent']
        return BONES.index(keep[b])
    for b, lst in json.load(open(P('default_weights.mhw'), encoding='utf-8'))['weights'].items():
        a = np.array(lst); np.add.at(W[:, owner(b)], a[:, 0].astype(int), a[:, 1])
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    marks = {b + '.' + e: at(b, e) for b in B for e in ('head', 'tail') if owner(b) == BONES.index('head')}
    return pos, W, marks
if __name__ == '__main__':
    V, VT, G = load(); pos, W, marks = rig(V)
    print({k: len(v) for k, v in G.items() if not k.startswith('joint')})
    ids = np.unique([c[0] for f in G['body'] for c in f]); b = V[ids]; print('body', len(ids), b.min(0), b.max(0))
    for k, v in pos.items():
        if not k.endswith('R'): print(k, v.round(2))
    for k, v in marks.items():
        if '.R.' not in k: print(k, v.round(2), end=' | ')
    dom = W.argmax(1)
    print(); print({n: int((dom[ids] == i).sum()) for i, n in enumerate(BONES)})
    uv = {}
    for f in G['body']: uv.setdefault(BONES[dom[f[0][0]]].rstrip('LR'), []).extend(c[1] for c in f)
    for k, v in uv.items(): print(k, VT[v].min(0).round(3), VT[v].max(0).round(3))
