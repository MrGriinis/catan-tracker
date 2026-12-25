import test from 'node:test';
import assert from 'node:assert/strict';
import { EXTENDED, randomBoard, checkBoard, emptyBoard } from '../src/game/board.js';
import { makeEvent, replay, playerSummaries } from '../src/game/engine.js';
import { validEvents } from '../src/game/validate.js';
import { computeProduction } from '../src/game/rules.js';
import { playersTab, boardSvg } from '../src/ui/views.js';

const players = ['red','blue','orange','white','green','brown'].map(id => ({id,color:id,name:id}));
const start = makeEvent('GameStarted',{name:'Six',variant:'knights',players});
const city = (player,vertex) => ['SettlementBuilt','CityBuilt'].map(type => makeEvent(type,{player,vertex}));
const improve = (field,player='red') => makeEvent('CityUpdated',{player,field,delta:1});
const roll = (symbol,d1=2,d2=3) => makeEvent('DiceRolled',{symbol,firstColour:'red',d1,d2});
const ships = () => Array.from({length:7},() => roll('ship'));
const board = emptyBoard({players});
board[0] = {terrain:'forest',number:5};
board[1] = {terrain:'desert',number:null};
const site = EXTENDED.hexes[0].corners[0];
const setup = [start,makeEvent('BoardConfigured',{hexes:board}),...city('red',site)];

test('extended layouts and remote validation include the last vertex and road', () => {
  for (const n of [5,6]) {
    const seats = players.slice(0,n);
    const hexes = randomBoard(Math.random,{players:seats});
    assert.equal(hexes.length,30);
    assert.deepEqual(checkBoard(hexes),{errors:[],warnings:[]});
    const log = [{...start,players:seats}, makeEvent('BoardConfigured',{hexes}),
      ...city('green',79), makeEvent('RoadBuilt',{player:'green',edge:EXTENDED.vertices[79].edges[0]})];
    assert.ok(validEvents(log));
    const s = replay(log);
    assert.deepEqual(s.rejected,[]);
    assert.match(boardSvg(s,{}),/I79/);
    assert.match(playersTab(s),/green/);
    assert.equal(EXTENDED.edges.length,109);
  }
});

test('cities split commodities and settlements keep regular resources', () => {
  for (const [terrain,resource,commodity] of [['forest','lumber','paper'],['pasture','wool','cloth'],['mountains','ore','coin']]) {
    const hexes = structuredClone(board);
    hexes[0].terrain = terrain;
    const buildings = new Map([[site,{player:'red',kind:'city'}]]);
    const inputs = {board:hexes,buildings,total:5,knights:true};
    assert.deepEqual(computeProduction(inputs).byPlayer.red,{[resource]:1,[commodity]:1});
    assert.deepEqual(computeProduction({...inputs,robberHex:0}).blocked.red,{[resource]:1,[commodity]:1});
    assert.deepEqual(computeProduction({...inputs,knights:false}).byPlayer.red,{[resource]:2});
  }
});

test('progress eligibility uses first die and improvements at roll time', () => {
  const s = replay([...setup,improve('green'),roll('green'),roll('green',3),improve('green'),roll('green',3)]);
  assert.deepEqual(s.rolls.map(r=>r.outcome.draw),[['red'],[],['red']]);
});

test('attack downgrades before production and correction restores the city and wall', () => {
  const log = [...setup,makeEvent('CitySelected',{player:'red',vertex:site,action:'wall'}),...ships()];
  assert.ok(validEvents(log));
  const s = replay(log);
  assert.equal(s.ck.attacks,1);
  assert.equal(s.ck.tracks.get('red').walls.size,0);
  assert.equal(s.robberHex,1);
  assert.deepEqual(s.rolls.at(-1).production.byPlayer.red,{lumber:1});
  const fixed = replay([...log,makeEvent('RollCorrected',{target:log.at(-1).id,d1:2,d2:3,symbol:'blue'})]);
  assert.equal(fixed.ck.ships,6);
  assert.equal(fixed.ck.tracks.get('red').walls.size,1);
  assert.equal(fixed.robberHex,null);
  assert.equal(playerSummaries(fixed)[0].produced.paper,7);
});

test('defence awards one point, deactivates knights, ties award no VP', () => {
  const s = replay([...setup,improve('active'),...ships()]);
  assert.equal(playerSummaries(s)[0].visibleVP,3);
  assert.equal(s.ck.tracks.get('red').active,0);
  const tie = replay([...setup,improve('active'),improve('active','blue'),...ships()]);
  assert.deepEqual(tie.ck.lastBattle.leaders,['red','blue']);
  assert.equal(playerSummaries(tie)[0].visibleVP,2);
});

test('metropolis survives pillage and changes hands only on a higher level', () => {
  const four = player => Array.from({length:4},()=>improve('blue',player));
  const log = [...setup,...city('blue',79),...four('red'),...four('blue')];
  const s = replay([...log,...ships()]);
  assert.equal(s.ck.metros.get('blue').player,'red');
  assert.equal(playerSummaries(s)[0].visibleVP,4);
  assert.equal(s.buildings.get(79).kind,'settlement');
  assert.equal(replay([...log,improve('blue','blue')]).ck.metros.get('blue').player,'blue');
});

test('older games keep the base robber and army rules', () => {
  const s = replay([{...start,players:players.slice(0,4),variant:undefined},roll('ship',3,4)]);
  assert.equal(s.ck,undefined);
  assert.equal(s.needsRobberMove,true);
  assert.equal(emptyBoard(s).length,19);
  assert.equal(replay([...setup,roll('ship',3,4)]).needsRobberMove,false);
});
