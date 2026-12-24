// Single source of truth for weapon balance. Pure data: the server must load the same numbers.
// spread/recoil are radians, range is metres to full falloff, times are seconds.
export const WEAPONS = {
  shaham: { name: 'שחם', kind: 'רובה סער', slot: 1, dmg: 28, head: 1.5, rpm: 660, mag: 30, reserve: 120, reload: 2.1, spread: 0.022, adsSpread: 0.003, recoil: 0.011, range: 60, adsTime: 0.2, move: 0.95, zoom: 0.72, auto: true, pellets: 1 },
  tzira:  { name: 'צרעה', kind: 'תת־מקלע', slot: 1, dmg: 21, head: 1.35, rpm: 880, mag: 34, reserve: 136, reload: 1.7, spread: 0.028, adsSpread: 0.008, recoil: 0.009, range: 28, adsTime: 0.16, move: 1.05, zoom: 0.8, auto: true, pellets: 1 },
  raam:   { name: 'רעם', kind: 'רובה ציד', slot: 1, dmg: 15, head: 1.1, rpm: 75, mag: 6, reserve: 30, reload: 2.8, spread: 0.055, adsSpread: 0.04, recoil: 0.05, range: 14, adsTime: 0.2, move: 1, zoom: 0.85, auto: false, pellets: 9 },
  ofek:   { name: 'אופק', kind: 'רובה צלפים', slot: 1, dmg: 95, head: 2, rpm: 46, mag: 5, reserve: 25, reload: 3, spread: 0.07, adsSpread: 0.0003, recoil: 0.06, range: 180, adsTime: 0.3, move: 0.88, zoom: 0.28, auto: false, pellets: 1 },
  ziz:    { name: 'זיז', kind: 'אקדח', slot: 2, dmg: 30, head: 1.5, rpm: 380, mag: 12, reserve: 48, reload: 1.3, spread: 0.02, adsSpread: 0.005, recoil: 0.016, range: 26, adsTime: 0.13, move: 1.08, zoom: 0.85, auto: false, pellets: 1 },
  // The second weapon of each role. The first one listed for a role is the one a new player gets.
  m16:    { name: 'M16A4', kind: 'רובה סער', slot: 1, dmg: 35, head: 1.5, rpm: 480, mag: 30, reserve: 120, reload: 2.35, spread: 0.022, adsSpread: 0.0018, recoil: 0.014, range: 85, adsTime: 0.23, move: 0.95, zoom: 0.72, auto: false, pellets: 1 },
  uzi:    { name: 'Uzi', kind: 'תת־מקלע', slot: 1, dmg: 24, head: 1.35, rpm: 660, mag: 32, reserve: 128, reload: 1.9, spread: 0.023, adsSpread: 0.008, recoil: 0.008, range: 24, adsTime: 0.16, move: 1.07, zoom: 0.8, auto: true, pellets: 1 },
  m1014:  { name: 'M1014', kind: 'רובה ציד', slot: 1, dmg: 12, head: 1.1, rpm: 135, mag: 7, reserve: 28, reload: 3.2, spread: 0.061, adsSpread: 0.042, recoil: 0.042, range: 12, adsTime: 0.2, move: 1, zoom: 0.85, auto: false, pellets: 8 },
  svd:    { name: 'SVD', kind: 'רובה צלפים', slot: 1, dmg: 54, head: 1.7, rpm: 125, mag: 10, reserve: 40, reload: 2.6, spread: 0.07, adsSpread: 0.001, recoil: 0.038, range: 130, adsTime: 0.26, move: 0.88, zoom: 0.4, auto: false, pellets: 1 },
  m9:     { name: 'M9', kind: 'אקדח', slot: 2, dmg: 28, head: 1.5, rpm: 420, mag: 15, reserve: 60, reload: 1.4, spread: 0.02, adsSpread: 0.005, recoil: 0.011, range: 26, adsTime: 0.13, move: 1.08, zoom: 0.85, auto: false, pellets: 1 },
};
export const STREAKS = [
  { id: 'scan', name: 'סורק', kills: 3, key: '3' },
  { id: 'vest', name: 'אפוד', kills: 5, key: '4' },
  { id: 'strike', name: 'הפגזה', kills: 7, key: '5' },
];
export const MODES = {
  tdm: { name: 'קרב קבוצות', brief: 'הקבוצה הראשונה שמגיעה ל־40 חיסולים מנצחת.', limit: 40, time: 480 },
  dom: { name: 'שליטה', brief: 'החזיקו בנקודות א, ב ו־ג. כל נקודה מזכה בניקוד לאורך זמן.', limit: 100, time: 480 },
};
