const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

test('renderer updates only changed tile buttons after the board is built', () => {
  const source = fs.readFileSync('src/Program.js', 'utf8');
  assert.match(source, /updateTileButton\(button, tile\)/);
  assert.match(source, /for \(const tile of this\.tilesToRender\)/);
  assert.match(source, /childElementCount !== this\.minefieldHeight \* this\.minefieldWidth/);
  assert.match(source, /preloadImages\(\)/);
  assert.doesNotMatch(source, /button\.querySelector\('img'\)/);
  assert.doesNotMatch(source, /replaceChildren\(\.\.\.buttons\)/);
});

test('counter font is self-hosted for consistent GitHub Pages rendering', () => {
  const css = fs.readFileSync('style.css', 'utf8');
  assert.match(css, /url\("src\/res\/press-start-2p\.woff2"\)/);
  assert.ok(fs.existsSync('src/res/press-start-2p.woff2'));
});

test('brief generation does not flash a status and errors appear immediately', () => {
  let pending;
  const context = vm.createContext({
    window: { addEventListener() {} },
    setTimeout(callback) { pending = callback; return 1; },
    clearTimeout() { pending = null; },
  });
  vm.runInContext(fs.readFileSync('src/Program.js', 'utf8'), context);
  const program = vm.runInContext('Object.create(Program.prototype)', context);
  program.generationStatus = { textContent: '' };

  program.setGenerationStatus('Finding a board', 300);
  assert.equal(program.generationStatus.textContent, '');
  program.setGenerationStatus('');
  assert.equal(pending, null);
  program.setGenerationStatus('Finding a board', 300);
  pending();
  assert.equal(program.generationStatus.textContent, 'Finding a board');
  program.setGenerationStatus('Generation failed');
  assert.equal(program.generationStatus.textContent, 'Generation failed');
});
