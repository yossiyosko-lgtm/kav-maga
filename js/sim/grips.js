// Only the hand anchors from the corresponding weapon model.
export const grips = {
  shaham: p => ({ id: "shaham", grip: [0, -.085, .125], fore: [0, p.grip === 'fore' ? -.05 : -.03, p.grip === 'fore' ? -.33 : -.29], magAt: [0, -.17, -.07], charge: [-.045, .03, -.02], butt: .4 }),
  tzira: p => ({ id: "tzira", grip: [0, -.08, .09], fore: [0, p.grip === 'fore' ? -.055 : -.03, -.225], magAt: [0, -.18, -.095], charge: [-.048, .026, -.1], butt: .34 }),
  raam: p => ({ id: "raam", grip: [0, -.045, .185], fore: [0, p.grip === 'fore' ? -.062 : -.04, -.34], magAt: [0, -.075, -.02], charge: [0, -.04, -.34], butt: .41 }),
  ofek: p => ({ id: "ofek", grip: [0, -.085, .125], fore: [0, -.032, -.22], magAt: [0, -.1, -.05], charge: [.062, .017, .125], butt: .45 }),
  ziz: p => ({ id: "ziz", grip: [0, -.07, .055], fore: [.02, -.085, .05], magAt: [0, -.165, .078], charge: [0, .045, .06], butt: .5, pistol: true }),
};
