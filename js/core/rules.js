// Health, equipment and match types. Pure data: a server must load the same numbers. Weapon numbers stay in weapons.js.
import { MODES as BASE } from './weapons.js';
export const HEALTH = 150, PART = 50;            // health comes in parts: resting fills only the part that is broken, a bandage fills everything
export const REST = 6, MEND = 20;                // seconds without being hit before resting helps, and health per second after that
export const KITS = 2, HEAL = 2.6;               // bandages in a life, and seconds to put one on
export const NADES = { frag: { name: 'רסס', key: 'KeyG', fuse: 2.6 }, smoke: { name: 'עשן', key: 'KeyT', fuse: 1.5 } }; // one of each in a life
export const BLAST = 6.5, SMOKE = { size: 3.7, life: 15 };
export const SQUAD = 3;                          // bots one player can command
export const MODES = { ...BASE, rounds: { name: 'סבבים', brief: 'מי שנפל מחכה לסבב הבא. לוקחים סבב כשכל היריבים נפלו, או בכיבוש הנקודה שנפתחת באמצע המפה אחרי 50 שניות. ארבעה סבבים מנצחים.', limit: 4, time: 110, point: 60, rounds: true } };
