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
