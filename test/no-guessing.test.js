const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

const context = vm.createContext({ setTimeout });
for (const file of ['Tile', 'Game']) vm.runInContext(fs.readFileSync(`src/${file}.js`, 'utf8'), context);
const Game = vm.runInContext('Game', context);

function makeGame(height, width, mines) {
  const program = { noGuessingEnabled: true, setGenerationStatus(message) { this.status = message; }, startTimer() { this.started = true; } };
  const game = new Game(program, height, width, mines);
  program.game = game;
  return { game, program };
}

test('generates verified boards with the requested mine count and safe opening', async () => {
  for (const [height, width, mines] of [[9, 9, 10], [16, 16, 40], [16, 30, 99], [4, 4, 7], [30, 20, 145]]) {
    const { game, program } = makeGame(height, width, mines);
    const start = game.board[2][2];
    assert.equal(await game.startGame(start), true, `${height}x${width}`);
    const positions = [];
    for (let row = 1; row <= height; row++) for (let column = 1; column <= width; column++) positions.push([row, column]);
    assert.equal(positions.filter(([row, column]) => game.board[row][column].isMine).length, mines);
    assert.ok(start.getSurroundingTiles().every(tile => !tile || !tile.isMine));
    assert.equal(game.isSolvable(start, positions), true);
    assert.equal(program.started, true);
  }
});

test('rejects an ambiguous board and reports a failed search without starting', async () => {
  const { game, program } = makeGame(4, 4, 1);
  game.board[4][4].isMine = true;
  const positions = [];
  for (let row = 1; row <= 4; row++) for (let column = 1; column <= 4; column++) {
    positions.push([row, column]);
    game.board[row][column].setMiddle();
  }
  // Starting beside the mine leaves multiple indistinguishable choices.
  assert.equal(game.isSolvable(game.board[3][3], positions), false);
  game.isSolvable = () => false;
  assert.equal(await game.startGame(game.board[2][2]), false);
  assert.equal(game.getIsGameStarted(), false);
  assert.match(program.status, /Could not find/);
  game.isSolvable = () => true;
  const retry = game.board[4][4];
  assert.equal(await game.startGame(retry), true);
  assert.ok(retry.getSurroundingTiles().every(tile => !tile || !tile.isMine));
  assert.equal(positions.filter(([row, column]) => game.board[row][column].isMine).length, 1);
});

test('worker generation yields control and applies the returned board', async () => {
  const { game, program } = makeGame(4, 4, 1);
  let request;
  game.worker = { postMessage(message) { request = message; } };
  const pending = game.startGame(game.board[2][2]);
  assert.equal(game.getIsGameStarted(), false);
  assert.equal(request.row, 2);
  const cells = Array(16).fill(0);
  cells[15] = -1;
  game.worker.onmessage({ data: { cells } });
  assert.equal(await pending, true);
  assert.equal(game.board[4][4].isMine, true);
  assert.equal(program.started, true);
});

test('a worker result for a replaced board cannot start the old game', async () => {
  const { game, program } = makeGame(4, 4, 1);
  game.worker = { postMessage() {} };
  const pending = game.startGame(game.board[2][2]);
  program.game = {};
  game.worker.onmessage({ data: { cells: Array(16).fill(0) } });
  assert.equal(await pending, false);
  assert.equal(program.started, undefined);
});

test('worker script produces a verified board', async () => {
  let result;
  const workerContext = vm.createContext({
    self: { postMessage(data) { result = data; } },
    importScripts() {},
  });
  for (const file of ['Tile.js', 'Game.js', 'board-worker.js']) {
    vm.runInContext(fs.readFileSync(`src/${file}`, 'utf8'), workerContext);
  }
  await workerContext.self.onmessage({ data: { height: 9, width: 9, mines: 10, row: 2, column: 2 } });
  assert.equal(result.cells.length, 81);
  assert.equal(result.cells.filter(cell => cell === -1).length, 10);
});
