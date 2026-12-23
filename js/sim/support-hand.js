import { Euler, Quaternion } from 'three';

// Rotate the support shoulder in chest space. Both rigs use YXZ.
const forward = new Quaternion().setFromEuler(new Euler(0, -.42, .1, 'YXZ'));
export function supportShoulder(chest) {
  return chest.clone().multiply(forward);
}

// Slide the target wrist towards the stock until it reaches the arm's reach
// sphere. Keep a little elbow bend. Fade out as the hand leaves the fore-end.
export function fitSupportWrist(wrist, root, lengths, weaponRotation, contact) {
  const reach = (lengths[0] + lengths[1]) * .985;
  const offset = wrist.clone().sub(root);
  const excess = offset.lengthSq() - reach * reach;
  if (excess <= 0) return;
  const back = offset.clone().set(0, 0, 1).applyQuaternion(weaponRotation);
  const along = offset.dot(back);
  if (along >= 0) return;
  const shift = -along - Math.sqrt(Math.max(0, along * along - excess));
  wrist.addScaledVector(back, shift * contact);
}
