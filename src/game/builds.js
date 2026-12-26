import { topology } from './board.js';

export function buildError(pieces, players, knights) {
  const shape = topology({ players });
  if (!Array.isArray(pieces) || pieces.length > shape.edges.length + shape.vertices.length)
    return 'Invalid piece list';
  const occupied = new Set();
  const counts = new Map(
    players.map((p) => [p.id, { road: 0, settlement: 0, city: 0, knight: 0, strength: 0 }]),
  );
  for (const piece of pieces) {
    if (!piece || !counts.has(piece.player)) return 'Unknown piece owner';
    const { id, kind, strength, active } = piece;
    const road = kind === 'road';
    if (
      !['road', 'settlement', 'city', 'knight'].includes(kind) ||
      !Number.isInteger(id) ||
      !(road ? shape.edges : shape.vertices)[id]
    )
      return 'Invalid piece position';
    const key = (road ? 'E' : 'I') + id;
    if (occupied.has(key)) return 'Two pieces at ' + key;
    occupied.add(key);
    const count = counts.get(piece.player);
    if (kind === 'knight') {
      if (!knights || ![1, 2, 3].includes(strength) || typeof active !== 'boolean') return 'Invalid knight';
      if (active) count.strength += strength;
      if (count.strength > 12) return 'Active strength exceeds 12';
    }
    const limit = { road: 15, settlement: 5, city: 4, knight: 6 }[kind];
    if (++count[kind] > limit)
      return 'Too many ' + kind + ' pieces for ' + players.find((p) => p.id === piece.player).name;
  }
  return null;
}

// A photograph records current positions. Replaying imaginary construction
// order would reject disconnected roads and previously upgraded cities.
export function loadBuilds(state, pieces) {
  const error = buildError(pieces, state.players, Boolean(state.ck));
  if (error) return error;
  const buildings = new Map(),
    roads = new Map(),
    units = new Map();
  for (const p of pieces) {
    if (p.kind === 'road') roads.set(p.id, p.player);
    else if (p.kind === 'knight')
      units.set(p.id, { player: p.player, strength: p.strength, active: p.active });
    else buildings.set(p.id, { player: p.player, kind: p.kind });
  }
  if (state.ck) {
    const city = (v, id) => buildings.get(v)?.kind === 'city' && buildings.get(v).player === id;
    for (const [field, m] of state.ck.metros) if (!city(m.vertex, m.player)) state.ck.metros.delete(field);
    for (const [id, t] of state.ck.tracks) {
      for (const v of t.walls) if (!city(v, id)) t.walls.delete(v);
      t.active = 0;
    }
    for (const unit of units.values())
      if (unit.active) state.ck.tracks.get(unit.player).active += unit.strength;
  }
  state.buildings = buildings;
  state.roads = roads;
  state.units = units;
}

export const locationKey = (p) => (p.kind === 'road' ? 'E' : 'I') + p.id;

export function currentBuilds(state) {
  return [
    ...Array.from(state.roads, ([id, player]) => ({ id, player, kind: 'road' })),
    ...Array.from(state.buildings, ([id, b]) => ({ id, ...b })),
    ...Array.from(state.units, ([id, k]) => ({ id, kind: 'knight', ...k })),
  ];
}

const indexPieces = (list) => new Map(list.map((p) => [locationKey(p), p]));
const same = (a, b) =>
  a === b ||
  (a &&
    b &&
    a.kind === b.kind &&
    a.player === b.player &&
    (a.kind !== 'knight' || (a.active === b.active && a.strength === b.strength)));

// Missing detections, colour conflicts and apparent downgrades never erase saved pieces.
export function suggestBuilds(current, detected) {
  const sites = indexPieces(current);
  for (const p of detected) {
    const old = sites.get(locationKey(p));
    if (!old || (old.player === p.player && old.kind === 'settlement' && p.kind === 'city')) {
      sites.set(locationKey(p), p);
    }
  }
  return [...sites.values()];
}

export function changesBetween(current, next) {
  const a = indexPieces(current),
    b = indexPieces(next);
  return [...new Set([...a.keys(), ...b.keys()])]
    .filter((k) => !same(a.get(k), b.get(k)))
    .map((k) => ({ before: a.get(k) ?? null, after: b.get(k) ?? null }));
}

export function validChanges(changes, players, knights) {
  if (!Array.isArray(changes) || !changes.length || changes.length > 189) return false;
  const seen = new Set();
  return changes.every((c) => {
    if (!c || (c.before === null && c.after === null)) return false;
    for (const p of [c.before, c.after]) {
      if (p !== null && buildError([p], players, knights)) return false;
    }
    const key = locationKey(c.before ?? c.after);
    if (seen.has(key) || (c.after && locationKey(c.after) !== key)) return false;
    seen.add(key);
    return !same(c.before, c.after);
  });
}

export function applyChanges(state, changes) {
  if (!state.board || !validChanges(changes, state.players, Boolean(state.ck))) return 'Invalid photo update';
  const sites = indexPieces(currentBuilds(state));
  const totals = new Map();
  if (state.ck) for (const [id, t] of state.ck.tracks) totals.set(id, t.active);
  for (const { before, after } of changes) {
    const key = locationKey(before ?? after);
    if (!same(sites.get(key) ?? null, before)) return 'Board changed at ' + key;
    if (after) sites.set(key, after);
    else sites.delete(key);
    for (const p of [before, after]) {
      if (p?.kind === 'knight' && p.active) {
        totals.set(p.player, totals.get(p.player) + (p === before ? -1 : 1) * p.strength);
      }
    }
  }
  if ([...totals.values()].some((n) => n > 12 || n < 0)) return 'Check active strength in Players';
  const error = loadBuilds(state, [...sites.values()]);
  if (error) return error;
  // Keep manually recorded strength from knights without board positions.
  for (const [id, n] of totals) state.ck.tracks.get(id).active = n;
}
