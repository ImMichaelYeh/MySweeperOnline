importScripts('Tile.js', 'Game.js');

self.onmessage = async ({ data }) => {
  const { height, width, mines, row, column } = data;
  const program = { noGuessingEnabled: true, workerGeneration: true, setGenerationStatus() {}, startTimer() {} };
  const game = new Game(program, height, width, mines);
  program.game = game;
  if (!await game.startGame(game.board[row][column])) {
    self.postMessage({ cells: null });
    return;
  }
  const cells = [];
  for (let r = 1; r <= height; r++) {
    for (let c = 1; c <= width; c++) {
      const tile = game.board[r][c];
      cells.push(tile.isMine ? -1 : tile.numberMinesSurrounding);
    }
  }
  self.postMessage({ cells });
};
