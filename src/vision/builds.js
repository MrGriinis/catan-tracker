import { projection } from './boardPhoto.js';

function at(frame, x, y) {
  x = Math.round(x);
  y = Math.round(y);
  return x < 0 || y < 0 || x >= frame.width || y >= frame.height ? -1 : (x + y * frame.width) * 4;
}

// Match thin dark seams against both sides of each interior border.
// Refine a coarse four-tap projection without relying on centred tokens.
export function refine(frame, shape, points) {
  const edges = shape.edges.filter((e) => e.hexes.length === 2);
  const light = new Uint8Array(frame.width * frame.height);
  for (let i = 0; i < light.length; i++)
    light[i] = (frame.data[4 * i] + frame.data[4 * i + 1] * 2 + frame.data[4 * i + 2]) / 4;
  function score(anchors, spread) {
    let v;
    try {
      const project = projection(shape, anchors);
      v = shape.vertices.map((p) => project(p.x, p.y));
    } catch {
      return -Infinity;
    }
    let sum = 0;
    for (const edge of edges) {
      const a = v[edge.a],
        b = v[edge.b],
        dx = b.x - a.x,
        dy = b.y - a.y;
      let best = 0;
      for (let j = -2; j <= 2; j++) {
        let total = 0;
        for (let i = 2; i <= 8; i++) {
          const x = a.x + (dx * i) / 10,
            y = a.y + (dy * i) / 10;
          const offset = j * spread;
          const p = at(frame, x + dy * offset, y - dx * offset);
          const l = at(frame, x + dy * (offset + 0.055), y - dx * (offset + 0.055));
          const r = at(frame, x + dy * (offset - 0.055), y - dx * (offset - 0.055));
          if (Math.min(p, l, r) >= 0)
            total += Math.min(90, Math.max(0, Math.min(light[l / 4], light[r / 4]) - light[p / 4]));
        }
        best = Math.max(best, total * (1 - Math.abs(j) * 0.22));
      }
      sum += best;
    }
    return sum;
  }
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const top = mid(points[0], points[1]),
    bottom = mid(points[2], points[3]);
  const ratio = Math.sqrt(3) / -shape.hexes[0].y;
  const straight = [top, top, bottom, bottom].map((p, i) => {
    const sign = i === 0 || i === 3 ? -1 : 1;
    return { x: p.x + sign * (bottom.y - top.y) * ratio, y: p.y - sign * (bottom.x - top.x) * ratio };
  });
  const unit = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) / 3.46;
  function optimize(initial, steps = [0.16, 0.08, 0.04, 0.02, 0.01]) {
    let anchors = initial;
    for (const step of steps) {
      const spread = Math.max(0.012, step * 0.65);
      let best = score(anchors, spread);
      for (let pass = 0; pass < 3; pass++) {
        for (const group of [[0, 1, 2, 3], [0, 1], [2, 3], [0, 3], [1, 2], [0], [1], [2], [3]]) {
          for (const axis of ['x', 'y']) {
            const start = anchors;
            for (const sign of [-1, 1]) {
              const next = start.map((p, i) =>
                group.includes(i) ? { ...p, [axis]: p[axis] + sign * unit * step } : p,
              );
              if (next.some((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y) > unit * 0.85))
                continue;
              const value = score(next, spread);
              if (value > best) {
                best = value;
                anchors = next;
              }
            }
          }
        }
      }
    }
    return anchors;
  }
  const fitted = optimize(points);
  if (straight.some((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y) > unit * 0.7))
    return projection(shape, fitted);
  const flat = optimize(straight, [0.045, 0.025, 0.012, 0.007]);
  return projection(shape, score(flat, 0.012) > score(fitted, 0.012) ? flat : fitted);
}

function colour(r, g, b) {
  if (b > r * 1.35 && b > g * 1.03 && r < 55 && g < 105 && b > 18) return 'blue';
  if (r > 90 && r > g * 1.82 && r > b * 1.35 && b > g * 0.7) return 'red';
  if (r > 125 && g > 59 && b < g * 0.33 && r > g * 1.32 && r < g * 2.55) return 'orange';
  if (r < 79 && g < 46 && b < 47 && r >= g * 1.23 && r > b * 1.12) return 'brown';
  if (g > r * 1.32 && g > b * 1.25 && g > 42) return 'green';
  if (r > 192 && g > 174 && b > 135 && r - g < 28 && g - b < 47) return 'white';
}

export function detectBuilds(frame, shape, project, players, knights) {
  const vertices = shape.vertices.map((v) => project(v.x, v.y));
  const result = [];
  const owners = new Map(players.map((p) => [p.color, p.id]));
  function scan(id, center, dx, dy, road) {
    let shadow = 0,
      grey = 0;
    const bins = new Map();
    const radius = road ? 11 : 21;
    for (let i = -radius; i <= radius; i++)
      for (let j = -radius; j <= radius; j++) {
        if (!road && Math.hypot(i, j) > radius) continue;
        const x = center.x + (dx * i - dy * j) / 50,
          y = center.y + (dy * i + dx * j) / 50;
        const index = at(frame, x, y);
        if (index < 0) continue;
        const [r, g, b] = [frame.data[index], frame.data[index + 1], frame.data[index + 2]];
        if (g < 105) shadow++;
        if (Math.abs(r - g) < 24 && Math.abs(g - b) < 26 && g > 60 && g < 155) grey++;
        const k = colour(r, g, b);
        if (!owners.has(k)) continue;
        if (!bins.has(k)) bins.set(k, { count: 0, sx: 0, sy: 0, core: 0 });
        const bin = bins.get(k);
        if (i * i + j * j < 100) bin.core++;
        bin.count++;
        bin.sx += i;
        bin.sy += j;
      }
    const [key, bin] = [...bins].sort((a, b) => b[1].count - a[1].count)[0] ?? [];
    if (!bin) return;
    const player = owners.get(key);
    if (road) {
      // A building overlapping one end of an edge isn't a road.
      if (bin.count < (key === 'blue' ? 50 : 80) || Math.abs(bin.sx / bin.count) > 6 || bin.count > 420)
        return;
      if (key === 'white' && (bin.count < 86 || ((grey < 14 || bin.count < 110) && shadow < 65))) return;
      result.push({ id, player, kind: 'road' });
      return;
    }
    if (bin.count < 195 || bin.core < 55 || bin.count > 1120) return;
    if (key === 'white' && (shadow < 110 || bin.count < 240)) return;
    // A circular base and a thin projecting flag are clues only. Never
    // assign active strength from a guessed helmet.
    const cx = center.x + (dx * bin.sx) / bin.count / 50;
    const cy = center.y + (dx * bin.sy) / bin.count / 50;
    let rim = 0,
      spoke = 0;
    for (let i = 0; i < 36; i++) {
      const a = (i * Math.PI) / 18;
      let hits = 0;
      for (let j = 8; j <= 29; j++) {
        const idx = at(frame, cx + (Math.cos(a) * dx * j) / 50, cy + (Math.sin(a) * dx * j) / 50);
        if (idx < 0) continue;
        const k = colour(frame.data[idx], frame.data[idx + 1], frame.data[idx + 2]);
        if (k === key) {
          if (j === 9) rim++;
          if (j > 13) hits++;
        }
      }
      spoke = Math.max(hits, spoke);
    }
    const kind =
      bin.count > 520 ||
      (key !== 'white' && bin.count > 425 && bin.core > 175) ||
      (key === 'white' && shadow > 175 && rim < 12)
        ? 'city'
        : knights &&
            (key === 'white'
              ? shadow > 350
              : (rim >= 10 && rim <= 22 && spoke >= 11 && (rim <= 20 || spoke >= 14)) || grey > 185)
          ? 'knight'
          : 'settlement';
    result.push({ id, player, kind, ...(kind === 'knight' && { strength: 1, active: false }) });
  }
  for (const { a, b, id } of shape.edges) {
    const p = vertices[a],
      q = vertices[b];
    scan(id, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, q.x - p.x, q.y - p.y, true);
  }
  for (const v of shape.vertices) {
    const p = vertices[v.id];
    const scale =
      v.neighbors.reduce((sum, n) => sum + Math.hypot(vertices[n].x - p.x, vertices[n].y - p.y), 0) /
      v.neighbors.length;
    scan(v.id, p, scale, 0, false);
  }
  return result;
}
