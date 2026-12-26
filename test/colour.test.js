import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectDice } from '../src/vision/dice.js';
import { createRollDetector } from '../src/vision/rollDetector.js';
import { makeEvent, replay } from '../src/game/engine.js';
import { validEvents } from '../src/game/validate.js';
import { diceTab, latestRollView } from '../src/ui/views.js';

const inks = {
  blue: [20,80,200], yellow: [252,220,10], red: [200,30,30],
  green: [20,150,50], ship: [15,15,15], white: [235,235,235],
};

function frame(symbol, first = 'blue') {
  const width = 240, height = 140;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = -24; y < 24; y++) {
    for (let x = -24; x < 24; x++) {
      const put = (cx, colour) => data.set(inks[colour], 4 * (width * (70+y) + cx+x));
      const corner = Math.hypot(Math.abs(x)-12, Math.abs(y)-12) < 4;
      put(45, corner ? 'white' : first);
      put(115, Math.hypot(x,y) < 5 ? 'red' : 'yellow');
      if (symbol) put(190, Math.abs(x) < 11 && Math.abs(y) < 9 ? symbol : 'white');
    }
  }
  return {width,height,data};
}

const read = symbol => detectDice(frame(symbol), {mode:'knights'});

test('both coloured pairs keep the first die separate from yellow', () => {
  for (const colour of ['red','blue']) {
    const result = detectDice(frame(null,colour), {mode:'colour'});
    assert.deepEqual(result.values,[4,1]);
    assert.equal(result.firstColour,colour);
  }
});

test('event ink is separate from the sum and must be present', () => {
  for (const symbol of ['ship','blue','green','yellow']) {
    const result = read(symbol);
    assert.deepEqual(result.values,[4,1]);
    assert.equal(result.symbol,symbol);
  }
  assert.notEqual(read(null).status,'ok');
  assert.notEqual(read('white').status,'ok');
});

test('third die must settle before a single roll is recorded', () => {
  const detector = createRollDetector({warmupFrames:0});
  const reading = read('ship');
  const tick = () => detector.update({motion:1,reading:structuredClone(reading)}).event;
  for (let i=0; i<10; i++) {
    reading.dice[2].cx += 20;
    assert.equal(tick(),null);
  }
  const rolls = Array.from({length:25},tick).filter(e => e?.type === 'roll');
  assert.equal(rolls.length,1);
  assert.equal(rolls[0].symbol,'ship');
  assert.equal(rolls[0].firstColour,'blue');
});

test('corrections, undo and views use the replayed event', () => {
  const events = [
    makeEvent('GameStarted',{name:'Test',players:[]}),
    makeEvent('DiceRolled',{d1:4,d2:3,firstColour:'red',symbol:'ship'},{id:'roll'}),
    makeEvent('RollCorrected',{target:'roll',d1:4,d2:3,symbol:'green'},{id:'edit'}),
  ];
  assert.ok(validEvents(events));
  const state = replay(events);
  assert.equal(state.rolls[0].total,7);
  assert.match(latestRollView(state),/Science/);
  assert.match(diceTab(state,{snapshots:new Map()}),/Science 1/);
  events.push(makeEvent('EventVoided',{target:'edit'}));
  assert.match(latestRollView(replay(events)),/Barbarian ship/);
  events[1].symbol = 'invalid';
  assert.equal(validEvents(events),false);
});

test('event preview uses the sampled colour pixels, even on unreadable faces', () => {
  for (const symbol of ['ship','green','yellow','blue','white']) {
    const event = read(symbol).dice[2];
    assert.equal(event.view.size,32);
    const center = 4 * (16 * 32 + 16);
    assert.deepEqual([...event.view.rgba.slice(center,center+4)], [...inks[symbol],255]);
  }
});

test('missing numbered die still allows an event preview without confirming', () => {
  const input = frame('green');
  for (let y=0;y<input.height;y++) input.data.fill(0,4*y*input.width,4*(y*input.width+80));
  const result = detectDice(input,{mode:'knights'});
  assert.equal(result.status,'incomplete');
  assert.equal(result.dice.find(d => d.colour === 'white').value,'green');
  assert.equal(result.values,undefined);
});

test('ignore blank board art but reject two readable yellow dice', () => {
  const shot = frame('green','red');
  for (let y=0;y<40;y++) for (let x=0;x<40;x++) {
    shot.data.set(inks.yellow,4*(shot.width*y+x+95));
  }
  const result = detectDice(shot,{mode:'knights'});
  assert.deepEqual(result.values,[4,1]);
  assert.equal(result.symbol,'green');
  for (let y=-4;y<=4;y++) for (let x=-4;x<=4;x++) {
    shot.data.set(inks.red,4*(shot.width*(20+y)+115+x));
  }
  assert.equal(detectDice(shot,{mode:'knights'}).status,'too-many');
});

test('a dark corner beside a central red pip is not a second yellow pip', () => {
  const shot = frame('green','red');
  for (let y=-3;y<=3;y++) for (let x=-3;x<=3;x++) {
    shot.data.set([40,40,40],4*(shot.width*(84+y)+129+x));
  }
  assert.deepEqual(detectDice(shot,{mode:'knights'}).values,[4,1]);
});
