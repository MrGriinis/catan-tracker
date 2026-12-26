export const disciplines = {green:'Science', blue:'Politics', yellow:'Trade'};
export const limits = {green:5, blue:5, yellow:5, active:12, points:20};

export function startKnights(players) {
  const tracks = new Map(players.map(p => [p.id, {
    green:0, blue:0, yellow:0, active:0, walls:new Set(), points:0, defenders:0,
  }]));
  return {tracks, ships:0, attacks:0, metros:new Map(), lastBattle:null};
}

export function cities(state, id) {
  return [...state.buildings].filter(([,b]) => b.kind === 'city' && b.player === id).map(([v]) => v);
}

export function updateCity(state, {player, field, delta}) {
  const ck = state.ck;
  const t = ck?.tracks.get(player);
  if (!t || !Object.hasOwn(limits,field) || ![1,-1].includes(delta)) return 'Invalid city change';
  const next = t[field] + delta;
  if (next < 0 || next > limits[field]) return 'Outside the allowed range';
  const owned = cities(state,player);

  if (Object.hasOwn(disciplines,field)) {
    if (delta < 0) return 'Use Undo to reverse an improvement';
    if (!owned.length) return 'Build a city first';
    const current = ck.metros.get(field);
    if (next >= 4 && (!current || ck.tracks.get(current.player)[field] < next) && current?.player !== player) {
      const available = owned.filter(v => ![...ck.metros.values()].some(m => m.vertex === v));
      const vertex = available.includes(t.capital) ? t.capital : available[0];
      if (vertex == null) return 'A metropolis needs a free city';
      ck.metros.set(field,{player,vertex});
    }
  }
  t[field] = next;
}

export function defence(state) {
  const rows = [...state.ck.tracks].map(([id,t]) => ({id, active:t.active, owned:cities(state,id)}));
  const strength = rows.reduce((n,r) => n+r.active,0);
  const attackers = rows.reduce((n,r) => n+r.owned.length,0);
  return {rows,strength,attackers};
}

// Resolve before production. A pillaged city produces as a settlement on this roll.
export function resolveEvent(state, symbol, first) {
  const ck = state.ck;
  if (!ck || !symbol) return null;
  if (Object.hasOwn(disciplines,symbol)) {
    const eligible = [...ck.tracks].filter(([,t]) => t[symbol] && first <= t[symbol]+1);
    return {draw:eligible.map(([id]) => id), discipline:disciplines[symbol]};
  }
  if (symbol !== 'ship' || ++ck.ships < 7) return null;
  ck.ships = 0;
  ck.attacks++;
  const {rows,strength,attackers} = defence(state);
  const battle = {strength,attackers,losers:[],leaders:[]};
  if (strength >= attackers) {
    const best = Math.max(...rows.map(r => r.active));
    battle.leaders = rows.filter(r => best > 0 && r.active === best).map(r => r.id);
    if (battle.leaders.length === 1) ck.tracks.get(battle.leaders[0]).defenders++;
  } else {
    const protectedCities = new Set([...ck.metros.values()].map(m => m.vertex));
    const vulnerable = rows.filter(r => r.owned.some(v => !protectedCities.has(v)));
    const lowest = Math.min(...vulnerable.map(r => r.active));
    for (const r of vulnerable.filter(r => r.active === lowest)) {
      const t = ck.tracks.get(r.id);
      const choices = r.owned.filter(v => !protectedCities.has(v));
      const vertex = choices.includes(t.priority) ? t.priority : choices[0];
      state.buildings.set(vertex,{player:r.id,kind:'settlement'});
      t.walls.delete(vertex);
      battle.losers.push({id:r.id,vertex});
    }
  }
  for (const t of ck.tracks.values()) t.active = 0;
  for (const unit of state.units.values()) unit.active = false;
  ck.lastBattle = battle;
  return {battle};
}
