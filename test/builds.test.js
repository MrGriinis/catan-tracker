import test from 'node:test';
import assert from 'node:assert/strict';
import { TOPOLOGY as shape, emptyBoard } from '../src/game/board.js';
import { makeEvent, replay } from '../src/game/engine.js';
import { validEvents } from '../src/game/validate.js';
import { checkSettlement } from '../src/game/rules.js';
import { detectBuilds } from '../src/vision/builds.js';
const players = ['red', 'blue'].map((id) => ({ id, name: id, color: id }));
const start = makeEvent('GameStarted', { players, name: 'Game', variant: 'knights' });
const board = (pieces) => makeEvent('BoardConfigured', { hexes: emptyBoard(), pieces });
const knight = { id: 3, kind: 'knight', player: 'red', strength: 2, active: true };
const pieces = [
  knight,
  { id: 0, kind: 'road', player: 'blue' },
  { id: 0, kind: 'city', player: 'red' },
  { id: 12, kind: 'settlement', player: 'blue' },
];
test('reviewed builds survive serialization, tile edits, replacement and undo', () => {
  const log = JSON.parse(JSON.stringify([start, board(pieces), board(undefined)]));
  assert.ok(validEvents(log));
  const state = replay(log);
  assert.equal(state.roads.get(0), 'blue');
  assert.equal(state.buildings.get(0).kind, 'city');
  assert.equal(state.buildings.get(12).player, 'blue');
  assert.equal(state.ck.tracks.get('red').active, 2);
  assert.match(checkSettlement(state, 'blue', 3), /knight/);
  const clear = board([]);
  assert.equal(replay([...log, clear]).units.size, 0);
  assert.equal(
    replay([...log, clear, makeEvent('EventVoided', { target: clear.id })]).units.get(3).active,
    true,
  );
  const attack = Array.from({ length: 7 }, () => makeEvent('DiceRolled', { symbol: 'ship', d1: 1, d2: 2 }));
  assert.equal(replay([...log, ...attack]).units.get(3).active, false);
});
test('invalid build imports are rejected atomically', () => {
  for (const patch of [
    { id: 99 },
    { strength: 0 },
    { player: 'missing' },
    { id: 0 },
    { active: 1 },
    { kind: 'other' },
  ]) {
    const log = [start, board([...pieces, { ...knight, ...patch }])];
    assert.ok(!validEvents(log));
    assert.equal(replay(log).roads.size, 0);
  }
  assert.ok(!validEvents([{ ...start, variant: 'base' }, board(pieces)]));
});
test('image samples distinguish roads and different sized pieces and ignore unselected colours', () => {
  const frame = { width: 600, height: 600, data: new Uint8ClampedArray(600 * 600 * 4).fill(140) };
  const project = (x, y) => ({ x: 300 + x * 40, y: 300 + y * 23 });
  const scan = (seats) => detectBuilds(frame, shape, project, seats, false);
  assert.deepEqual(scan(players), []);
  function disk(point, r, rgb) {
    const { x, y } = project(point.x, point.y);
    for (let i = -r; i <= r; i++)
      for (let j = -r; j <= r; j++)
        if (i * i + j * j <= r * r) frame.data.set(rgb, 4 * ((y + j) * 600 + x + i));
  }
  disk(shape.vertices[0], 10, [210, 34, 49]);
  disk(shape.vertices[20], 14, [15, 51, 86]);
  const edge = shape.edges.find((e) => e.a !== 0 && e.b !== 0 && e.x === shape.vertices[e.a].x);
  for (let j = -8; j <= 8; j++) disk({ ...edge, y: edge.y + j / 23 }, 3, [210, 34, 49]);
  assert.deepEqual(scan(players), [
    { id: edge.id, kind: 'road', player: 'red' },
    { id: 0, kind: 'settlement', player: 'red' },
    { id: 20, kind: 'city', player: 'blue' },
  ]);
  assert.equal(scan(players.slice(1)).length, 1);
});
