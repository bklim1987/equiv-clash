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
const helperSource = source.match(/function drawValue\(player\) \{[\s\S]*?\n    \}(?=\n\n    function showScreen)/);
assert(helperSource, 'redeal helpers should be extractable from index.html');

function makeContext(threats = []) {
  const context = {
    VALUES: [200, 250, 300, 400, 600, 700, 750, 800],
    CONFIG: { HAND: 4, UNIT_START: 0.035, UNIT_END: 0.965, GOLD_SPEED: 1.5 },
    FORM_SETS: { mixed: ['decimal', 'fraction', 'percent'] },
    settings: { forms: 'mixed' },
    randomFrom: items => items[0],
    shuffle: items => [...items],
    activeThreats: () => [...threats],
    Set
  };
  vm.createContext(context);
  vm.runInContext(`${helperSource[0]};`, context);
  return context;
}

function inventory(player) {
  return [
    ...player.hand.filter(Boolean).map(card => card.value),
    ...player.deck,
    ...player.discard
  ].sort((a, b) => a - b);
}

{
  const context = makeContext();
  const player = {
    hand: [
      { value: 250, form: 'percent' },
      { value: 200, form: 'decimal' },
      { value: 300, form: 'fraction' },
      { value: 400, form: 'percent' }
    ],
    deck: [600, 700, 800, 200],
    discard: []
  };
  const threat = { kind: 'attack', value: 250, dir: -1, x: 0.6 };
  const before = inventory(player);

  const nextHand = context.redealHand(player, threat);
  player.hand = [...nextHand];
  assert.equal(nextHand.length, 4);
  assert(nextHand.some(card => card.value === 250), 'an existing answer should be preserved internally');
  assert.equal(player.deck.length, 1, 'only three deck cards should be drawn when the old hand has an answer');
  assert.deepEqual([...player.discard], [200, 300, 400]);
  assert(nextHand.every(card => card.form === 'decimal'), 'all four visible forms should be freshly randomized');
  assert(nextHand.every(card => card.fromRedeal), 'all four redealt cards should carry rescue provenance');
  assert.deepEqual(inventory(player), before, 'preserving an answer should not create or lose card values');
}

{
  const context = makeContext();
  const player = {
    hand: [
      { value: 200, form: 'percent' },
      { value: 300, form: 'decimal' },
      { value: 400, form: 'fraction' },
      { value: 600, form: 'percent' }
    ],
    deck: [700, 800, 250, 200],
    discard: []
  };
  const threat = { kind: 'attack', value: 250, dir: -1, x: 0.6 };
  const before = inventory(player);

  const nextHand = context.redealHand(player, threat);
  player.hand = [...nextHand];
  assert.equal(nextHand.length, 4);
  assert(
    nextHand.some(card => card.value === 250 || card.value === 750),
    'a hand without an answer should receive at least one equal or complementary value'
  );
  assert.equal(player.deck.length, 0);
  assert.deepEqual([...player.discard], [200, 300, 400, 600]);
  assert.deepEqual(inventory(player), before, 'forcing an answer from the deck should preserve card values');
}

{
  const context = makeContext();
  const player = {
    hand: [
      { value: 200, form: 'percent' },
      { value: 300, form: 'decimal' },
      { value: 400, form: 'fraction' },
      { value: 600, form: 'percent' }
    ],
    deck: [200, 300, 400, 600],
    discard: [750]
  };
  const threat = { kind: 'attack', value: 250, dir: -1, x: 0.6 };
  const before = inventory(player);

  const nextHand = context.redealHand(player, threat);
  player.hand = [...nextHand];
  assert(nextHand.some(card => card.value === 750), 'the guarantee should fall back to the discard pile');
  assert.deepEqual(inventory(player), before, 'forcing an answer from discard should preserve card values');
}

{
  const normal = { id: 'normal', kind: 'attack', value: 700, dir: -1, x: 0.55, crossedAt: 1 };
  const gold = { id: 'gold', kind: 'gold', value: 1000, dir: -1, x: 0.7, crossedAt: 2 };
  const context = makeContext([normal, gold]);

  assert.equal(
    context.mostUrgentThreat('A').id,
    'gold',
    'urgency should use estimated time to base, including gold speed'
  );
  assert.deepEqual(
    [...context.responseValuesFor(normal)],
    [700, 300],
    'normal threats should accept equal or complementary values'
  );
  assert.deepEqual(
    [...context.responseValuesFor(gold)],
    context.VALUES,
    'every ordinary card should be usable against gold'
  );
}

assert.equal((html.match(/class="redeal-button"/g) || []).length, 2, 'both players should have a redeal button');
assert(html.includes('重新配牌 ×1'), 'the one-use redeal label should be visible');
assert(html.includes('redealUsed: false'), 'each new player should start with one redeal');
assert(html.includes('player.redealUsed = true'), 'using redeal should consume the one-use opportunity');

assert.equal(
  (html.match(/class="deck-counts-half deck-counts-first"/g) || []).length,
  2,
  'each player should render the first four deck counts before the redeal button'
);
assert.equal(
  (html.match(/class="deck-counts-half deck-counts-last"/g) || []).length,
  2,
  'each player should render the last four deck counts after the redeal button'
);
assert.equal(
  (html.match(/<div class="deck-counts-half deck-counts-first"><\/div>\s*<button class="redeal-button"[\s\S]*?<\/button>\s*<div class="deck-counts-half deck-counts-last"><\/div>/g) || []).length,
  2,
  'each redeal button should sit exactly between the fourth and fifth deck-count squares'
);
assert.equal(
  (html.match(/class="lane-status-dot"/g) || []).length,
  4,
  'each read-only lane status should use a small state dot'
);
assert.equal(
  (html.match(/class="lane-status-track">轨[12]<\/span><span class="lane-status-dot"/g) || []).length,
  4,
  'the state dot should sit directly between the lane label and state text'
);
assert(!/轨[12]\s*·\s*/.test(html), 'lane status should not retain the old dot-like punctuation');
assert.equal(
  (html.match(/class="lane-status-text">可出击<\/span>/g) || []).length,
  4,
  'all initial lane states should use the new can-sortie label'
);
assert(html.includes('`仅可迎击 ×${laneThreats.length}`'), 'threatened lanes should say that only interception is allowed');
assert(!html.includes('可发射'), 'the old can-fire wording should be removed');
assert(!html.includes('可拦截'), 'the old can-intercept wording should be removed');
assert.equal(
  (html.match(/<span>进攻名额<\/span>/g) || []).length,
  2,
  'the full attack-slot label should be retained for both players'
);

const laneStatusRule = html.match(/\.lane-status\s*\{([\s\S]*?)\}/)?.[1] || '';
assert(/background:\s*transparent/.test(laneStatusRule), 'lane status should have a transparent background');
assert(/border-radius:\s*0/.test(laneStatusRule), 'lane status should not have button-like rounded corners');

const blockedStatusRule = html.match(/\.lane-status\.blocked \.lane-status-dot\s*\{([\s\S]*?)\}/)?.[1] || '';
assert(/box-shadow:\s*none/.test(blockedStatusRule), 'full attack slots should switch off only the state light');
assert(!/\.lane-status\.blocked\s*\{/.test(html), 'full attack slots should not gray the whole status');

const canFireRule = html.match(/\.lane-status\.can-fire\s*\{([\s\S]*?)\}/)?.[1] || '';
const canFireDotRule = html.match(/\.lane-status\.can-fire \.lane-status-dot\s*\{([\s\S]*?)\}/)?.[1] || '';
assert(/color:\s*#67e8a5/.test(canFireRule), 'can-fire text should use the green status color');
assert(/animation:\s*statusDotPulseGreen/.test(canFireDotRule), 'the green can-fire light should pulse');
assert(
  html.includes("status.classList.toggle('can-fire', laneThreats.length === 0 && canUse)"),
  'can-fire emphasis should be applied only while launching is available'
);

const redealButtonRule = html.match(/\.redeal-button\s*\{([\s\S]*?)\}/)?.[1] || '';
assert(/min-height:\s*44px/.test(redealButtonRule), 'the independent redeal button should retain a 44px touch target');
assert(!/animation:/.test(redealButtonRule), 'the redeal button should not pulse or draw attention');

const disabledRedealRule = html.match(/\.redeal-button:disabled,\s*\.redeal-button\.used\s*\{([\s\S]*?)\}/)?.[1] || '';
assert(/opacity:\s*\.58/.test(disabledRedealRule), 'an unavailable redeal button should be visibly muted');

const trackLabelRule = html.match(/\.lane-status-track\s*\{([\s\S]*?)\}/)?.[1] || '';
assert(/color:\s*#9199aa/.test(trackLabelRule), 'lane labels should use the same neutral color as the attack-slot label');

for (const label of ['凑整反弹', '等值抵消', '削甲成功', '迎击成功', '迎击落空', '跨形态命中', '重配救援', '金刚终结']) {
  assert(html.includes(`'${label}'`), `the result screen should include ${label}`);
}
for (const removedLabel of ['平均应对', '被直接反弹']) {
  assert(!html.includes(`'${removedLabel}'`), `the result screen should remove ${removedLabel}`);
}
for (const ledgerLabel of ['普通牌攻入', '金刚攻势', '等值奖励', '本局失分']) {
  assert(html.includes(`'${ledgerLabel}'`), `the score ledger should include ${ledgerLabel}`);
}
assert(!html.includes("'金刚攻入'"), 'the ledger should no longer imply that only gold-form base hits count');
assert.equal((html.match(/>胜负账本<\/div>/g) || []).length, 2, 'both result panels should label the score ledger');
assert.equal((html.match(/>数学与防守表现<\/div>/g) || []).length, 2, 'both result panels should separate learning metrics');
assert(!html.includes('这些次数表示本局完成的数学判断与防守动作'), 'the result should not add an explanatory sentence');
assert(html.includes("punct.textContent = '!'"), 'the result title should use a narrow exclamation glyph');
assert(html.includes("title.setAttribute('aria-label', `${text}！`)"), 'the optical punctuation adjustment should preserve Chinese screen-reader text');
assert(!html.includes("`${PLAYER_NAMES[winner]} 获胜！`"), 'the result title should not use the visually off-center full-width glyph inline');

console.log('Redeal verified: guarantee logic, independent buttons, and read-only lane-status styling.');
