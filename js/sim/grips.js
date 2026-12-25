// Only the hand anchors from the corresponding weapon model: the same numbers as in js/game/steel.js.
export const grips = {
  m16: p => ({ id: 'm16', slide: .058, grip: [0, -.095, .1], fore: [0, p.grip === 'fore' ? -.058 : -.022, -.25], magAt: [0, -.14, -.045], charge: [-.02, -.01, .0], release: true, butt: .4 }),
  uzi: p => ({ id: 'uzi', slide: .066, handle: true, grip: [0, -.09, .06], fore: [0, p.grip === 'fore' ? -.07 : -.036, -.105], magAt: [0, -.19, .055], charge: [-.004, .032, -.06], butt: p.grip === 'light' ? .3 : .41 }),
  m1014: p => ({ id: 'm1014', slide: .06, tube: true, grip: [0, -.056, .132], fore: [0, p.grip === 'fore' ? -.066 : -.034, -.29], magAt: [0, -.08, -.03], charge: [.018, .02, -.06], butt: .39 }),
  svd: () => ({ id: 'svd', slide: .06, grip: [0, -.085, .12], fore: [0, -.016, -.3], magAt: [0, -.108, -.058], charge: [.034, .022, -.07], butt: .435 }),
  m9: p => ({ id: 'm9', slide: .035, grip: [0, -.055, .05], fore: [.02, -.07, .044], magAt: [0, -.102, .056], charge: [0, .028, .06], butt: .5, pistol: true }),
  shaham: p => ({ id: 'shaham', slide: .06, grip: [0, -.085, .12], fore: [0, p.grip === 'fore' ? -.046 : -.016, p.grip === 'fore' ? -.225 : -.21], magAt: [0, -.15, -.095], charge: [.034, .022, -.07], butt: .4 }),
  tzira: p => ({ id: 'tzira', slide: .05, grip: [0, -.115, .072], fore: [0, p.grip === 'fore' ? -.064 : -.034, -.2], magAt: [0, -.18, -.11], charge: [-.03, .015, -.19], butt: .38 }),
  raam: p => ({ id: 'raam', slide: .1, pump: true, tube: true, grip: [0, -.056, .124], fore: [0, p.grip === 'fore' ? -.08 : -.048, -.27], magAt: [0, -.075, -.02], charge: [0, -.048, -.27], butt: .385 }),
  ofek: p => ({ id: 'ofek', bore: .029, slide: .08, turnBolt: true, grip: [0, -.05, .166], fore: [0, -.006, -.22], magAt: [0, -.066, .016], charge: [.038, .004, .04], butt: .45 }),
  ziz: p => ({ id: 'ziz', slide: .038, grip: [0, -.045, .04], fore: [.02, -.06, .035], magAt: [0, -.096, .046], charge: [0, .034, .045], butt: .5, pistol: true }),
};
