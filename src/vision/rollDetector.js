// Turns a stream of per-frame measurements into discrete throws:
//   WAITING -> MOVEMENT -> SETTLING -> CONFIRMED -> WAITING
// It has no pixel or DOM access, so every timing scenario can be unit-tested.
//
// Movement starts a throw, but the dice themselves decide when it has ended. A shaking camera
// moves the whole picture forever, yet dice at rest keep their values and the distance
// between them. Waiting for a still picture would mean never reading a handheld view.

export const DEFAULT_ROLL_OPTIONS = {
  motionThreshold: 0.002, // fraction of pixels that changed
  movementFrames: 2, // consecutive moving frames before it counts as movement
  quietFrames: 3, // consecutive still frames before the picture counts as still
  stableFrames: 6, // matching readings needed to confirm, among the most recent frames
  spareFrames: 6, // how many extra recent frames may be unreadable without starting over
  maxDisagreeing: 1, // recent readings of a different value tolerated when confirming
  settleTimeoutFrames: 45, // give up and ask a human after this many frames
  warmupFrames: 15, // camera auto-exposure settling; also captures dice already on the table
  samePoseTolerance: 0.5, // in die sides
  steadyTolerance: 0.25, // in die sides
};

function samePosition(a, b, tolerance) {
  if (!a || !b || a.length !== b.length) return false;
  const close = (p, q) => Math.hypot(p.cx - q.cx, p.cy - q.cy) <= tolerance * ((p.side + q.side) / 2);
  if (a[0].colour) return a.every((die,i) => close(die,b[i]));
  return (close(a[0], b[0]) && close(a[1], b[1])) || (close(a[0], b[1]) && close(a[1], b[0]));
}

/** Compares the offset between the two dice, which camera shake leaves unchanged. */
function sameSpacing(a, b, tolerance) {
  if (a?.[0]?.colour && a.length === b?.length) {
    return a.slice(1).every((die,i) => Math.hypot(
      die.cx - a[0].cx - (b[i+1].cx - b[0].cx),
      die.cy - a[0].cy - (b[i+1].cy - b[0].cy),
    ) <= tolerance * die.side);
  }
  if (a?.length !== 2 || b?.length !== 2) return false;
  const ax = a[1].cx - a[0].cx;
  const ay = a[1].cy - a[0].cy;
  const bx = b[1].cx - b[0].cx;
  const by = b[1].cy - b[0].cy;
  // Left and right can swap when the dice sit almost level with each other.
  const difference = Math.min(Math.hypot(ax - bx, ay - by), Math.hypot(ax + bx, ay + by));
  return difference <= tolerance * ((a[0].side + a[1].side) / 2);
}

const valueKey = ({values, firstColour, symbol}) => firstColour
  ? [firstColour, ...values, symbol].join()
  : [...values].sort((x, y) => x - y).join();

export function createRollDetector(options = {}) {
  const cfg = { ...DEFAULT_ROLL_OPTIONS, ...options };
  let state = 'WAITING';
  let frame = 0;
  let moving = 0;
  let quiet = 0;
  let elapsed = 0;
  let emptyFrames = 0;
  let appeared = 0;
  let armed = false;
  let explicit = false;
  let warned = false;
  let lastEvidence = -Infinity;
  let failure;

  function begin(requested = false) {
    explicit = requested;
    state = 'MOVEMENT';
    elapsed = quiet = moving = appeared = 0;
    recent = [];
    armed = false;
    lastEvidence = -Infinity;
    if (requested) warned = false;
  }
  let recent = [];
  // Where the dice were at the last accepted rest. Motion that leaves them in the same
  // place with the same faces was a hand or a shadow passing, not a throw.
  let restPose = null;
  let restKey = null;

  function remember(reading) {
    recent.push(reading?.status === 'ok' ? reading : null);
    if (recent.length > cfg.stableFrames + cfg.spareFrames) recent.shift();
  }

  /** Returns the agreeing readings once the recent frames settle on one result. */
  function consensus(reading) {
    if (reading?.status !== 'ok') return null;
    const key = valueKey(reading);
    const readings = recent.filter(Boolean);
    const agreeing = readings.filter(
      (r) => valueKey(r) === key && sameSpacing(r.dice, reading.dice, cfg.steadyTolerance),
    );
    // Frames the camera couldn't read don't count against a throw, because real video drops
    // in and out. A different value does: the dice would not really have settled.
    const disagreeing = readings.length - agreeing.length;
    return agreeing.length >= cfg.stableFrames && disagreeing <= cfg.maxDisagreeing ? agreeing : null;
  }

  function finishThrow(reading, agreeing, isMoving) {
    const key = valueKey(reading);
    // On a still camera the dice must have changed place. On a shaking one every position
    // shifts, so the spacing between the dice has to tell instead.
    const unchanged = key === restKey && (
      samePosition(reading.dice, restPose, cfg.samePoseTolerance)
      || (isMoving && sameSpacing(reading.dice, restPose, cfg.samePoseTolerance))
    );
    restPose = reading.dice;
    restKey = key;
    moving = 0;
    recent = [];
    warned = false;
    if (unchanged) {
      state = 'WAITING';
      return { state, event: { type: 'ignored', reason: 'dice did not move', ...(explicit && { requested: true }) } };
    }
    state = 'CONFIRMED';
    return {
      state,
      event: {
        type: 'roll',
        d1: reading.values[0],
        d2: reading.values[1],
        ...(reading.firstColour && {firstColour: reading.firstColour}),
        ...(reading.symbol && {symbol: reading.symbol}),
        confidence: Math.min(...agreeing.map((r) => r.confidence)),
        frames: agreeing.length,
      },
    };
  }

  function update({ motion, reading }) {
    frame++;
    const isMoving = motion > cfg.motionThreshold;

    if (frame <= cfg.warmupFrames) {
      if (reading?.status === 'ok') {
        restPose = reading.dice;
        restKey = valueKey(reading);
      }
      return { state, event: null };
    }

    const empty = ['no-dice', 'low-contrast'].includes(reading?.status);
    emptyFrames = empty ? emptyFrames + 1 : 0;
    if (emptyFrames >= 6) {
      warned = false;
      if (state === 'WAITING') armed = true;
    }

    // Count every frame in the attempt, even under continuous camera shake.
    if (state === 'MOVEMENT' || state === 'SETTLING') {
      if (reading && !empty) {
        lastEvidence = frame;
        failure = reading.status === 'ok' ? 'unstable' : reading.status;
      }
      remember(reading);
      const agreeing = consensus(reading);
      if (agreeing) return finishThrow(reading, agreeing, isMoving);
      if (++elapsed >= cfg.settleTimeoutFrames) {
        state = 'WAITING';
        moving = 0;
        recent = [];
        const visible = frame - lastEvidence < 6;
        if (!visible && emptyFrames >= 6) {
          restPose = restKey = null;
          armed = true;
        }
        if (explicit || (visible && !warned)) {
          warned = true;
          return { state, event: { type: 'uncertain', reason: visible ? failure : 'no-dice' } };
        }
        return { state, event: null };
      }
    }

    switch (state) {
      case 'CONFIRMED':
        state = 'WAITING';
        moving = isMoving ? 1 : 0;
        break;
      case 'WAITING':
        moving = isMoving ? moving + 1 : 0;
        // A short throw can fall between motion samples. Require a clear
        // empty tray first so startup dice and single-frame noise stay quiet.
        appeared = armed && reading && !empty ? appeared + 1 : 0;
        if (moving >= cfg.movementFrames || appeared >= 3) begin();
        break;
      case 'MOVEMENT':
        quiet = isMoving ? 0 : quiet + 1;
        if (quiet >= cfg.quietFrames) {
          state = 'SETTLING';
          moving = 0;
        }
        break;
      case 'SETTLING':
        moving = isMoving ? moving + 1 : 0;
        if (moving >= cfg.movementFrames) {
          state = 'MOVEMENT';
          quiet = 0;
        }
        break;
      default:
        break;
    }
    return { state, event: null };
  }

  return {
    update,
    checkNow() {
      frame = Math.max(frame, cfg.warmupFrames);
      begin(true);
    },
    get state() { return state; },
    configure(next) { Object.assign(cfg, next); },
    get options() { return { ...cfg }; },
  };
}
