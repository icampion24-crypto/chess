import { Chess } from 'chess.js';
import { io } from 'socket.io-client';
import './style.css';

const PRESETS = {
  '3+0': { initialSeconds: 180, incrementSeconds: 0, delaySeconds: 0 },
  '10+0': { initialSeconds: 600, incrementSeconds: 0, delaySeconds: 0 },
  '15+5': { initialSeconds: 900, incrementSeconds: 5, delaySeconds: 0 },
  '10+1': { initialSeconds: 600, incrementSeconds: 1, delaySeconds: 0 },
  '10sec': { initialSeconds: 10, incrementSeconds: 0, delaySeconds: 0 },
  '1+0': { initialSeconds: 60, incrementSeconds: 0, delaySeconds: 0 },
  '1+1': { initialSeconds: 60, incrementSeconds: 1, delaySeconds: 0 },
  '3+2': { initialSeconds: 180, incrementSeconds: 2, delaySeconds: 0 },
};

const GLYPHS = {
  wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙',
  bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟',
};

const boardElement = document.querySelector('#board');
const learnView = document.querySelector('#learn-view');
const lessonView = document.querySelector('#lesson-view');
const playView = document.querySelector('#play-view');
const lessonContent = document.querySelector('#lesson-content');
const lessonFeedback = document.querySelector('#lesson-feedback');
const lessonContinue = document.querySelector('#lesson-continue');
const lessonProgressFill = document.querySelector('#lesson-progress-fill');
const questionCount = document.querySelector('#question-count');
const lessonCount = document.querySelector('#lesson-count');
const modeInput = document.querySelector('#game-mode');
const colorInput = document.querySelector('#player-color');
const presetInput = document.querySelector('#preset');
const customTime = document.querySelector('#custom-time');
const setupForm = document.querySelector('#setup-form');
const startButton = document.querySelector('#start-button');
const matchButton = document.querySelector('#match-button');
const joinForm = document.querySelector('#join-form');
const roomShare = document.querySelector('#room-share');
const statusMessage = document.querySelector('#status-message');
const gameMessage = document.querySelector('#game-message');
const moveList = document.querySelector('#move-list');
const roomCodeInput = document.querySelector('#room-code');
const roomCodeDisplay = document.querySelector('#room-code-display');
const githubPages = import.meta.env.BASE_URL !== '/';
const onlineOption = modeInput.querySelector('option[value="online"]');
onlineOption.disabled = githubPages;
const clocks = {
  white: document.querySelector('#white-clock'),
  black: document.querySelector('#black-clock'),
};
const playerRows = {
  white: document.querySelector('#white-player'),
  black: document.querySelector('#black-player'),
};

const socket = io({ autoConnect: !githubPages });
let activeGame = null;
let selectedSquare = null;
let searchPending = false;
let onlineSnapshotAt = 0;
let ignoreOnlineUpdates = false;
let lessonQuestionIndex = 0;
let lessonCompleted = false;

const centerLesson = [
  {
    title: 'Start with the center',
    prompt: 'The four central squares give pieces room to move. Which opening pawn move takes space right away?',
    answers: ['e4', 'a3', 'h3'],
    correct: 0,
    explanation: 'e4 places a pawn in the center and opens lines for your queen and bishop.',
  },
  {
    title: 'Know the central squares',
    prompt: 'Which set names all four central squares on an empty chessboard?',
    answers: ['a1, a8, h1, h8', 'c3, c6, f3, f6', 'd4, e4, d5, e5'],
    correct: 2,
    explanation: 'The center is d4, e4, d5 and e5. Pieces near these squares can reach more of the board.',
  },
  {
    title: 'Why does the center matter?',
    prompt: 'What is one useful advantage of controlling central squares?',
    answers: ['Your pieces can influence more squares', 'Your king cannot be checked', 'You get an extra move'],
    correct: 0,
    explanation: 'Central control gives pieces more routes and makes it easier to move between both sides.',
  },
];

function setStatus(message) {
  statusMessage.textContent = message;
}

function readTimeControl() {
  if (presetInput.value !== 'custom') return { ...PRESETS[presetInput.value] };

  const minutes = Number(document.querySelector('#start-minutes').value);
  const seconds = Number(document.querySelector('#start-seconds').value);
  const incrementSeconds = Number(document.querySelector('#increment').value);
  const delaySeconds = Number(document.querySelector('#delay').value);
  if (![minutes, seconds, incrementSeconds, delaySeconds].every(Number.isInteger)
      || minutes < 0 || minutes > 180 || seconds < 0 || seconds > 59
      || incrementSeconds < 0 || incrementSeconds > 600
      || delaySeconds < 0 || delaySeconds > 600) {
    throw new Error('Enter whole-number clock values within the displayed limits.');
  }

  const initialSeconds = minutes * 60 + seconds;
  if (initialSeconds < 1) throw new Error('Starting time must be at least one second.');
  return { initialSeconds, incrementSeconds, delaySeconds };
}

function formatClock(milliseconds) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    return `${hours}:${String(minutes % 60).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
  }
  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

function showView(view) {
  const isLesson = view === 'lesson';
  const isPlay = view === 'play';
  learnView.classList.toggle('hidden', isLesson || isPlay);
  lessonView.classList.toggle('hidden', !isLesson);
  playView.classList.toggle('hidden', !isPlay);
  for (const link of document.querySelectorAll('.nav-link')) {
    const active = link.dataset.view === (isPlay ? 'play' : 'learn');
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (isPlay) render();
}

function renderLesson() {
  lessonContent.replaceChildren();
  lessonContinue.classList.add('hidden');

  if (lessonCompleted) {
    questionCount.textContent = 'LESSON COMPLETE';
    lessonProgressFill.style.width = '100%';
    const completion = document.createElement('div');
    completion.className = 'lesson-complete';
    completion.innerHTML = '<div class="complete-stamp" aria-hidden="true">✓</div><h2>Good thinking.</h2><p>You practiced how the center gives your pieces more room. Ready to try it in a real game?</p>';
    const playButton = document.createElement('button');
    playButton.type = 'button';
    playButton.className = 'button button-primary';
    playButton.textContent = 'Play chess';
    playButton.addEventListener('click', () => showView('play'));
    const reviewButton = document.createElement('button');
    reviewButton.type = 'button';
    reviewButton.className = 'back-link';
    reviewButton.textContent = 'Review the lesson';
    reviewButton.addEventListener('click', () => {
      lessonCompleted = false;
      lessonQuestionIndex = 0;
      renderLesson();
    });
    completion.append(playButton, document.createElement('br'), reviewButton);
    lessonContent.append(completion);
    lessonFeedback.textContent = '';
    return;
  }

  const question = centerLesson[lessonQuestionIndex];
  questionCount.textContent = `MOVE ${lessonQuestionIndex + 1} OF ${centerLesson.length}`;
  lessonProgressFill.style.width = `${(lessonQuestionIndex / centerLesson.length) * 100}%`;
  const kicker = document.createElement('p');
  kicker.className = 'lesson-kicker';
  kicker.textContent = 'THE CENTER';
  const title = document.createElement('h2');
  title.id = 'lesson-title';
  title.className = 'lesson-title';
  title.textContent = question.title;
  const prompt = document.createElement('p');
  prompt.className = 'lesson-prompt';
  prompt.textContent = question.prompt;
  const answers = document.createElement('div');
  answers.className = 'answer-list';
  question.answers.forEach((answer, index) => {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'answer-option';
    const key = document.createElement('span');
    key.className = 'answer-key';
    key.textContent = String.fromCharCode(65 + index);
    option.append(key, document.createTextNode(answer));
    option.addEventListener('click', () => {
      if (index === question.correct) {
        answers.querySelectorAll('button').forEach((button) => {
          button.disabled = true;
          button.classList.remove('incorrect');
        });
        option.classList.add('correct');
        lessonFeedback.textContent = question.explanation;
        lessonFeedback.className = 'lesson-feedback good';
        lessonContinue.textContent = lessonQuestionIndex === centerLesson.length - 1 ? 'Finish lesson' : 'Continue';
        lessonContinue.classList.remove('hidden');
      } else {
        option.disabled = true;
        option.classList.add('incorrect');
        lessonFeedback.textContent = 'Not quite. Have another look at the squares and try a different answer.';
        lessonFeedback.className = 'lesson-feedback try-again';
      }
    });
    answers.append(option);
  });
  lessonContent.append(kicker, title, prompt, answers);
  lessonFeedback.textContent = '';
  lessonFeedback.className = 'lesson-feedback';
}

function startLesson() {
  lessonQuestionIndex = 0;
  lessonCompleted = false;
  renderLesson();
  showView('lesson');
}

function updateModeControls() {
  const online = modeInput.value === 'online';
  document.querySelector('#online-options').classList.toggle('hidden', !online);
  matchButton.classList.toggle('hidden', !online);
  joinForm.classList.toggle('hidden', !online);
  startButton.textContent = online ? 'Create private room' : 'Start local game';
  roomShare.classList.add('hidden');
  if (githubPages) {
    setStatus('GitHub Pages supports local games on this device. Online multiplayer needs the game server.');
  }
}

function setSearchPending(pending) {
  searchPending = pending;
  matchButton.textContent = pending ? 'Cancel search' : 'Find an opponent';
}

function clearSelection() {
  selectedSquare = null;
}

function getChess() {
  if (!activeGame) return null;
  return activeGame.mode === 'local' ? activeGame.chess : new Chess(activeGame.state.fen);
}

function currentTurn() {
  if (!activeGame) return null;
  return activeGame.mode === 'local'
    ? (activeGame.chess.turn() === 'w' ? 'white' : 'black')
    : activeGame.state.turn;
}

function canMove() {
  if (!activeGame) return false;
  if (activeGame.mode === 'local') return activeGame.phase === 'playing';
  return activeGame.state.phase === 'playing' && activeGame.state.turn === activeGame.state.yourColor;
}

function displayGameMessage() {
  if (!activeGame) {
    gameMessage.textContent = 'Choose a mode and start a game.';
    return;
  }
  if (activeGame.mode === 'local') {
    if (activeGame.phase === 'finished') {
      gameMessage.textContent = activeGame.result === 'timeout'
        ? `${activeGame.winner} wins on time.`
        : `${activeGame.result} — game over.`;
    } else {
      gameMessage.textContent = `Local game · ${currentTurn()} to move`;
    }
    return;
  }

  const state = activeGame.state;
  if (state.phase === 'waiting') {
    gameMessage.textContent = `Room ${state.code} · waiting for your opponent`;
  } else if (state.phase === 'finished') {
    if (state.result === 'expired') {
      gameMessage.textContent = 'This room expired. Create a new room to play.';
    } else if (state.result === 'disconnect') {
      gameMessage.textContent = `${state.winner} wins — the opponent disconnected.`;
    } else if (state.result === 'timeout') {
      gameMessage.textContent = `${state.winner} wins on time.`;
    } else if (state.winner) {
      gameMessage.textContent = `${state.winner} wins by ${state.result}.`;
    } else {
      gameMessage.textContent = `${state.result} — game drawn.`;
    }
  } else {
    gameMessage.textContent = `Room ${state.code} · ${state.turn === state.yourColor ? 'your move' : "opponent's move"}`;
  }
}

function renderHistory(history) {
  moveList.replaceChildren();
  for (let index = 0; index < history.length; index += 2) {
    const item = document.createElement('li');
    const number = document.createElement('span');
    number.textContent = `${Math.floor(index / 2) + 1}.`;
    item.append(number, document.createTextNode(`${history[index]}${history[index + 1] ? ` ${history[index + 1]}` : ''}`));
    moveList.append(item);
  }
}

function renderBoard(chess) {
  boardElement.replaceChildren();
  const orientation = activeGame?.mode === 'online' ? activeGame.state.yourColor : 'white';
  const ranks = orientation === 'black' ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
  const files = orientation === 'black' ? ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a'] : ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const legalMoves = selectedSquare && canMove()
    ? chess.moves({ square: selectedSquare, verbose: true })
    : [];
  const legalTargets = new Map(legalMoves.map((move) => [move.to, Boolean(move.captured)]));
  const lastMove = activeGame?.mode === 'local'
    ? activeGame.lastMove
    : activeGame?.state.lastMove;

  for (let row = 0; row < 8; row += 1) {
    for (let column = 0; column < 8; column += 1) {
      const square = `${files[column]}${ranks[row]}`;
      const piece = chess.get(square);
      const button = document.createElement('button');
      const light = (files[column].charCodeAt(0) - 97 + ranks[row]) % 2 === 0;
      button.type = 'button';
      button.className = `square ${light ? 'light' : 'dark'}`;
      button.dataset.square = square;
      button.setAttribute('role', 'gridcell');
      button.setAttribute('aria-label', `${square}${piece ? ` ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : ''}`);
      if (piece) {
        const glyph = document.createElement('span');
        glyph.className = piece.color === 'w' ? 'piece-white' : 'piece-black';
        glyph.textContent = GLYPHS[`${piece.color}${piece.type}`];
        button.append(glyph);
      }
      if (selectedSquare === square) button.classList.add('selected');
      if (legalTargets.has(square)) button.classList.add(legalTargets.get(square) ? 'capture' : 'legal');
      if (lastMove?.from === square || lastMove?.to === square) button.classList.add('last-move');
      button.addEventListener('click', () => handleSquareClick(square));
      boardElement.append(button);
    }
  }
}

function displayedClocks(now = Date.now()) {
  if (!activeGame) return { white: 180000, black: 180000 };
  if (activeGame.mode === 'online') {
    const values = { ...activeGame.state.clocks };
    const elapsedSinceSnapshot = Math.max(0, now - onlineSnapshotAt);
    const charged = Math.max(0, elapsedSinceSnapshot - activeGame.state.delayRemainingMs);
    if (activeGame.state.phase === 'playing') {
      values[activeGame.state.turn] = Math.max(0, values[activeGame.state.turn] - charged);
    }
    return values;
  }
  const values = { ...activeGame.clocks };
  if (activeGame.phase === 'playing') {
    const side = currentTurn();
    const elapsed = Math.max(0, now - activeGame.turnStartedAt);
    values[side] = Math.max(0, values[side] - Math.max(0, elapsed - activeGame.delayMs));
  }
  return values;
}

function render() {
  const chess = getChess() || new Chess();
  const clockValues = displayedClocks();
  const turn = currentTurn();
  for (const side of ['white', 'black']) {
    clocks[side].textContent = formatClock(clockValues[side]);
    clocks[side].classList.toggle('active', activeGame?.phase === 'playing' && turn === side
      || activeGame?.mode === 'online' && activeGame.state.phase === 'playing' && turn === side);
    playerRows[side].classList.toggle('current', turn === side);
  }
  renderBoard(chess);
  const history = activeGame?.mode === 'local' ? activeGame.chess.history() : activeGame?.state.history ?? [];
  renderHistory(history);
  displayGameMessage();
}

function concludeLocalGame(result, winner = null) {
  activeGame.phase = 'finished';
  activeGame.result = result;
  activeGame.winner = winner;
  render();
}

function leaveOnlineGame(onLeft) {
  if (activeGame?.mode !== 'online' || activeGame.state.phase === 'finished') {
    onLeft();
    return;
  }
  ignoreOnlineUpdates = true;
  socket.emit('game:leave', () => {
    activeGame = null;
    onLeft();
  });
}

function handleLocalMove(from, to) {
  const now = Date.now();
  const side = currentTurn();
  const elapsed = Math.max(0, now - activeGame.turnStartedAt);
  const remaining = activeGame.clocks[side] - Math.max(0, elapsed - activeGame.delayMs);
  if (remaining <= 0) {
    activeGame.clocks[side] = 0;
    concludeLocalGame('timeout', side === 'white' ? 'black' : 'white');
    return;
  }
  try {
    activeGame.chess.move({ from, to, promotion: 'q' });
  } catch {
    clearSelection();
    render();
    return;
  }
  activeGame.clocks[side] = remaining + activeGame.incrementMs;
  activeGame.lastMove = { from, to };
  if (activeGame.chess.isCheckmate()) {
    concludeLocalGame('checkmate', side);
  } else if (activeGame.chess.isStalemate()) {
    concludeLocalGame('stalemate');
  } else if (activeGame.chess.isDraw()) {
    concludeLocalGame('draw');
  } else {
    activeGame.turnStartedAt = now;
  }
  clearSelection();
  render();
}

function handleSquareClick(square) {
  const chess = getChess();
  if (!chess || !canMove()) return;

  if (selectedSquare) {
    const isLegalTarget = chess.moves({ square: selectedSquare, verbose: true })
      .some((move) => move.to === square);
    if (isLegalTarget) {
      const from = selectedSquare;
      clearSelection();
      if (activeGame.mode === 'local') {
        handleLocalMove(from, square);
      } else {
        socket.emit('game:move', { from, to: square, promotion: 'q' }, (response) => {
          if (!response?.ok) setStatus(response?.error || 'Move could not be sent.');
        });
      }
      return;
    }
  }

  const piece = chess.get(square);
  const turn = chess.turn();
  const canSelect = piece && piece.color === turn
    && (activeGame.mode === 'local' || piece.color === (activeGame.state.yourColor === 'white' ? 'w' : 'b'));
  selectedSquare = canSelect ? square : null;
  render();
}

function startLocalGame(timeControl) {
  const start = () => {
    const chess = new Chess();
    activeGame = {
      mode: 'local',
      chess,
      phase: 'playing',
      clocks: {
        white: timeControl.initialSeconds * 1000,
        black: timeControl.initialSeconds * 1000,
      },
      incrementMs: timeControl.incrementSeconds * 1000,
      delayMs: timeControl.delaySeconds * 1000,
      turnStartedAt: Date.now(),
      lastMove: null,
    };
    clearSelection();
    roomShare.classList.add('hidden');
    setStatus('Local game started.');
    render();
  };

  if (searchPending) socket.emit('matchmaking:leave', () => {});
  setSearchPending(false);
  leaveOnlineGame(start);
}

function startOnlineRoom(timeControl) {
  leaveOnlineGame(() => {
    setSearchPending(false);
    ignoreOnlineUpdates = false;
    socket.emit('room:create', {
      color: colorInput.value,
      timeControl,
    }, (response) => {
      if (!response?.ok) {
        setStatus(response?.error || 'Could not create a room.');
        return;
      }
      roomCodeDisplay.textContent = response.code;
      roomShare.classList.remove('hidden');
      setStatus('Room created. Share the code with your opponent.');
    });
  });
}

function beginMatchmaking(timeControl) {
  leaveOnlineGame(() => {
    ignoreOnlineUpdates = false;
    socket.emit('matchmaking:join', {
      color: colorInput.value,
      timeControl,
    }, (response) => {
      if (!response?.ok) {
        setSearchPending(false);
        setStatus(response?.error || 'Could not start matchmaking.');
        return;
      }
      setSearchPending(response.waiting);
      setStatus(response.waiting
        ? 'Searching for an opponent with the same time control…'
        : 'Opponent found. Game started.');
    });
  });
}

function joinRoom() {
  leaveOnlineGame(() => {
    ignoreOnlineUpdates = false;
    socket.emit('room:join', { code: roomCodeInput.value }, (response) => {
      if (!response?.ok) {
        setStatus(response?.error || 'Could not join that room.');
        return;
      }
      roomShare.classList.add('hidden');
      setStatus(`Joined room ${response.code}.`);
    });
  });
}

document.querySelectorAll('.nav-link').forEach((link) => {
  link.addEventListener('click', () => showView(link.dataset.view));
});
document.querySelector('#play-local').addEventListener('click', () => {
  modeInput.value = 'local';
  updateModeControls();
  showView('play');
  setupForm.requestSubmit();
});
document.querySelector('#begin-lesson').addEventListener('click', startLesson);
document.querySelector('[data-lesson="0"]').addEventListener('click', startLesson);
document.querySelector('#back-to-learn').addEventListener('click', () => showView('learn'));
lessonContinue.addEventListener('click', () => {
  if (lessonQuestionIndex === centerLesson.length - 1) {
    lessonCompleted = true;
    lessonCount.textContent = '1 / 3';
    const firstStep = document.querySelector('[data-lesson="0"]');
    firstStep.classList.add('complete');
    firstStep.classList.remove('current');
    firstStep.querySelector('.step-icon').textContent = '✓';
    renderLesson();
  } else {
    lessonQuestionIndex += 1;
    renderLesson();
  }
});

socket.on('connect', () => setStatus('Connected. Ready to play online.'));
socket.on('connect_error', () => {
  if (modeInput.value === 'online') setStatus('Cannot reach the game server. Check your connection and try again.');
});
socket.on('game:update', (state) => {
  if (ignoreOnlineUpdates) return;
  const oldFen = activeGame?.mode === 'online' ? activeGame.state.fen : null;
  activeGame = { mode: 'online', state };
  onlineSnapshotAt = Date.now();
  if (state.phase === 'playing' || state.phase === 'finished') setSearchPending(false);
  if (oldFen && oldFen !== state.fen) clearSelection();
  setStatus(state.phase === 'waiting' ? 'Waiting for your opponent to join.' : `Playing as ${state.yourColor}.`);
  render();
});
socket.on('disconnect', () => {
  if (activeGame?.mode === 'online' && activeGame.state.phase !== 'finished') {
    setStatus('Connection lost. The game server disconnected.');
  }
});

modeInput.addEventListener('change', updateModeControls);
presetInput.addEventListener('change', () => {
  customTime.classList.toggle('hidden', presetInput.value !== 'custom');
});

setupForm.addEventListener('submit', (event) => {
  event.preventDefault();
  try {
    const timeControl = readTimeControl();
    if (modeInput.value === 'local') {
      startLocalGame(timeControl);
    } else {
      startOnlineRoom(timeControl);
    }
  } catch (error) {
    setStatus(error.message);
  }
});

matchButton.addEventListener('click', () => {
  if (searchPending) {
    socket.emit('matchmaking:leave', () => {});
    setSearchPending(false);
    setStatus('Search cancelled.');
    return;
  }
  try {
    beginMatchmaking(readTimeControl());
  } catch (error) {
    setStatus(error.message);
  }
});

joinForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!roomCodeInput.value.trim()) {
    setStatus('Enter a room code first.');
    return;
  }
  joinRoom();
});

setInterval(() => {
  if (activeGame?.mode === 'local' && activeGame.phase === 'playing') {
    const side = currentTurn();
    if (displayedClocks()[side] <= 0) {
      activeGame.clocks[side] = 0;
      concludeLocalGame('timeout', side === 'white' ? 'black' : 'white');
      return;
    }
  }
  render();
}, 200);

updateModeControls();
render();
