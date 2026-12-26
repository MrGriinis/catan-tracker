// Checks an event log from outside this browser: an imported file or a shared game link.
// Anyone can create such data, and the views print numbers from it directly, so every
// field a view relies on must have exactly the expected type before it is replayed.
import { buildError, validChanges } from './builds.js';
import { limits } from './knights.js';
import { TERRAINS, topology } from './board.js';

const isText = (v) => typeof v === 'string' && v.length <= 200;
const isDie = (v) => Number.isInteger(v) && v >= 1 && v <= 6;
const isIndex = (v, list) => Number.isInteger(v) && v >= 0 && v < list.length;

function validHex(h) {
  if (h === null || typeof h !== 'object') return false;
  const terrainOk = h.terrain === null || TERRAINS.includes(h.terrain);
  const numberOk = h.number === null || (Number.isInteger(h.number) && h.number >= 2 && h.number <= 12);
  return terrainOk && numberOk;
}

const validDice = e => isDie(e.d1) && isDie(e.d2)
  && (e.firstColour === undefined || ['blue', 'red'].includes(e.firstColour))
  && (e.symbol === undefined || ['blue', 'green', 'yellow', 'ship'].includes(e.symbol));

const CHECKS = {
  BuildsUpdated: () => true,
  CityUpdated: e => isText(e.player) && isText(e.field) && Object.hasOwn(limits,e.field) && [1,-1].includes(e.delta),
  CitySelected: (e,shape) => ['wall','priority','capital'].includes(e.action) && isText(e.player) && isIndex(e.vertex,shape.vertices),
  GameStarted: (e) => [undefined,'base','knights'].includes(e.variant) && isText(e.name) && Array.isArray(e.players) && e.players.length <= 6
    && e.players.every((p) => isText(p?.id) && isText(p?.name) && isText(p?.color)),
  BoardConfigured: (e,shape) => Array.isArray(e.hexes) && e.hexes.length === shape.hexes.length && e.hexes.every(validHex),
  DiceRolled: (e) => validDice(e),
  RollCorrected: (e) => validDice(e) && isText(e.target),
  SettlementBuilt: (e,shape) => isText(e.player) && isIndex(e.vertex, shape.vertices),
  CityBuilt: (e,shape) => isText(e.player) && isIndex(e.vertex, shape.vertices),
  RoadBuilt: (e,shape) => isText(e.player) && isIndex(e.edge, shape.edges),
  RobberMoved: (e,shape) => isIndex(e.hex, shape.hexes),
  DevelopmentCardPlayed: (e) => isText(e.player) && isText(e.card),
  EventVoided: (e) => isText(e.target),
};

export function validEvents(events) {
  const start = Array.isArray(events) && events.find(e => e?.type === 'GameStarted');
  const shape = topology(start || {});
  return Array.isArray(events) && events.every((e) => (
    e !== null && typeof e === 'object'
    && isText(e.id) && isText(e.ts) && isText(e.origin)
    && (e.confidence == null || typeof e.confidence === 'number')
    && Object.hasOwn(CHECKS, e.type) && CHECKS[e.type](e,shape)
    && (e.type !== 'BuildsUpdated' || (start && CHECKS.GameStarted(start)
      && validChanges(e.changes, start.players, start.variant === 'knights')))
    && (e.type !== 'BoardConfigured' || e.pieces === undefined ||
      (start && CHECKS.GameStarted(start) && !buildError(e.pieces,start.players,start.variant==='knights')))
  ));
}
