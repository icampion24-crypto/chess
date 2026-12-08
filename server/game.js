import { Chess } from 'chess.js';

const SIDES = ['white', 'black'];
const toSide = (turn) => (turn === 'w' ? 'white' : 'black');

export function normalizeTimeControl(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('Choose a time control.');
  }

  const values = ['initialSeconds', 'incrementSeconds', 'delaySeconds'].map((key) => {
    const value = Number(input[key]);
    if (!Number.isInteger(value) || value < 0 || value > 10800) {
      throw new Error('Time controls must be whole seconds between 0 and 3 hours.');
    }
    return value;
  });

  const [initialSeconds, incrementSeconds, delaySeconds] = values;
  if (initialSeconds < 1) {
    throw new Error('Starting time must be at least one second.');
  }
  if (incrementSeconds > 600 || delaySeconds > 600) {
    throw new Error('Increment and delay cannot exceed 10 minutes.');
  }

  return {
    initialSeconds,
    incrementSeconds,
    delaySeconds,
    initialMs: initialSeconds * 1000,
    incrementMs: incrementSeconds * 1000,
    delayMs: delaySeconds * 1000,
  };
}

export function createGame({ code, hostId, color, timeControl, now = Date.now() }) {
  const chess = new Chess();
  const side = color === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : color;
  if (!SIDES.includes(side)) {
    throw new Error('Choose white, black, or random.');
  }

  return {
    code,
    chess,
    timeControl,
    clocks: { white: timeControl.initialMs, black: timeControl.initialMs },
    turnStartedAt: now,
    phase: 'waiting',
    winner: null,
    result: null,
    lastMove: null,
    createdAt: now,
    hostSide: side,
    players: { white: side === 'white' ? hostId : null, black: side === 'black' ? hostId : null },
  };
}

export function getClockSnapshot(game, now = Date.now()) {
  const clocks = { ...game.clocks };
  let delayRemainingMs = 0;
  if (game.phase === 'playing') {
    const elapsed = Math.max(0, now - game.turnStartedAt);
    const side = toSide(game.chess.turn());
    delayRemainingMs = Math.max(0, game.timeControl.delayMs - elapsed);
    clocks[side] = Math.max(0, clocks[side] - Math.max(0, elapsed - game.timeControl.delayMs));
  }
  return { clocks, delayRemainingMs };
}

export function completeGame(game, result, winner = null) {
  game.phase = 'finished';
  game.result = result;
  game.winner = winner;
  game.turnStartedAt = null;
}

export function applyMove(game, socketId, move, now = Date.now()) {
  if (game.phase !== 'playing') {
    return { ok: false, error: 'This game is not accepting moves.' };
  }

  const side = SIDES.find((candidate) => game.players[candidate] === socketId);
  if (!side) {
    return { ok: false, error: 'You are not a player in this game.' };
  }
  if (side !== toSide(game.chess.turn())) {
    return { ok: false, error: 'It is not your turn.' };
  }

  const elapsed = Math.max(0, now - game.turnStartedAt);
  const chargedTime = Math.max(0, elapsed - game.timeControl.delayMs);
  const remaining = game.clocks[side] - chargedTime;
  if (remaining <= 0) {
    game.clocks[side] = 0;
    completeGame(game, 'timeout', side === 'white' ? 'black' : 'white');
    return { ok: false, error: 'Your clock has run out.', finished: true };
  }

  let played;
  try {
    played = game.chess.move({
      from: move?.from,
      to: move?.to,
      promotion: move?.promotion || 'q',
    });
  } catch {
    return { ok: false, error: 'That move is not legal.' };
  }
  if (!played) {
    return { ok: false, error: 'That move is not legal.' };
  }

  game.clocks[side] = remaining + game.timeControl.incrementMs;
  game.lastMove = { from: played.from, to: played.to, san: played.san };
  if (game.chess.isCheckmate()) {
    completeGame(game, 'checkmate', side);
  } else if (game.chess.isStalemate()) {
    completeGame(game, 'stalemate');
  } else if (game.chess.isDraw()) {
    completeGame(game, 'draw');
  } else {
    game.turnStartedAt = now;
  }
  return { ok: true };
}

export function getGameView(game, now = Date.now()) {
  const { clocks, delayRemainingMs } = getClockSnapshot(game, now);
  return {
    code: game.code,
    fen: game.chess.fen(),
    turn: toSide(game.chess.turn()),
    phase: game.phase,
    result: game.result,
    winner: game.winner,
    lastMove: game.lastMove,
    history: game.chess.history(),
    players: { white: Boolean(game.players.white), black: Boolean(game.players.black) },
    timeControl: {
      initialSeconds: game.timeControl.initialSeconds,
      incrementSeconds: game.timeControl.incrementSeconds,
      delaySeconds: game.timeControl.delaySeconds,
    },
    clocks,
    delayRemainingMs,
    serverNow: now,
  };
}
