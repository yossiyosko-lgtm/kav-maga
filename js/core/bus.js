// Event bus between the match (local or networked) and the UI. Event list: docs/CONTRACT.md
const map = new Map();
export const on = (type, fn) => {
  if (!map.has(type)) map.set(type, new Set());
  map.get(type).add(fn);
  return () => map.get(type).delete(fn);
};
export const emit = (type, data = {}) => map.get(type)?.forEach(fn => fn(data));
