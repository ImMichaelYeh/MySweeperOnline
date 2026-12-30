/**
 * Game model translated from Game.java.
 * Owns board state, mine placement, counters, and win/loss state.
 */
class Game {
  /**
   * Creates padded minefield and every playable Tile.
   * @param {Program} programInstance UI controller that owns this game.
   * @param {number} minefieldHeight Playable row count.
   * @param {number} minefieldWidth Playable column count.
   * @param {number} mines Number of mines to place after first click.
   */
  constructor(programInstance, minefieldHeight, minefieldWidth, mines) {
    this.programInstance = programInstance;
    this.flagsRemaining = mines;
    this.isGameStarted = false;
    this.isGameOver = false;
    this.safeCellsRemaining = minefieldHeight * minefieldWidth - mines;
    this.minefieldHeight = minefieldHeight;
    this.minefieldWidth = minefieldWidth;
    this.mines = mines;
    this.isGenerating = false;

    // One-tile padding matches Game.java. Playable rows/columns start at 1.
    this.board = Array.from({ length: minefieldHeight + 2 }, () => Array(minefieldWidth + 2).fill(null));

    for (let row = 1; row <= minefieldHeight; row++) {
      for (let column = 1; column <= minefieldWidth; column++) {
        this.board[row][column] = new Tile(programInstance, this, row, column);
      }
    }
  }

  /**
   * Places mines after first click, leaving clicked tile and neighbors safe.
   * @param {Tile} startTile First tile revealed by player.
   */
  async startGame(startTile) {
    if (this.isGenerating) return false;
    this.isGenerating = true;
    if (this.programInstance.noGuessingEnabled && this.worker) {
      this.programInstance.setGenerationStatus('Finding a no-guess board…', 300);
      if (this.workerError) {
        this.isGenerating = false;
        this.programInstance.setGenerationStatus('Board generation is unavailable. Try serving the game from a web server.');
        return false;
      }
      const result = await new Promise(resolve => {
        this.worker.onmessage = event => resolve(event.data);
        this.worker.onerror = event => { event.preventDefault(); this.workerError = true; resolve(null); };
        this.worker.postMessage({ height: this.minefieldHeight, width: this.minefieldWidth, mines: this.mines, row: startTile.row, column: startTile.column });
      });
      if (this.programInstance.game !== this) return false;
      this.isGenerating = false;
      if (!result?.cells) {
        this.programInstance.setGenerationStatus(this.workerError
          ? 'Board generation is unavailable. Try serving the game from a web server.'
          : 'Could not find a no-guess board. Try another starting square or fewer mines.');
        return false;
      }
      for (let index = 0; index < result.cells.length; index++) {
        const tile = this.board[Math.floor(index / this.minefieldWidth) + 1][index % this.minefieldWidth + 1];
        tile.isMine = result.cells[index] === -1;
        tile.numberMinesSurrounding = result.cells[index];
      }
      this.programInstance.setGenerationStatus('');
      this.isGameStarted = true;
      this.programInstance.startTimer();
      return true;
    }
    for (let row = 1; row <= this.minefieldHeight; row++) {
      for (let column = 1; column <= this.minefieldWidth; column++) this.board[row][column].setIsStartingTile(false);
    }
    for (const tile of startTile.getSurroundingTiles()) {
      if (tile) tile.setIsStartingTile(true);
    }

    const positions = [];
    for (let row = 1; row <= this.minefieldHeight; row++) {
      for (let column = 1; column <= this.minefieldWidth; column++) {
        positions.push([row, column]);
      }
    }

    const candidates = positions.map(([row, column]) => this.board[row][column]).filter(tile => !tile.getIsStartingTile());
    const noGuessing = this.programInstance.noGuessingEnabled;
    if (noGuessing) this.programInstance.setGenerationStatus('Finding a no-guess board…', 300);
    let solved = false;
    for (let attempt = 0; attempt < (noGuessing ? 108 : 1); attempt++) {
      for (const [row, column] of positions) this.board[row][column].setIsMine(false);
      if (attempt >= 100) {
        const pattern = attempt - 100;
        candidates.sort((a, b) => {
          const row = (a.row - b.row) * (pattern & 1 ? -1 : 1);
          const column = (a.column - b.column) * (pattern & 2 ? -1 : 1);
          return pattern & 4 ? column || row : row || column;
        });
      } else {
        for (let index = candidates.length - 1; index > 0; index--) {
          const randomIndex = Math.floor(Math.random() * (index + 1));
          [candidates[index], candidates[randomIndex]] = [candidates[randomIndex], candidates[index]];
        }
      }
      for (const tile of candidates.slice(0, this.mines)) tile.setIsMine(true);
      for (const [row, column] of positions) this.board[row][column].setMiddle();
      if (!noGuessing || this.isSolvable(startTile, positions)) {
        solved = true;
        break;
      }
      if (!this.programInstance.workerGeneration && attempt % 5 === 0) {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (this.programInstance.game !== this) return false;
      }
    }
    this.isGenerating = false;
    if (!solved) {
      this.programInstance.setGenerationStatus('Could not find a no-guess board. Try another starting square or fewer mines.');
      return false;
    }
    if (noGuessing) this.programInstance.setGenerationStatus('');
    this.isGameStarted = true;
    this.programInstance.startTimer();
    return true;
  }

  /** Verifies a board using only deductions from revealed numbers and mine count. */
  isSolvable(startTile, positions) {
    const tiles = positions.map(([row, column]) => this.board[row][column]);
    const revealed = new Set();
    const mines = new Set();
    const reveal = tile => {
      const queue = [tile];
      while (queue.length) {
        const current = queue.pop();
        if (revealed.has(current) || mines.has(current)) continue;
        revealed.add(current);
        if (current.numberMinesSurrounding === 0) {
          for (const neighbor of current.getSurroundingTiles()) {
            if (neighbor && !revealed.has(neighbor)) queue.push(neighbor);
          }
        }
      }
    };
    reveal(startTile);
    while (revealed.size < tiles.length - this.mines) {
      const constraints = [];
      for (const tile of revealed) {
        const neighbors = tile.getSurroundingTiles().filter(other => other && other !== tile);
        const hidden = neighbors.filter(other => !revealed.has(other) && !mines.has(other));
        if (hidden.length) constraints.push({ cells: new Set(hidden), count: tile.numberMinesSurrounding - neighbors.filter(other => mines.has(other)).length });
      }
      const safe = new Set();
      const foundMines = new Set();
      const apply = (cells, count) => {
        if (count === 0) cells.forEach(cell => safe.add(cell));
        else if (count === cells.size) cells.forEach(cell => foundMines.add(cell));
      };
      for (const constraint of constraints) apply(constraint.cells, constraint.count);
      const byCell = new Map();
      for (const constraint of constraints) {
        for (const cell of constraint.cells) {
          if (!byCell.has(cell)) byCell.set(cell, []);
          byCell.get(cell).push(constraint);
        }
      }
      for (const small of constraints) {
        for (const large of byCell.get(small.cells.values().next().value)) {
          if (small === large || small.cells.size >= large.cells.size || ![...small.cells].every(cell => large.cells.has(cell))) continue;
          apply(new Set([...large.cells].filter(cell => !small.cells.has(cell))), large.count - small.count);
        }
      }
      const hidden = tiles.filter(tile => !revealed.has(tile) && !mines.has(tile));
      apply(new Set(hidden), this.mines - mines.size);
      if (!safe.size && !foundMines.size) return false;
      foundMines.forEach(tile => mines.add(tile));
      safe.forEach(reveal);
    }
    return true;
  }

  /**
   * Ends game and asks Program to show win or loss face.
   * @param {boolean} win True when all safe tiles were revealed.
   */
  gameOver(win) {
    if (this.isGameOver) return;
    this.programInstance.stopTimer();
    this.isGameOver = true;
    this.programInstance.markAllTilesForRender();
    this.programInstance.setFace(win ? 'sunglasses' : 'dead');
    if (win) this.programInstance.recordWin();
  }

  /** Increments remaining flag counter after a flag is removed. */
  addFlag() { this.flagsRemaining++; }

  /** Decrements remaining flag counter after a flag is added. */
  subtractFlag() { this.flagsRemaining--; }

  /** Records one more revealed safe tile. */
  subtractSafeCell() { this.safeCellsRemaining--; }

  /** @returns {Array<Array<Tile|null>>} Board including one-tile null padding. */
  getBoard() { return this.board; }

  /** @returns {boolean} Whether game has been won or lost. */
  getIsGameOver() { return this.isGameOver; }

  /** @returns {boolean} Whether mines have been placed. */
  getIsGameStarted() { return this.isGameStarted; }

  /** @returns {number} Number of flags player may still place. */
  getNumberFlagsRemaining() { return this.flagsRemaining; }

  /** @returns {number} Number of safe tiles still hidden. */
  getNumberSafeCellsRemaining() { return this.safeCellsRemaining; }

  /** @returns {string} Three-digit Minesweeper-style flag counter. */
  getFlagsRemaining() {
    return String(this.flagsRemaining).padStart(3, '0');
  }
}

globalThis.Game = Game;
