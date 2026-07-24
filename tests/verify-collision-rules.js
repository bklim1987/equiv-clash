const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(match => match[1]);
assert(scripts.length > 0, 'index.html should contain an inline script');
scripts.forEach(script => new vm.Script(script));

const source = scripts.join('\n');
const resolvePairSource = source.match(/function resolvePair\(a, b, t\) \{[\s\S]*?\n    \}(?=\n\n    function equivalenceFx)/);
assert(resolvePairSource, 'resolvePair should be extractable from index.html');

function makeStats() {
  return {
    bounce: 0,
    punishedBounce: 0,
    cancel: 0,
    strip: 0,
    interceptSuccess: 0,
    responseTotal: 0,
    responseCount: 0
  };
}

function makeContext() {
  const events = [];
  const context = {
    game: {
      scoreCapReached: null,
      players: {
        A: { score: 500, stats: makeStats() },
        B: { score: 500, stats: makeStats() }
      }
    },
    CONFIG: { MAX_SCORE: 1000, EQUIV_POINTS: 20 },
    FORM_SETS: { mixed: ['decimal'] },
    settings: { forms: 'mixed' },
    LABELS: { 750: { decimal: '0.75' } },
    randomFrom: values => values[0],
    formLabelHtml: card => context.LABELS[card.value][card.form],
    shiftScore(gainingId, points) {
      context.game.players[gainingId].score += points;
      context.game.players[gainingId === 'A' ? 'B' : 'A'].score -= points;
      return points;
    },
    recordSuccessfulHit: (...args) => events.push(['hit', ...args]),
    equivalenceFx: (...args) => events.push(['equivalenceFx', ...args]),
    showPlayerHint: (...args) => events.push(['hint', ...args]),
    fx: (...args) => events.push(['fx', ...args]),
    playTone: kind => events.push(['tone', kind]),
    spawnGold: (...args) => events.push(['spawnGold', ...args])
  };
  vm.createContext(context);
  vm.runInContext(`${resolvePairSource[0]}; this.resolvePair = resolvePair;`, context);
  return { context, events };
}

function makeElement() {
  return {
    classList: { remove() {}, add() {} },
    innerHTML: ''
  };
}

{
  const { context, events } = makeContext();
  const a = { id: 'a', owner: 'A', lane: 0, x: 0.48, kind: 'gold', value: 1000, born: 1 };
  const b = { id: 'b', owner: 'B', lane: 0, x: 0.52, kind: 'gold', value: 1000, born: 2 };

  assert.equal(context.resolvePair(a, b, 3), true);
  assert.equal(a.removed, true);
  assert.equal(b.removed, true);
  assert.deepEqual(
    [context.game.players.A.score, context.game.players.B.score],
    [500, 500],
    'gold clash must not transfer score'
  );
  assert.equal(context.game.players.A.stats.cancel, 0);
  assert.equal(context.game.players.B.stats.cancel, 0);
  assert(events.some(event => event[0] === 'fx' && event[4] === '金刚互相抵消！'));
  assert(events.some(event => event[0] === 'tone' && event[1] === 'goldClash'));
  assert(!events.some(event => event[0] === 'hit'), 'gold clash must not enter teaching response metrics');
}

{
  const { context } = makeContext();
  const normal = {
    id: 'normal',
    owner: 'A',
    lane: 0,
    x: 0.48,
    dir: 1,
    kind: 'intercept',
    value: 250,
    born: 2,
    element: makeElement()
  };
  const gold = {
    id: 'gold',
    owner: 'B',
    lane: 0,
    x: 0.52,
    dir: -1,
    kind: 'gold',
    value: 1000,
    born: 1,
    element: makeElement()
  };

  assert.equal(context.resolvePair(normal, gold, 3), true);
  assert.equal(normal.removed, true);
  assert.equal(gold.removed, undefined);
  assert.equal(gold.kind, 'attack');
  assert.equal(gold.value, 750);
  assert.equal(context.game.players.A.stats.strip, 1);
  assert.equal(context.game.players.A.stats.interceptSuccess, 1);
}

{
  const { context } = makeContext();
  const a = { id: 'a', owner: 'A', lane: 1, x: 0.48, kind: 'attack', value: 750, born: 1 };
  const b = { id: 'b', owner: 'B', lane: 1, x: 0.52, kind: 'intercept', value: 750, born: 2 };

  assert.equal(context.resolvePair(a, b, 3), true);
  assert.equal(a.removed, true);
  assert.equal(b.removed, true);
  assert.deepEqual([context.game.players.A.score, context.game.players.B.score], [480, 520]);
  assert.equal(context.game.players.B.stats.cancel, 1);
}

console.log('Collision rules verified: gold clash, stripping, and ordinary equivalence.');
