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
const recordHelpersSource = source.match(/function recordGoldFinishes\(a, b\) \{[\s\S]*?\n    \}(?=\n\n    function spawnGold)/);
assert(recordHelpersSource, 'result-metric helpers should be extractable from index.html');
const shiftScoreSource = source.match(/function shiftScore\(gainingId, requestedPoints, source\) \{[\s\S]*?\n    \}(?=\n\n    function resolveCollisions)/);
assert(shiftScoreSource, 'score-ledger transfer should be extractable from index.html');
const hitBaseSource = source.match(/function hitBase\(unit\) \{[\s\S]*?\n    \}(?=\n\n    function shiftScore)/);
assert(hitBaseSource, 'base-hit scoring should be extractable from index.html');

function makeStats() {
  return {
    bounce: 0,
    cancel: 0,
    strip: 0,
    interceptSuccess: 0,
    misses: 0,
    crossFormHits: 0,
    redealRescue: 0,
    goldFinish: 0,
    ordinaryBasePoints: 0,
    goldBasePoints: 0,
    equivalencePoints: 0,
    pointsLost: 0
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
    equivalenceFx: (...args) => events.push(['equivalenceFx', ...args]),
    showPlayerHint: (...args) => events.push(['hint', ...args]),
    fx: (...args) => events.push(['fx', ...args]),
    playTone: kind => events.push(['tone', kind]),
    spawnGold: (...args) => events.push(['spawnGold', ...args])
  };
  vm.createContext(context);
  vm.runInContext(
    `${recordHelpersSource[0]}; ${resolvePairSource[0]}; this.resolvePair = resolvePair;`,
    context
  );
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
  assert.equal(context.game.players.A.stats.goldFinish, 0);
  assert.equal(context.game.players.B.stats.goldFinish, 0);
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
    fromRedeal: true,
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
  assert.equal(gold.strippedGold, true);
  assert.equal(context.game.players.A.stats.strip, 1);
  assert.equal(context.game.players.A.stats.interceptSuccess, 1);
  assert.equal(context.game.players.A.stats.redealRescue, 1);

  const finishingCard = {
    id: 'finisher',
    owner: 'A',
    lane: 0,
    x: 0.5,
    kind: 'attack',
    value: 750,
    form: 'decimal',
    born: 4
  };
  gold.form = 'decimal';
  assert.equal(context.resolvePair(finishingCard, gold, 5), true);
  assert.equal(gold.removed, true);
  assert.equal(context.game.players.A.stats.goldFinish, 1);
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

{
  const { context, events } = makeContext();
  const strippedGold = {
    id: 'former-gold',
    owner: 'B',
    lane: 1,
    x: 0.52,
    kind: 'attack',
    value: 750,
    form: 'decimal',
    born: 1,
    strippedGold: true
  };
  const finisher = {
    id: 'finisher',
    owner: 'A',
    lane: 1,
    x: 0.48,
    kind: 'attack',
    value: 250,
    form: 'percent',
    born: 2
  };

  assert.equal(context.resolvePair(strippedGold, finisher, 3), true);
  assert.equal(context.game.players.A.stats.goldFinish, 1);
  assert(events.some(event => event[0] === 'spawnGold'), 'a complementary finishing hit should rebound as a new gold');
}

{
  const { context } = makeContext();
  const intercept = {
    id: 'intercept',
    owner: 'A',
    lane: 0,
    x: 0.48,
    kind: 'intercept',
    value: 750,
    form: 'percent',
    born: 1,
    fromRedeal: false
  };
  const followingThreat = {
    id: 'following-threat',
    owner: 'B',
    lane: 0,
    x: 0.52,
    kind: 'attack',
    value: 750,
    form: 'decimal',
    born: 2
  };

  assert.equal(context.resolvePair(intercept, followingThreat, 3), true);
  assert.equal(
    context.game.players.A.stats.interceptSuccess,
    1,
    'an intercept should succeed against any incoming unit, even when it is not the later-born unit'
  );
}

console.log('Collision rules verified: gold clash, interception, redeal rescue, and gold finishing.');

{
  const ledgerContext = {
    CONFIG: { MAX_SCORE: 1000 },
    game: {
      scoreCapReached: null,
      players: {
        A: { score: 500, stats: makeStats() },
        B: { score: 500, stats: makeStats() }
      }
    },
    other: id => id === 'A' ? 'B' : 'A'
  };
  vm.createContext(ledgerContext);
  vm.runInContext(`${shiftScoreSource[0]}; this.shiftScore = shiftScore;`, ledgerContext);

  ledgerContext.shiftScore('A', 75, 'ordinaryBasePoints');
  ledgerContext.shiftScore('A', 100, 'goldBasePoints');
  ledgerContext.shiftScore('B', 20, 'equivalencePoints');

  const statsA = ledgerContext.game.players.A.stats;
  const statsB = ledgerContext.game.players.B.stats;
  assert.deepEqual(
    [statsA.ordinaryBasePoints, statsA.goldBasePoints, statsA.equivalencePoints, statsA.pointsLost],
    [75, 100, 0, 20]
  );
  assert.deepEqual(
    [statsB.ordinaryBasePoints, statsB.goldBasePoints, statsB.equivalencePoints, statsB.pointsLost],
    [0, 0, 20, 175]
  );
  assert.equal(
    statsA.ordinaryBasePoints + statsA.goldBasePoints + statsA.equivalencePoints - statsA.pointsLost,
    ledgerContext.game.players.A.score - 500,
    'A ledger should reconstruct the displayed score change'
  );
  assert.equal(
    statsB.ordinaryBasePoints + statsB.goldBasePoints + statsB.equivalencePoints - statsB.pointsLost,
    ledgerContext.game.players.B.score - 500,
    'B ledger should reconstruct the displayed score change'
  );
}

console.log('Score ledger verified: recorded sources reconstruct each player score delta.');

{
  const transfers = [];
  const hitBaseContext = {
    CONFIG: { GOLD_POINTS: 100 },
    other: id => id === 'A' ? 'B' : 'A',
    pointsFromValue: value => Math.round(value / 10),
    shiftScore(owner, points, source) {
      transfers.push({ owner, points, source });
      return points;
    },
    $: () => ({
      offsetWidth: 0,
      classList: { remove() {}, add() {} }
    }),
    fx() {},
    playTone() {}
  };
  vm.createContext(hitBaseContext);
  vm.runInContext(`${hitBaseSource[0]}; this.hitBase = hitBase;`, hitBaseContext);

  hitBaseContext.hitBase({ owner: 'A', lane: 0, kind: 'attack', value: 400 });
  hitBaseContext.hitBase({ owner: 'A', lane: 0, kind: 'gold', value: 1000 });
  hitBaseContext.hitBase({
    owner: 'A',
    lane: 0,
    kind: 'attack',
    value: 700,
    strippedGold: true
  });

  assert.deepEqual(transfers, [
    { owner: 'A', points: 40, source: 'ordinaryBasePoints' },
    { owner: 'A', points: 100, source: 'goldBasePoints' },
    { owner: 'A', points: 70, source: 'goldBasePoints' }
  ]);
}

assert(source.includes("[m.goldBasePoints, '金刚攻势', 'gain']"));
console.log('Gold offense verified: direct and stripped-gold base points share one ledger source.');
