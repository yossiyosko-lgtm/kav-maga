export function rayCapsule(o, d, a, b, r) {
  const ba = b.clone().sub(a), oa = o.clone().sub(a), bb = ba.dot(ba), bd = ba.dot(d), bo = ba.dot(oa), od = d.dot(oa), oo = oa.dot(oa), A = bb - bd * bd; let B = bb * od - bo * bd, C = bb * oo - bo * bo - r * r * bb, h = B * B - A * C;
  if (A > 1e-9 && h >= 0) { const t = (-B - Math.sqrt(h)) / A, y = bo + t * bd; if (y > 0 && y < bb) return t > 0 ? t : Infinity; }
  let best = Infinity; for (const c of [a, b]) { const oc = o.clone().sub(c); B = d.dot(oc); C = oc.dot(oc) - r * r; h = B * B - C; if (h > 0) { const t = -B - Math.sqrt(h); if (t > 0) best = Math.min(best, t); } } return best;
}
