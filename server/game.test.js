import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMove,
  createGame,
  getClockSnapshot,
  normalizeTimeControl,
} from './game.js';

function playingGame(overrides = {}) {
  const timeControl = normalizeTimeControl({
    initialSeconds: 60,
    incrementSeconds: 2,
    delaySeconds: 3,
  });
  const game = createGame({
    code: 'ABC123',
    hostId: 'white-player',
    color: 'white',
    timeControl,
    now: 0,
  });
  game.players.black = 'black-player';
  game.phase = 'playing';
  return Object.assign(game, overrides);
}

test('normalizes valid controls and rejects invalid starting time', () => {
  assert.deepEqual(normalizeTimeControl({
    initialSeconds: 180,
    incrementSeconds: 2,
    delaySeconds: 1,
  }), {
    initialSeconds: 180,
    incrementSeconds: 2,
    delaySeconds: 1,
    initialMs: 180000,
    incrementMs: 2000,
    delayMs: 1000,
  });
  assert.throws(() => normalizeTimeControl({
    initialSeconds: 0,
    incrementSeconds: 0,
    delaySeconds: 0,
  }), /at least one second/);
});

test('charges only time beyond delay and adds increment after a move', () => {
  const game = playingGame();
  const result = applyMove(game, 'white-player', { from: 'e2', to: 'e4' }, 6000);

  assert.equal(result.ok, true);
  assert.equal(game.clocks.white, 59000);
  assert.equal(game.chess.fen().startsWith('rnbqkbnr/pppppppp/8/8/4P3/'), true);
});

test('rejects a move from the wrong player without changing the position', () => {
  const game = playingGame();
  const initialFen = game.chess.fen();
  const result = applyMove(game, 'black-player', { from: 'e7', to: 'e5' }, 1000);

  assert.equal(result.ok, false);
  assert.match(result.error, /not your turn/);
  assert.equal(game.chess.fen(), initialFen);
});

test('ends a game when a player moves after their clock expires', () => {
  const game = playingGame({
    clocks: { white: 1000, black: 60000 },
    turnStartedAt: 0,
  });
  const result = applyMove(game, 'white-player', { from: 'e2', to: 'e4' }, 5000);

  assert.equal(result.finished, true);
  assert.equal(game.phase, 'finished');
  assert.equal(game.result, 'timeout');
  assert.equal(game.winner, 'black');
  assert.equal(game.clocks.white, 0);
});

test('clock snapshots apply delay only to the side to move', () => {
  const game = playingGame({ turnStartedAt: 1000 });
  const snapshot = getClockSnapshot(game, 3000);

  assert.equal(snapshot.clocks.white, 60000);
  assert.equal(snapshot.clocks.black, 60000);
  assert.equal(snapshot.delayRemainingMs, 1000);
});
