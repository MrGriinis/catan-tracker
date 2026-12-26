// Classical dice reader with no dependencies. It assumes light dice with dark pips on a
// darker matte surface, seen from roughly overhead. It works on plain RGBA buffers, so the
// same code runs in the browser and under `node --test`. It fails closed: anything it
// cannot read confidently is reported as a status, and a value is never guessed.

export const DEFAULT_DICE_OPTIONS = {
  minSideFraction: 0.025, // die side, as a fraction of the shorter frame dimension
  maxSideFraction: 0.45,
  minContrast: 45, // dice must be this much brighter than the surface, in grey levels
  maxAspect: 1.45, // above 1 because a tilted view also shows one side of the die
  minFill: 0.5,
  minConfidence: 0.45,
};

const PATCH = 48;
const PIP_MARGIN = 0.11; // ignore rounded die edges, which shade dark
const MAX_PATTERN_OFFSET = 0.22; // how far the pip pattern may sit from the outline's centre
const MAX_PATTERN_STRETCH = 1.45; // a tilted view foreshortens one axis
const PATTERN_ANGLES = [-0.42, -0.28, -0.14, 0, 0.14, 0.28, 0.42]; // radians, up to about 24 degrees
const MIN_PIP_SIZE_RATIO = 0.3; // specks smaller than this share of the typical pip are noise
const TOP_FACE_BRIGHTNESS = 0.88; // share of the face's white that still counts as top face
const TOP_FACE_MIN_LIT = 0.35; // a row through three pips is still about half lit
const MAX_SIDE_TRIM = 0.4; // never discard more than this much of the outline from one side

export function toGray({ data, width, height }) {
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
  }
  return gray;
}

function histogram(values) {
  const h = new Uint32Array(256);
  for (let i = 0; i < values.length; i++) h[values[i]]++;
  return h;
}

function percentile(hist, total, fraction) {
  const target = total * fraction;
  let seen = 0;
  for (let v = 0; v < 256; v++) {
    seen += hist[v];
    if (seen >= target) return v;
  }
  return 255;
}

function otsu(hist, total) {
  let sum = 0;
  for (let v = 0; v < 256; v++) sum += v * hist[v];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 127;
  for (let v = 0; v < 256; v++) {
    wB += hist[v];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += v * hist[v];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) {
      best = between;
      threshold = v;
    }
  }
  return threshold;
}

function erode(mask, width, height) {
  const out = new Uint8Array(mask.length);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (mask[i] && mask[i - 1] && mask[i + 1] && mask[i - width] && mask[i + width]) out[i] = 1;
    }
  }
  return out;
}

/** Connected foreground regions, with the row extents needed for the convex hull. */
function labelComponents(mask, width, height, minArea) {
  const seen = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  const regions = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    let area = 0;
    const rows = new Map();
    while (top) {
      const i = stack[--top];
      area++;
      const x = i % width;
      const y = (i - x) / width;
      const row = rows.get(y);
      if (!row) rows.set(y, [x, x]);
      else {
        if (x < row[0]) row[0] = x;
        if (x > row[1]) row[1] = x;
      }
      if (x > 0 && mask[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack[top++] = i - 1; }
      if (x < width - 1 && mask[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack[top++] = i + 1; }
      if (y > 0 && mask[i - width] && !seen[i - width]) { seen[i - width] = 1; stack[top++] = i - width; }
      if (y < height - 1 && mask[i + width] && !seen[i + width]) { seen[i + width] = 1; stack[top++] = i + width; }
    }
    if (area < minArea) continue;
    const points = [];
    for (const [y, [a, b]] of rows) {
      points.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]);
    }
    regions.push({ area, points });
  }
  return regions;
}

function convexHull(points) {
  const pts = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const hull = [];
    for (const p of list) {
      while (hull.length >= 2 && cross(hull[hull.length - 2], hull[hull.length - 1], p) <= 0) hull.pop();
      hull.push(p);
    }
    hull.pop();
    return hull;
  };
  return [...half(pts), ...half(pts.reverse())];
}

/** The minimum-area rectangle always has one side along a hull edge. */
function minAreaRect(points) {
  const hull = convexHull(points);
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const [ax, ay] = hull[i];
    const [bx, by] = hull[(i + 1) % hull.length];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const ux = (bx - ax) / len;
    const uy = (by - ay) / len;
    let minU = Infinity; let maxU = -Infinity; let minV = Infinity; let maxV = -Infinity;
    for (const [x, y] of hull) {
      const u = x * ux + y * uy;
      const v = -x * uy + y * ux;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const w = maxU - minU;
    const h = maxV - minV;
    if (!best || w * h < best.w * best.h) {
      const cu = (minU + maxU) / 2;
      const cv = (minV + maxV) / 2;
      best = { cx: cu * ux - cv * uy, cy: cu * uy + cv * ux, w, h, ux, uy };
    }
  }
  return best;
}

function sampleBilinear(gray, width, height, x, y) {
  const x0 = Math.max(0, Math.min(width - 2, Math.floor(x)));
  const y0 = Math.max(0, Math.min(height - 2, Math.floor(y)));
  const fx = Math.max(0, Math.min(1, x - x0));
  const fy = Math.max(0, Math.min(1, y - y0));
  const i = y0 * width + x0;
  return (
    gray[i] * (1 - fx) * (1 - fy)
    + gray[i + 1] * fx * (1 - fy)
    + gray[i + width] * (1 - fx) * fy
    + gray[i + width + 1] * fx * fy
  );
}

const PIP_TEMPLATES = (() => {
  const c = [0, 0];
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  const anti = [[1, -1], [-1, 1]];
  const main = [[-1, -1], [1, 1]];
  const side1 = [[-1, 0], [1, 0]];
  const side2 = [[0, -1], [0, 1]];
  return {
    1: [[c]],
    2: [main, anti],
    3: [[...main, c], [...anti, c]],
    4: [corners],
    5: [[...corners, c]],
    6: [[...corners, ...side1], [...corners, ...side2]],
  };
})();

/**
 * Mean distance from pips to the canonical layout, in die-side units. Lower is better.
 * The layout is centred on the pips themselves and may stretch a little on each axis. On a
 * tilted view the visible side of a die makes the outline larger than its top face, which
 * moves and squashes the pattern relative to the outline but keeps its shape.
 */
function templateError(pips) {
  const templates = PIP_TEMPLATES[pips.length];
  if (!templates) return Infinity;
  const centerU = pips.reduce((sum, p) => sum + p.u, 0) / pips.length;
  const centerV = pips.reduce((sum, p) => sum + p.v, 0) / pips.length;
  // The pattern must still sit on the die, not in a corner of it.
  if (Math.hypot(centerU, centerV) > MAX_PATTERN_OFFSET) return Infinity;
  if (pips.length === 1) return 0;
  let best = Infinity;
  for (const template of templates) {
    for (let scaleU = 0.14; scaleU <= 0.34; scaleU += 0.02) {
      for (let scaleV = 0.14; scaleV <= 0.34; scaleV += 0.02) {
        if (Math.max(scaleU, scaleV) / Math.min(scaleU, scaleV) > MAX_PATTERN_STRETCH) continue;
        // The outline includes the visible side, so it can sit at a slight angle to the face.
        for (const angle of PATTERN_ANGLES) {
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          const free = template.map(([x, y]) => {
            const u = x * scaleU;
            const v = y * scaleV;
            return [u * cos - v * sin, u * sin + v * cos];
          });
          let total = 0;
          for (const pip of pips) {
            let nearest = Infinity;
            let index = -1;
            free.forEach((t, i) => {
              if (!t) return;
              const d = Math.hypot(t[0] - (pip.u - centerU), t[1] - (pip.v - centerV));
              if (d < nearest) { nearest = d; index = i; }
            });
            total += nearest;
            free[index] = null;
          }
          best = Math.min(best, total / pips.length);
        }
      }
    }
  }
  return best;
}

/**
 * Narrows the search to the die's top face. On a tilted view, a side face shows along one
 * edge. It's usually darker than the top, and any dots on it must not be counted.
 */
function topFaceBounds(patch, white, lo, hi) {
  const bright = white * TOP_FACE_BRIGHTNESS;
  const litShare = (count, at) => {
    let lit = 0;
    for (let i = lo; i < hi; i++) if (at(i, count) >= bright) lit++;
    return lit / (hi - lo);
  };
  const atRow = (x, y) => patch[y * PATCH + x];
  const atColumn = (y, x) => patch[y * PATCH + x];
  const limit = Math.floor(PATCH * MAX_SIDE_TRIM);
  const scan = (start, step, at) => {
    let line = start;
    while (Math.abs(line - start) < limit && litShare(line, at) < TOP_FACE_MIN_LIT) line += step;
    return line;
  };
  return {
    top: scan(lo, 1, atRow),
    bottom: scan(hi - 1, -1, atRow) + 1,
    left: scan(lo, 1, atColumn),
    right: scan(hi - 1, -1, atColumn) + 1,
  };
}

function readPips(gray, width, height, rect, invert = false) {
  const side = (rect.w + rect.h) / 2;
  const patch = new Uint8Array(PATCH * PATCH);
  const lo = Math.floor(PATCH * PIP_MARGIN);
  const hi = PATCH - lo;
  const inner = [];
  for (let py = 0; py < PATCH; py++) {
    const v = ((py + 0.5) / PATCH - 0.5) * rect.h;
    for (let px = 0; px < PATCH; px++) {
      const u = ((px + 0.5) / PATCH - 0.5) * rect.w;
      const sample = Math.round(sampleBilinear(
        gray, width, height,
        rect.cx + u * rect.ux - v * rect.uy,
        rect.cy + u * rect.uy + v * rect.ux,
      ));
      const value = invert ? 255 - sample : sample;
      patch[py * PATCH + px] = value;
      if (px >= lo && px < hi && py >= lo && py < hi) inner.push(value);
    }
  }
  const hist = histogram(inner);
  const white = percentile(hist, inner.length, 0.8);
  const dark = percentile(hist, inner.length, 0.01);
  const contrast = white - dark;
  const threshold = (white + dark) / 2;
  const view = { patch, threshold, margin: lo };
  if (contrast < 40) return { value: null, confidence: 0, pips: [], reason: 'no dark dots found', ...view };

  const face = topFaceBounds(patch, white, lo, hi);
  const mask = new Uint8Array(PATCH * PATCH);
  for (let y = face.top; y < face.bottom; y++) {
    for (let x = face.left; x < face.right; x++) {
      if (patch[y * PATCH + x] < threshold) mask[y * PATCH + x] = 1;
    }
  }

  const minPip = PATCH * PATCH * 0.0035;
  const maxPip = PATCH * PATCH * 0.2;
  const pips = [];
  for (const region of labelComponents(mask, PATCH, PATCH, minPip)) {
    if (region.area > maxPip) continue;
    const xs = region.points.map((p) => p[0]);
    const ys = region.points.map((p) => p[1]);
    const bw = Math.max(...xs) - Math.min(...xs);
    const bh = Math.max(...ys) - Math.min(...ys);
    if (Math.max(bw, bh) / Math.max(1, Math.min(bw, bh)) > 2) continue;
    if (region.area / (bw * bh) < 0.45) continue;
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
    const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    pips.push({ u: cx / PATCH - 0.5, v: cy / PATCH - 0.5, area: region.area });
  }

  // Dust and sensor speckle make tiny dark marks. Real pips on a die are all similar in size.
  const sizes = pips.map((p) => p.area).sort((a, b) => a - b);
  const typical = sizes[Math.floor(sizes.length / 2)];
  const kept = pips.filter((p) => p.area >= typical * MIN_PIP_SIZE_RATIO);

  const positions = kept.map((p) => ({
    x: rect.cx + p.u * rect.w * rect.ux - p.v * rect.h * rect.uy,
    y: rect.cy + p.u * rect.w * rect.uy + p.v * rect.h * rect.ux,
  }));
  if (kept.length < 1 || kept.length > 6) {
    const reason = kept.length ? `counted ${kept.length} dots` : 'no dark dots found';
    return { value: null, confidence: 0, pips: positions, reason, ...view };
  }
  const error = templateError(kept);
  const areas = kept.map((p) => p.area);
  const uniformity = Math.min(...areas) / Math.max(...areas);
  const geometryScore = error === Infinity ? 0 : Math.max(0, 1 - error / 0.1);
  const uniformityScore = Math.min(1, uniformity / 0.4);
  const contrastScore = Math.min(1, contrast / 90);
  const confidence = geometryScore * uniformityScore * contrastScore;
  let reason = null;
  if (geometryScore < 0.5) reason = `counted ${kept.length}, but not in a die pattern`;
  else if (uniformityScore < 0.5) reason = `counted ${kept.length}, but dot sizes differ too much`;
  else if (contrastScore < 0.5) reason = `counted ${kept.length}, but dots are too faint`;
  return { value: kept.length, confidence, pips: positions, reason, side, ...view };
}

function candidateFromRegion(region, grow, opts, limits) {
  const rect = minAreaRect(region.points);
  rect.w += grow * 2;
  rect.h += grow * 2;
  const side = Math.sqrt(rect.w * rect.h);
  if (side < limits.minSide || side > limits.maxSide) return null;
  const aspect = Math.max(rect.w, rect.h) / Math.min(rect.w, rect.h);
  if (aspect > opts.maxAspect) return null;
  // Erosion shrinks the area, so judge fill on the rectangle as it was eroded.
  const fill = region.area / ((rect.w - grow * 2) * (rect.h - grow * 2));
  if (fill < opts.minFill) return null;
  return { rect, side };
}

function splitIfPair(region, opts, limits) {
  const rect = minAreaRect(region.points);
  const long = Math.max(rect.w, rect.h);
  const short = Math.min(rect.w, rect.h);
  const aspect = long / short;
  if (aspect < 1.7 || aspect > 2.35) return [];
  if (short < limits.minSide || short > limits.maxSide) return [];
  if (region.area / (rect.w * rect.h) < opts.minFill) return [];
  // Two dice pressed flat together: cut the rectangle across its long axis.
  const alongU = rect.w >= rect.h;
  const dirX = alongU ? rect.ux : -rect.uy;
  const dirY = alongU ? rect.uy : rect.ux;
  const half = long / 4;
  return [-1, 1].map((sign) => ({
    side: short,
    rect: {
      ...rect,
      cx: rect.cx + sign * half * dirX,
      cy: rect.cy + sign * half * dirY,
      w: alongU ? long / 2 : short,
      h: alongU ? short : long / 2,
    },
  }));
}

function findCandidates(mask, width, height, opts, limits) {
  const minArea = limits.minSide ** 2 * opts.minFill;
  const candidates = [];
  for (const region of labelComponents(mask, width, height, minArea)) {
    const single = candidateFromRegion(region, 0, opts, limits);
    if (single) candidates.push(single);
    else candidates.push(...splitIfPair(region, opts, limits));
  }
  return candidates;
}

function evaluate(mask, gray, width, height, opts, limits) {
  let candidates = findCandidates(mask, width, height, opts, limits);
  // Dice touching at an angle merge into one blob. Erode to pull them apart, then grow back.
  if (candidates.length < 2) {
    let eroded = mask;
    for (let grow = 1; grow <= 4 && candidates.length < 2; grow++) {
      eroded = erode(eroded, width, height);
      const minArea = limits.minSide ** 2 * opts.minFill * 0.4;
      const found = labelComponents(eroded, width, height, minArea)
        .map((r) => candidateFromRegion(r, grow, opts, limits))
        .filter(Boolean);
      if (found.length >= 2) candidates = found;
    }
  }
  if (candidates.length === 0) return { status: 'no-dice', dice: [], confidence: 0, candidates: 0 };
  if (candidates.length > 2) return { status: 'too-many', dice: [], confidence: 0, candidates: candidates.length };

  const dice = candidates.map(({ rect, side }) => {
    const read = readPips(gray, width, height, rect);
    return {
      cx: rect.cx,
      cy: rect.cy,
      side,
      rect,
      value: read.confidence >= opts.minConfidence ? read.value : null,
      rawCount: read.value,
      confidence: read.confidence,
      pips: read.pips,
      reason: read.reason,
      view: { patch: read.patch, threshold: read.threshold, margin: read.margin, size: PATCH },
    };
  }).sort((a, b) => a.cx - b.cx);

  if (dice.length === 1) return { status: 'one-die', dice, confidence: 0, candidates: 1 };
  const ratio = Math.max(dice[0].side, dice[1].side) / Math.min(dice[0].side, dice[1].side);
  if (ratio > 1.4) return { status: 'size-mismatch', dice, confidence: 0, candidates: 2 };
  if (dice.some((d) => d.value == null)) return { status: 'unreadable', dice, confidence: 0, candidates: 2 };
  return { status: 'ok', dice, confidence: Math.min(dice[0].confidence, dice[1].confidence), candidates: 2 };
}

/**
 * Returns { status, dice, confidence, values?, threshold }.
 * status: ok | no-dice | low-contrast | one-die | too-many | size-mismatch | unreadable
 */
export function detectDice(frame, options = {}) {
  const opts = { ...DEFAULT_DICE_OPTIONS, ...options };
  if (opts.mode === "colour" || opts.mode === "knights") return readColourSet(frame, opts);
  const { width, height } = frame;
  const gray = toGray(frame);
  const hist = histogram(gray);
  const total = gray.length;
  const background = percentile(hist, total, 0.5);
  const peak = percentile(hist, total, 0.998);
  if (peak - background < opts.minContrast) {
    return { status: 'low-contrast', dice: [], confidence: 0, candidates: 0 };
  }
  const shorter = Math.min(width, height);
  const limits = {
    minSide: Math.max(10, shorter * opts.minSideFraction),
    maxSide: shorter * opts.maxSideFraction,
  };
  // No single threshold survives every lighting setup, so try several and keep the best.
  const span = peak - background;
  const thresholds = [
    background + span * 0.5,
    background + span * 0.35,
    background + span * 0.65,
    otsu(hist, total),
  ];
  let best = null;
  for (const threshold of thresholds) {
    const mask = new Uint8Array(total);
    for (let i = 0; i < total; i++) if (gray[i] > threshold) mask[i] = 1;
    const result = evaluate(mask, gray, width, height, opts, limits);
    result.threshold = threshold;
    if (result.status === 'ok' && result.confidence >= 0.7) {
      best = result;
      break;
    }
    if (!best || rank(result) > rank(best)) best = result;
  }
  if (best.status === 'ok') best.values = [best.dice[0].value, best.dice[1].value];
  return best;
}

const STATUS_RANK = { ok: 5, unreadable: 4, 'size-mismatch': 3, 'one-die': 2, 'too-many': 1, 'no-dice': 0 };
function rank(result) {
  return STATUS_RANK[result.status] + result.confidence;
}

// Separate body masks keep adjacent colours apart. In each mask the pips
// become dark holes, independent of whether the ink is lighter or darker.
function pigment(r, g, b) {
  if (r > 85 && r > g * 2.1 && r > b * 1.45) return 'red';
  if (b > 70 && b > r * 1.4 && b > g * 1.18) return 'blue';
  if (g > 65 && g > r * 1.22 && g > b * 1.12) return 'green';
  if (r > 110 && g > r * 0.69 && g < r * 1.18 && b < g * 0.52) return 'yellow';
  if (Math.min(r,g,b) > 135 && Math.max(r,g,b) - Math.min(r,g,b) < 55) return 'white';
  return null;
}

function readSymbol({data, width, height}, rect, rgba) {
  // Ignore the outer rim where another face may be visible.
  const counts = { blue: 0, green: 0, yellow: 0, ship: 0 };
  const extent = { left: 32, right: 0, top: 32, bottom: 0 };
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const u = (x - 15.5) * rect.w / 44;
      const v = (y - 15.5) * rect.h / 44;
      const px = Math.floor(rect.cx + u * rect.ux - v * rect.uy);
      const py = Math.floor(rect.cy + u * rect.uy + v * rect.ux);
      if (px < 0 || py < 0 || px >= width || py >= height) return null;
      const i = 4 * (px + py * width);
      const r = data[i], g = data[i+1], b = data[i+2];
      const offset = (y * 32 + x) * 4;
      rgba[offset] = r;
      rgba[offset + 1] = g;
      rgba[offset + 2] = b;
      rgba[offset + 3] = 255;
      const colour = pigment(r,g,b);
      if (colour in counts) counts[colour]++;
      else if (Math.max(r,g,b) < 115) {
        counts.ship++;
        extent.left = Math.min(extent.left,x);
        extent.right = Math.max(extent.right,x);
        extent.top = Math.min(extent.top,y);
        extent.bottom = Math.max(extent.bottom,y);
      }
    }
  }
  const [first, second] = ['blue','green','yellow'].sort((a,b) => counts[b]-counts[a]);
  if (counts[first] >= 55 && counts[first] > counts[second]*2) return first;
  if (counts[first] < 30 && counts.ship > 100 && counts.ship < 550
      && extent.right-extent.left > 12 && extent.bottom-extent.top > 12) return 'ship';
  return null;
}

// Colour masks erase the shading between faces. Recover the lit face locally,
// then let readPips resample its rotated, foreshortened rectangle to a square.
function readLitFace({ data, width, height }, mask, { rect, colour, side }) {
  const size = Math.ceil(side * 1.6);
  const left = Math.round(rect.cx - size / 2);
  const top = Math.round(rect.cy - size / 2);
  const channel = colour === 'blue' ? 2 : colour === 'yellow' ? 1 : 0;
  const light = new Uint8Array(size * size);
  const levels = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = left + x, py = top + y;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const i = py * width + px;
      if (!mask[i]) continue;
      const value = data[4 * i + channel];
      light[y * size + x] = value;
      levels.push(value);
    }
  }
  if (!levels.length) return null;
  const hist = histogram(levels);
  const bright = percentile(hist, levels.length, 0.75);
  if (bright - percentile(hist, levels.length, 0.25) < 14) return null;
  const lit = light.map(v => Number(v >= bright * 0.94));
  const faces = labelComponents(lit, size, size, side * side * 0.18);
  if (faces.length !== 1) return null;
  const face = minAreaRect(faces[0].points);
  face.cx += left;
  face.cy += top;
  const ratio = face.w * face.h / (side * side);
  const shift = (rect.cy - face.cy) / side;
  if (ratio < 0.3 || ratio > 0.85 || shift < 0.06 || shift > 0.32 ||
      Math.abs(face.cx - rect.cx) > side * 0.24 ||
      Math.max(face.w, face.h) > 2 * Math.min(face.w, face.h)) return null;
  const read = readPips(mask, width, height, face);
  return read.confidence >= 0.65 ? read : null;
}

function readColourSet(frame, opts) {
  const {width, height, data} = frame;
  const shorter = Math.min(width,height);
  const limits = { minSide: Math.max(10,shorter*opts.minSideFraction), maxSide: shorter*opts.maxSideFraction };
  const masks = {};
  for (const colour of ['red','blue','yellow','white']) masks[colour] = new Uint8Array(width*height);
  for (let i=0, p=0; i<width*height; i++, p+=4) {
    const mask = masks[pigment(data[p],data[p+1],data[p+2])];
    if (mask) mask[i] = 255;
  }
  const bodies = Object.entries(masks).flatMap(([colour,mask]) =>
    findCandidates(mask,width,height,opts,limits).map(c => ({...c,colour})));
  // White cards can dwarf the dice. Use coloured bodies as the size reference.
  const largest = bodies.filter(c => c.colour !== "white").reduce((n,c) => Math.max(n,c.side),0);
  const candidates = bodies.filter(c => c.side >= largest / 1.45 && c.side <= largest * 1.45);
  const dice = [];
  const fail = status => ({status,dice,confidence:0,candidates:candidates.length});
  if (!candidates.length) return fail('no-dice');
  const required = opts.mode === 'knights' ? 3 : 2;
  // Test faces before counting extra objects. Board art can pass the body mask.
  if (candidates.length > 12) return fail('too-many');
  const groups = [['red','blue'],['yellow'],['white']].slice(0,required);
  for (const body of candidates) {
    if (!groups.some(group => group.includes(body.colour))) continue;
    const {rect,colour} = body;
    const pos = {...body,cx:rect.cx,cy:rect.cy};
    if (colour === 'white') {
      const rgba = new Uint8ClampedArray(32 * 32 * 4);
      const value = readSymbol(frame, rect, rgba);
      dice.push({...pos, value, pips:[], confidence:value ? 0.8 : 0, view:{rgba, size:32}});
    } else {
      let read = readPips(masks[colour],width,height,rect);
      // If the yellow mask joins adjacent dots, isolate the red ink directly.
      if (colour === "yellow" && !read.confidence) {
        read = readPips(masks.red,width,height,rect,true);
      }
      // A central red pip plus a clipped corner can masquerade as a diagonal two.
      // Only override when the red ink independently confirms the central one.
      if (colour === 'yellow' && read.value === 2) {
        const distance = p => Math.hypot(p.x - rect.cx, p.y - rect.cy) / body.side;
        if (read.pips.some(p => distance(p) < 0.11) && read.pips.some(p => distance(p) > 0.36)) {
          const ink = readPips(masks.red,width,height,rect,true);
          if (ink.value === 1 && ink.confidence >= opts.minConfidence && distance(ink.pips[0]) < 0.11) read = ink;
        }
      }
      if (read.confidence < opts.minConfidence || read.value === 6) {
        const lit = readLitFace(frame, masks[colour], body);
        // Side pips can also form a valid six with four on top.
        if (lit && (read.confidence < opts.minConfidence ||
            (lit.value === 4 && lit.confidence >= 0.8 &&
             read.pips.some(p => p.y > rect.cy + body.side * 0.26)))) read = lit;
      }
      // The red channel keeps white reflections bright while dark pips remain dark.
      if (colour === 'red' && read.confidence < opts.minConfidence) {
        const red = new Uint8Array(width * height);
        for (let i=0; i<red.length; i++) red[i] = data[4*i];
        const ink = readPips(red,width,height,rect);
        if (ink.value === 1 && ink.confidence >= opts.minConfidence &&
            Math.hypot(ink.pips[0].x-rect.cx,ink.pips[0].y-rect.cy) < body.side*0.12) read = ink;
      }
      dice.push({...pos,value:read.confidence >= opts.minConfidence ? read.value : null,
        pips:read.pips,confidence:read.confidence,rawCount:read.value,reason:read.reason,
        view:{patch:read.patch,threshold:read.threshold,margin:read.margin,size:PATCH}});
    }
  }
  const readings = dice.splice(0);
  for (const group of groups) {
    const matches = readings.filter(d => group.includes(d.colour));
    const valid = matches.filter(d => d.value != null);
    if (valid.length > 1 || (matches.length > 1 && !valid.length)) return fail('too-many');
    if (matches.length) dice.push(valid[0] ?? matches[0]);
  }
  if (dice.length !== required) return fail('incomplete');
  if (dice.some(d => d.value == null)) return fail('unreadable');
  return {status:'ok',dice,candidates:required,values:dice.slice(0,2).map(d=>d.value),
    firstColour:dice[0].colour,symbol:dice[2]?.value,confidence:Math.min(...dice.map(d=>d.confidence))};
}
