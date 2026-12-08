import { randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import {
  applyMove,
  completeGame,
  createGame,
  getClockSnapshot,
  getGameView,
  normalizeTimeControl,
} from './game.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);
const games = new Map();
const socketGames = new Map();
const matchmakingQueue = [];
const codeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

app.get('/health', (_request, response) => response.json({ status: 'ok' }));

if (existsSync(path.join(root, '../dist'))) {
  app.use(express.static(path.join(root, '../dist')));
  app.get('*path', (_request, response) => response.sendFile(path.join(root, '../dist/index.html')));
}

function makeCode() {
  let code;
  do {
    code = Array.from({ length: 6 }, () => codeAlphabet[randomInt(codeAlphabet.length)]).join('');
  } while (games.has(code));
  return code;
}

function timeControlsMatch(first, second) {
  return first.initialSeconds === second.initialSeconds
    && first.incrementSeconds === second.incrementSeconds
    && first.delaySeconds === second.delaySeconds;
}

function opposite(side) {
  return side === 'white' ? 'black' : 'white';
}

function matchSides(firstColor, secondColor) {
  const valid = (color) => color === 'white' || color === 'black' || color === 'random';
  if (!valid(firstColor) || !valid(secondColor)) {
    throw new Error('Choose white, black, or random.');
  }
  if (firstColor !== 'random' && secondColor !== 'random' && firstColor !== secondColor) {
    return { first: firstColor, second: secondColor };
  }
  if (firstColor !== 'random') return { first: firstColor, second: opposite(firstColor) };
  if (secondColor !== 'random') return { first: opposite(secondColor), second: secondColor };
  const first = Math.random() < 0.5 ? 'white' : 'black';
  return { first, second: opposite(first) };
}

function removeFromMatchmaking(socketId) {
  const index = matchmakingQueue.findIndex((entry) => entry.socketId === socketId);
  if (index !== -1) matchmakingQueue.splice(index, 1);
}

function attachPlayer(game, socket, side) {
  game.players[side] = socket.id;
  socketGames.set(socket.id, game.code);
  socket.join(game.code);
}

function publish(game) {
  const view = getGameView(game);
  for (const [side, socketId] of Object.entries(game.players)) {
    if (socketId) io.to(socketId).emit('game:update', { ...view, yourColor: side });
  }
}

function finish(game, result, winner = null) {
  completeGame(game, result, winner);
  publish(game);
  for (const id of Object.values(game.players)) {
    if (id) socketGames.delete(id);
  }
  io.in(game.code).socketsLeave(game.code);
  setTimeout(() => games.delete(game.code), 60 * 60 * 1000).unref();
}

function startGame(game) {
  if (!game.players.white || !game.players.black) return;
  game.phase = 'playing';
  game.turnStartedAt = Date.now();
  publish(game);
}

function createWaitingGame(socket, color, timeControl) {
  const game = createGame({
    code: makeCode(),
    hostId: socket.id,
    color,
    timeControl,
  });
  games.set(game.code, game);
  attachPlayer(game, socket, game.hostSide);
  return game;
}

function timeControlFromInput(input) {
  return normalizeTimeControl(input);
}

io.on('connection', (socket) => {
  socket.on('room:create', (payload, acknowledge = () => {}) => {
    try {
      if (socketGames.has(socket.id)) throw new Error('Finish your current game before starting another.');
      removeFromMatchmaking(socket.id);
      const { color, timeControl } = payload && typeof payload === 'object' ? payload : {};
      const normalized = timeControlFromInput(timeControl);
      const game = createWaitingGame(socket, color, normalized);
      publish(game);
      acknowledge({ ok: true, code: game.code });
    } catch (error) {
      acknowledge({ ok: false, error: error.message });
    }
  });

  socket.on('room:join', (payload, acknowledge = () => {}) => {
    const code = payload && typeof payload === 'object' ? payload.code : '';
    const normalizedCode = typeof code === 'string' ? code.trim().toUpperCase() : '';
    const game = games.get(normalizedCode);
    if (socketGames.has(socket.id)) {
      acknowledge({ ok: false, error: 'Finish your current game before joining another.' });
    } else if (!game || game.phase !== 'waiting') {
      acknowledge({ ok: false, error: 'That room is unavailable. Check the code or create a new room.' });
    } else {
      removeFromMatchmaking(socket.id);
      const side = game.players.white ? 'black' : 'white';
      attachPlayer(game, socket, side);
      startGame(game);
      acknowledge({ ok: true, code: game.code });
    }
  });

  socket.on('matchmaking:join', (payload, acknowledge = () => {}) => {
    try {
      if (socketGames.has(socket.id)) throw new Error('Finish your current game before finding another.');
      const { color, timeControl } = payload && typeof payload === 'object' ? payload : {};
      const normalized = timeControlFromInput(timeControl);
      if (!['white', 'black', 'random'].includes(color)) throw new Error('Choose white, black, or random.');
      const existing = matchmakingQueue.find((entry) => entry.socketId === socket.id);
      if (existing) {
        acknowledge({ ok: true, waiting: true });
        return;
      }

      const index = matchmakingQueue.findIndex((entry) => {
        const queuedSocket = io.sockets.sockets.get(entry.socketId);
        return queuedSocket && timeControlsMatch(entry.timeControl, normalized);
      });
      if (index === -1) {
        matchmakingQueue.push({ socketId: socket.id, color, timeControl: normalized });
        acknowledge({ ok: true, waiting: true });
        return;
      }

      const [opponent] = matchmakingQueue.splice(index, 1);
      const opponentSocket = io.sockets.sockets.get(opponent.socketId);
      if (!opponentSocket) {
        matchmakingQueue.push({ socketId: socket.id, color, timeControl: normalized });
        acknowledge({ ok: true, waiting: true });
        return;
      }

      const sides = matchSides(opponent.color, color);
      const game = createWaitingGame(opponentSocket, sides.first, opponent.timeControl);
      attachPlayer(game, socket, sides.second);
      startGame(game);
      acknowledge({ ok: true, code: game.code, waiting: false });
    } catch (error) {
      acknowledge({ ok: false, error: error.message });
    }
  });

  socket.on('matchmaking:leave', (acknowledge = () => {}) => {
    removeFromMatchmaking(socket.id);
    acknowledge({ ok: true });
  });

  socket.on('game:leave', (acknowledge = () => {}) => {
    removeFromMatchmaking(socket.id);
    const code = socketGames.get(socket.id);
    const game = code && games.get(code);
    if (!game) {
      acknowledge({ ok: true });
      return;
    }

    if (game.phase === 'waiting') {
      games.delete(code);
      socketGames.delete(socket.id);
      socket.leave(code);
    } else if (game.phase === 'playing') {
      const side = game.players.white === socket.id ? 'white' : 'black';
      finish(game, 'disconnect', opposite(side));
    }
    acknowledge({ ok: true });
  });

  socket.on('game:move', (move, acknowledge = () => {}) => {
    const code = socketGames.get(socket.id);
    const game = code && games.get(code);
    if (!game) {
      acknowledge({ ok: false, error: 'You are not in an active game.' });
      return;
    }
    const outcome = applyMove(game, socket.id, move);
    if (game.phase === 'finished') {
      finish(game, game.result, game.winner);
    } else if (outcome.ok) {
      publish(game);
    }
    acknowledge(outcome);
  });

  socket.on('disconnect', () => {
    const queueIndex = matchmakingQueue.findIndex((entry) => entry.socketId === socket.id);
    if (queueIndex !== -1) matchmakingQueue.splice(queueIndex, 1);

    const code = socketGames.get(socket.id);
    const game = code && games.get(code);
    if (game?.phase === 'waiting') {
      games.delete(code);
      socketGames.delete(socket.id);
      io.in(code).socketsLeave(code);
    } else if (game?.phase === 'playing') {
      const disconnectedSide = game.players.white === socket.id ? 'white' : 'black';
      finish(game, 'disconnect', opposite(disconnectedSide));
    }
  });
});

setInterval(() => {
  const now = Date.now();
  for (const game of games.values()) {
    if (game.phase === 'waiting' && now - game.createdAt > 30 * 60 * 1000) {
      finish(game, 'expired');
      continue;
    }
    if (game.phase !== 'playing') continue;
    const side = game.chess.turn() === 'w' ? 'white' : 'black';
    const { clocks } = getClockSnapshot(game, now);
    if (clocks[side] <= 0) {
      game.clocks[side] = 0;
      finish(game, 'timeout', opposite(side));
    } else {
      publish(game);
    }
  }
}, 250).unref();

const port = Number(process.env.PORT) || 3000;
httpServer.listen(port, '0.0.0.0', () => {
  console.log(`Chess server listening on port ${port}`);
});
