// Only the hand anchors from the corresponding weapon model.
export const grips = {
  m16: p => ({id:'m16',grip:[0,-.09,.138],fore:p.grip==='fore'?[0,-.072,-.268]:[0,-.026,-.27],magAt:[0,-.16,-.05],charge:[-.026,-.004,.02],slide:.058,release:true,butt:.4}),
  uzi: p => ({id:'uzi',grip:[0,-.086,.06],fore:p.grip==='fore'?[0,-.086,-.12]:[0,-.05,-.105],magAt:[0,-.17,.053],charge:[-.006,.058,-.103],slide:.066,handle:true,butt:p.grip==='light'?.3:.36}),
  m1014: p => ({id:'m1014',grip:[0,-.092,.136],fore:p.grip==='fore'?[0,-.082,-.268]:[0,-.042,-.26],magAt:[0,-.08,-.03],charge:[.042,.012,-.002],slide:.078,tube:true,butt:.415}),
  svd: () => ({id:'svd',grip:[0,-.094,.146],fore:[0,-.034,-.27],magAt:[0,-.105,-.075],charge:[.04,.014,-.066],slide:.078,butt:.432}),
  m9: () => ({id:'m9',grip:[0,-.066,.052],fore:[.02,-.08,.046],magAt:[0,-.145,.07],charge:[0,.038,.064],slide:.04,butt:.5,pistol:true}),
  shaham: p => ({ id: "shaham", slide:.06, grip: [0, -.085, .125], fore: [0, p.grip === 'fore' ? -.05 : -.03, p.grip === 'fore' ? -.33 : -.29], magAt: [0, -.17, -.07], charge: [-.045, .03, -.02], butt: .4 }),
  tzira: p => ({ id: "tzira", slide:.05, grip: [0, -.08, .09], fore: [0, p.grip === 'fore' ? -.055 : -.03, -.225], magAt: [0, -.18, -.095], charge: [-.048, .026, -.1], butt: .34 }),
  raam: p => ({ id: "raam", slide:.1, pump:true, grip: [0, -.045, .185], fore: [0, p.grip === 'fore' ? -.062 : -.04, -.34], magAt: [0, -.075, -.02], charge: [0, -.04, -.34], butt: .41 }),
  ofek: p => ({ id: "ofek", slide:.08, turnBolt:true, bore:.03, grip: [0, -.085, .125], fore: [0, -.032, -.22], magAt: [0, -.1, -.05], charge: [.062, .017, .125], butt: .45 }),
  ziz: p => ({ id: "ziz", slide:.038, grip: [0, -.07, .055], fore: [.02, -.085, .05], magAt: [0, -.165, .078], charge: [0, .045, .06], butt: .5, pistol: true }),
};
