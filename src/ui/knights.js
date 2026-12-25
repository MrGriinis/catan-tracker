import { cities, defence, disciplines, limits } from '../game/knights.js';
import { esc } from './charts.js';

const labels = {...disciplines, active:'Active strength', points:'Card VP'};

export function overview(state) {
  const ck = state.ck;
  if (!ck) return '';
  const name = id => esc(state.players.find(p => p.id === id)?.name ?? '');
  const {strength,attackers} = defence(state);
  const event = state.rolls.at(-1)?.outcome;
  const last = ck.lastBattle;
  const result = last && (last.strength < last.attackers
    ? 'Pillaged · ' + (last.losers.map(r => name(r.id)+' I'+r.vertex).join(', ') || 'No vulnerable city')
    : (last.leaders.length === 1 ? 'Defender +1 VP · ' : 'Progress card choice · ') + (last.leaders.map(name).join(', ') || 'None'));
  return `<section class="card ck-summary">
    <strong>Cities &amp; Knights · 13 VP</strong>
    <span>Barbarians <progress max="7" value="${ck.ships}"></progress> ${ck.ships}/7</span>
    <b style="color:var(--${strength < attackers ? 'warn':'ok'})">Defence ${strength} vs ${attackers} cities</b>
    <span>Robber ${ck.attacks ? 'active':'inactive'}</span>
    ${last ? `<div>Attack ${ck.attacks} · ${last.strength} vs ${last.attackers} · ${result}</div>` : ''}
    ${event?.draw ? `<div><b>${event.discipline} draw</b> · ${event.draw.map(name).join(', ') || 'Nobody eligible'}</div>` : ''}
  </section>`;
}

export function cityCard(state,p,edit = false) {
  if (!state.ck) return '';
  const t = state.ck.tracks.get(p.id);
  const metros = [...state.ck.metros].filter(([,m]) => m.player === p.id);
  const fields = Object.entries(labels).map(([field,label]) => {
    const button = delta => `<button class="btn tiny" data-action="improve" data-id="${esc(p.id)}" data-field="${field}" data-delta="${delta}"
      aria-label="${delta > 0 ? 'Increase':'Decrease'} ${label} for ${esc(p.name)}"
      ${t[field]+delta < 0 || t[field]+delta > limits[field] ? 'disabled':''}>${delta > 0 ? '+':'−'}</button>`;
    return `<div><span>${label}</span><div>${edit && !disciplines[field] ? button(-1):''} <b>${t[field]}</b> ${edit ? button(1):''}</div></div>`;
  }).join('');
  const choices = cities(state,p.id).filter(v => !metros.some(([,m]) => m.vertex === v));
  const pick = choices.includes(t.priority) ? t.priority : choices[0];
  const buttons = (title,choice,sites,on) => sites.length ? `<div class="chips">${title} ${sites.map(v =>
    `<button class="chip ${on(v) ? 'on':''}" aria-pressed="${on(v)}" data-action="city-choice" data-choice="${choice}" data-id="${esc(p.id)}" data-site="${v}">I${v}</button>`).join('')}</div>` : '';
  return `<div class="ck-fields">${fields}</div>
    <small>Defender VP ${t.defenders} · Walls ${t.walls.size} · Hand limit ${7+2*t.walls.size}
    ${metros.map(([k,m]) => ' · '+disciplines[k]+' metropolis I'+m.vertex).join('')}</small>
    ${edit ? buttons('Walls','wall',cities(state,p.id),v => t.walls.has(v))
      + buttons('Pillage first','priority',choices,v => pick === v)
      + buttons('Next metropolis','capital',choices,v => (choices.includes(t.capital) ? t.capital : choices[0]) === v) : ''}`;
}
