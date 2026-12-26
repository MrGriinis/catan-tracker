import { buildError, changesBetween, suggestBuilds, locationKey as key } from '../game/builds.js';
import { detectBuilds, refine } from '../vision/builds.js';
import { esc } from './charts.js';

const palette = {
  blue: '#185bbb',
  red: '#c52233',
  white: '#faf7e9',
  green: '#218658',
  orange: '#f99500',
  brown: '#67391f',
};
export function buildReview(
  root,
  source,
  frame,
  shape,
  points,
  players,
  knights,
  existing,
  finish,
  back,
  current = null,
) {
  const project = refine(frame, shape, points);
  const detected = detectBuilds(frame, shape, project, players, knights);
  const pieces = new Map();
  const suggestions = current ? suggestBuilds(current, detected) : detected;
  const vertices = shape.vertices.map((v) => project(v.x, v.y));
  const edges = shape.edges.map((e) => project(e.x, e.y));
  let road = false,
    selected = null;
  root.innerHTML = `
    <p class="small">Check suggested pieces. S = settlement · C = city${knights ? ' · K = knight. Set strength and helmet manually. New knights start inactive at strength 1.' : ''}</p>
    <div class="row"><button id="sites">Intersections</button><button id="links">Roads</button>
    <label><input id="marks" type="checkbox" checked> Overlay</label></div>
    <canvas id="build-map" aria-label="Tap a site or road midpoint to edit"></canvas>
    <div id="build-edit">
      <canvas width="128" height="128"></canvas>
      <div><b id="site-label"></b><div class="row">
      <select aria-label="Piece owner" id="build-owner">${players.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.color)})</option>`).join('')}</select>
      <select aria-label="Piece type" id="build-kind"></select></div>
      <div id="unit-fields"><select id="unit-level" aria-label="Strength"><option value="1">Strength 1</option><option value="2">Strength 2</option><option value="3">Strength 3</option></select>
      <label><input type="checkbox" id="helmet"> Active</label></div></div>
    </div>
    <div class="row"><button class="btn" id="prev-site">Previous</button><span id="site-help" class="small">Tap a piece or empty dot</span><button class="btn" id="next-site">Next</button></div>
    <div id="build-changes"></div>
    <div id="build-counts" class="small"></div>
    <p class="small">Only selected player colours are matched. ${existing ? 'Applying pieces replaces current builds and active strength when you save the layout. Use tiles only to preserve them.' : ''}</p>
    <div class="row"><button class="btn" id="restore-pieces">Reset guesses</button><button class="btn" id="clear-pieces">Clear all</button><button class="btn" id="back-tiles">Edit tiles</button></div>
    <p id="build-error" role="alert"></p>
    <div class="scan-actions row"><button class="btn" id="skip-pieces">Tiles only</button><button class="btn primary" id="use-pieces">${existing ? 'Replace builds' : 'Use board & pieces'}</button></div>`;
  const el = (s) => root.querySelector(s);
  const map = el('#build-map'),
    ctx = map.getContext('2d');
  const pad = source.width * 0.04;
  const left = Math.min(...vertices.map((p) => p.x)) - pad,
    top = Math.min(...vertices.map((p) => p.y)) - pad;
  map.width = Math.max(...vertices.map((p) => p.x)) - left + pad;
  map.height = Math.max(...vertices.map((p) => p.y)) - top + pad;
  const sites = () => (road ? edges : vertices);
  const siteKey = (i) => (road ? 'E' : 'I') + i;
  const owner = el('#build-owner'),
    kind = el('#build-kind'),
    level = el('#unit-level'),
    helmet = el('#helmet');
  const rad = map.width / (shape.hexes.length === 30 ? 43 : 36);
  function paint() {
    ctx.setTransform(1, 0, 0, 1, -left, -top);
    ctx.fillStyle = '#24272a';
    ctx.fillRect(left, top, map.width, map.height);
    ctx.drawImage(source, 0, 0);
    function dot(p, r, fill, stroke) {
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = rad * 0.12;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    const all = [...pieces.values()];
    if (el('#marks').checked) {
      sites().forEach((p, i) => dot(p, rad * 0.34, '#ffffffaa', '#333a'));
      for (const piece of all) {
        const { id, player, kind } = piece;
        const colour = players.find((p) => p.id === player).color;
        const fill = palette[colour] ?? '#777';
        if (kind === 'road') {
          const { a, b } = shape.edges[id],
            u = vertices[a],
            v = vertices[b];
          for (const [stroke, width] of [
            ['#141414', 0.68],
            [fill, 0.46],
          ]) {
            ctx.beginPath();
            ctx.moveTo(u.x * 0.77 + v.x * 0.23, u.y * 0.77 + v.y * 0.23);
            ctx.lineTo(u.x * 0.23 + v.x * 0.77, u.y * 0.23 + v.y * 0.77);
            ctx.lineWidth = rad * width;
            ctx.strokeStyle = stroke;
            ctx.stroke();
          }
        } else {
          const p = vertices[id];
          dot(p, rad, fill, piece.active ? '#ffde20' : '#191919');
          ctx.font = 'bold ' + rad * 1.22 + 'px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = ['white', 'orange'].includes(colour) ? '#151515' : 'white';
          ctx.fillText(
            kind === 'knight' ? 'K' + piece.strength : kind[0].toUpperCase(),
            p.x,
            p.y + rad * 0.42,
          );
        }
      }
      if (selected !== null) dot(sites()[selected], rad * 1.22, 'transparent', '#00ffff');
    }
    el('#build-counts').textContent = players
      .map((p) => {
        const owned = all.filter((b) => b.player === p.id);
        return (
          p.name +
          ' (' +
          p.color +
          ')' +
          ' · ' +
          ['road', 'settlement', 'city', ...(knights ? ['knight'] : [])]
            .map((k) => k[0].toUpperCase() + owned.filter((b) => b.kind === k).length)
            .join(' ')
        );
      })
      .join('   /   ');
    const error = buildError(all, players, knights);
    el('#build-error').textContent = error ?? '';
    const changes = current ? changesBetween(current, all) : [];
    el('#use-pieces').disabled = Boolean(error) || (current && !changes.length);
    if (current) renderChanges(changes);
  }
  function renderChanges(changes) {
    const list = el('#build-changes');
    list.textContent = changes.length
      ? 'Proposed changes · ' + changes.length
      : 'No changes. Tap the map to edit.';
    el('#use-pieces').textContent = 'Apply changes (' + changes.length + ')';
    function describe(p) {
      if (!p) return 'Empty';
      const name = players.find((player) => player.id === p.player)?.name;
      const status = p.kind === 'knight' ? ' ' + p.strength + (p.active ? ' active' : ' inactive') : '';
      return name + ' ' + p.kind + status;
    }
    for (const { before, after } of changes) {
      const site = before ?? after;
      const row = document.createElement('div');
      row.className = 'row';
      const edit = document.createElement('button');
      edit.className = 'btn';
      edit.textContent = key(site) + ' · ' + describe(before) + ' → ' + describe(after);
      edit.onclick = () => {
        mode(site.kind === 'road');
        select(site.id);
        el('#build-edit').scrollIntoView({ block: 'center' });
      };
      const revert = document.createElement('button');
      revert.className = 'btn';
      revert.textContent = 'Revert';
      revert.onclick = () => {
        if (before) pieces.set(key(site), before);
        else pieces.delete(key(site));
        select(selected);
      };
      row.append(edit, revert);
      list.append(row);
    }
  }
  function select(index) {
    selected = index;
    el('#build-edit').hidden = index === null;
    if (index !== null) {
      const current = pieces.get(siteKey(index));
      el('#site-label').textContent = siteKey(index);
      kind.innerHTML = (
        road ? ['empty', 'road'] : ['empty', 'settlement', 'city', ...(knights ? ['knight'] : [])]
      )
        .map((k) => `<option>${k}</option>`)
        .join('');
      kind.value = current?.kind ?? 'empty';
      if (current) owner.value = current.player;
      level.value = String(current?.strength ?? 1);
      helmet.checked = Boolean(current?.active);
      el('#unit-fields').hidden = kind.value !== 'knight';
      const p = sites()[index],
        size = rad * 4.4;
      const crop = el('#build-edit canvas').getContext('2d');
      crop.clearRect(0, 0, 128, 128);
      crop.drawImage(source, p.x - size / 2, p.y - size / 2, size, size, 0, 0, 128, 128);
    }
    paint();
  }
  function update() {
    if (selected === null) return;
    const k = siteKey(selected);
    if (kind.value === 'empty') pieces.delete(k);
    else
      pieces.set(k, {
        id: selected,
        kind: kind.value,
        player: owner.value,
        ...(kind.value === 'knight' && { strength: Number(level.value), active: helmet.checked }),
      });
    el('#unit-fields').hidden = kind.value !== 'knight';
    paint();
  }
  for (const field of [owner, kind, level, helmet]) field.onchange = update;
  map.onclick = (e) => {
    const rect = map.getBoundingClientRect();
    const x = left + ((e.clientX - rect.left) * map.width) / rect.width,
      y = top + ((e.clientY - rect.top) * map.height) / rect.height;
    const distances = sites().map((p) => Math.hypot(p.x - x, p.y - y));
    select(distances.indexOf(Math.min(...distances)));
  };
  function mode(value) {
    road = value;
    el('#sites').className = road ? 'btn' : 'btn primary';
    el('#links').className = road ? 'btn primary' : 'btn';
    select(null);
  }
  el('#sites').onclick = () => mode(false);
  el('#links').onclick = () => mode(true);
  el('#marks').onchange = paint;
  for (const [id, d] of [
    ['#prev-site', -1],
    ['#next-site', 1],
  ])
    el(id).onclick = () => select(((selected ?? (d === 1 ? -1 : 0)) + d + sites().length) % sites().length);
  el('#clear-pieces').onclick = () => {
    pieces.clear();
    select(null);
  };
  el('#restore-pieces').onclick = () => {
    pieces.clear();
    for (const piece of suggestions) pieces.set(key(piece), piece);
    select(null);
  };
  el('#back-tiles').onclick = back;
  el('#skip-pieces').onclick = () => finish();
  if (current) {
    el('#skip-pieces').hidden = true;
    el('#back-tiles').textContent = 'Realign';
    el('#clear-pieces').textContent = 'Discard all changes';
    el('#clear-pieces').onclick = () => {
      pieces.clear();
      for (const piece of current) pieces.set(key(piece), piece);
      select(null);
    };
    el('#sites').parentElement.insertAdjacentHTML(
      'beforebegin',
      '<p class="small">Saved builds stay in place. Check additions and city upgrades below. Tap the map to correct other changes, including knight moves and removals. Realigning resets edits.</p>',
    );
  }
  el('#use-pieces').onclick = () => {
    const all = [...pieces.values()];
    finish(current ? changesBetween(current, all) : all);
  };
  mode(false);
  el('#restore-pieces').click();
}
