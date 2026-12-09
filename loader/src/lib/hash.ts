// A short stable hash of plain data (objects with their keys sorted, Maps, Sets, arrays), for keeping results by their inputs.
function canon(x: unknown): unknown {
  if (x instanceof Map)
    return [
      'Map',
      [...x.entries()].map(([k, v]) => [canon(k), canon(v)]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    ];
  if (x instanceof Set) return ['Set', [...x].map(canon).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))];
  if (Array.isArray(x)) return x.map(canon);
  if (x && typeof x === 'object')
    return Object.fromEntries(
      Object.keys(x)
        .sort()
        .map(k => [k, canon((x as Record<string, unknown>)[k])]),
    );
  return x === undefined ? null : x;
}
/** FNV-1a over the canonical JSON: not a security hash, only a change detector */
export function hashOf(x: unknown): string {
  const s = JSON.stringify(canon(x));
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16) + ':' + s.length;
}
