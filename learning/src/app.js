(() => {
  'use strict';

  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const live = $('#liveStatus');
  const say = text => {
    live.textContent = '';
    requestAnimationFrame(() => { live.textContent = text; });
  };

  function activate(element, handler) {
    let lastTouch = 0;
    element.addEventListener('touchend', event => {
      lastTouch = Date.now();
      event.preventDefault();
      handler(event);
    }, { passive: false });
    element.addEventListener('click', event => {
      if (Date.now() - lastTouch < 600) return;
      handler(event);
    });
  }

  function gcd(a, b) {
    let x = Math.abs(a);
    let y = Math.abs(b);
    while (y) [x, y] = [y, x % y];
    return x || 1;
  }

  function fractionMarkup(numerator, denominator, className = '') {
    return `<span class="stacked-fraction ${className}"><span>${numerator}</span><span>${denominator}</span></span>`;
  }

  const REPRESENTATIONS = Object.freeze({
    20: { fraction: [1, 5], decimal: '0.2', percent: '20%' },
    25: { fraction: [1, 4], decimal: '0.25', percent: '25%' },
    30: { fraction: [3, 10], decimal: '0.3', percent: '30%' },
    40: { fraction: [2, 5], decimal: '0.4', percent: '40%' },
    60: { fraction: [3, 5], decimal: '0.6', percent: '60%' },
    70: { fraction: [7, 10], decimal: '0.7', percent: '70%' },
    75: { fraction: [3, 4], decimal: '0.75', percent: '75%' },
    80: { fraction: [4, 5], decimal: '0.8', percent: '80%' }
  });

  function valueMarkup(value, form) {
    const representation = REPRESENTATIONS[value];
    if (!representation) return String(value / 100);
    if (form === 'fraction') return fractionMarkup(representation.fraction[0], representation.fraction[1]);
    return representation[form];
  }

  // Shared shell navigation.
  let pageIndex = 0;
  let annotation = null;
  const pages = $$('.page');
  const pageDots = $('#pageDots');

  pages.forEach((_, index) => {
    const button = document.createElement('button');
    button.textContent = index + 1;
    button.setAttribute('aria-label', `第${index + 1}页`);
    activate(button, () => goToPage(index));
    pageDots.appendChild(button);
  });

  function goToPage(nextPage) {
    pageIndex = Math.max(0, Math.min(pages.length - 1, nextPage));
    pages.forEach((page, index) => page.classList.toggle('active', index === pageIndex));
    $$('#pageDots button').forEach((button, index) => button.classList.toggle('active', index === pageIndex));
    $('#pageNow').textContent = pageIndex + 1;
    $('#progressFill').style.width = `${(pageIndex + 1) * 20}%`;
    $('#prevBtn').disabled = pageIndex === 0;
    $('#nextBtn').disabled = pageIndex === pages.length - 1;
    $('#nextBtn').textContent = pageIndex === pages.length - 1 ? '学习完成' : '下一页 →';
    if (annotation) annotation.redraw();
    const heading = pages[pageIndex].querySelector('h1,h2');
    say(`第${pageIndex + 1}页：${heading.textContent.trim()}`);
  }

  activate($('#prevBtn'), () => goToPage(pageIndex - 1));
  activate($('#nextBtn'), () => {
    if (pageIndex < pages.length - 1) goToPage(pageIndex + 1);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'ArrowRight') goToPage(pageIndex + 1);
    if (event.key === 'ArrowLeft') goToPage(pageIndex - 1);
  });
  activate($('#fullscreenBtn'), async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch (_) {
      say('这个浏览器暂时不能进入全屏。');
    }
  });
  goToPage(0);

  // Page 1: prediction before reveal.
  const heroBoard = $('#heroBoard');
  for (let index = 0; index < 100; index += 1) {
    const cell = document.createElement('i');
    cell.classList.toggle('filled', index < 40);
    heroBoard.appendChild(cell);
  }
  $$('#p1Choices button').forEach(button => activate(button, () => {
    $$('#p1Choices button').forEach(item => item.classList.remove('selected'));
    button.classList.add('selected');
    const feedback = $('#p1Feedback');
    feedback.className = 'feedback';
    feedback.textContent = button.dataset.answer === 'same'
      ? '把这个判断带到下一页，用滑杆验证每一种数值。'
      : '先保留这个想法。下一页拖动百格图，用同一块涂色来检验。';
    say(feedback.textContent);
  }));

  // Page 2: synchronized hundred-grid, percentage, decimal, and fraction.
  const hundredBoard = $('#hundredBoard');
  for (let index = 0; index < 100; index += 1) hundredBoard.appendChild(document.createElement('i'));

  function setRepresentationMask(name, masked) {
    const card = $(`[data-representation="${name}"]`);
    const button = card.querySelector('.eye-btn');
    card.classList.toggle('masked', masked);
    button.setAttribute('aria-pressed', String(masked));
    button.setAttribute('aria-label', `${masked ? '显示' : '隐藏'}${button.dataset.toggle === 'percent' ? '百分比' : button.dataset.toggle === 'decimal' ? '小数' : '分数'}`);
    button.textContent = masked ? '◌' : '◉';
    say(`${masked ? '已屏蔽' : '已显示'}${button.dataset.toggle === 'percent' ? '百分比' : button.dataset.toggle === 'decimal' ? '小数' : '分数'}一栏`);
  }

  function updateEquivalence(value) {
    const current = Math.max(0, Math.min(100, Math.round(Number(value))));
    $$('#hundredBoard i').forEach((cell, index) => cell.classList.toggle('filled', index < current));
    $('#hundredBoard').setAttribute('aria-label', `百格图，当前涂色${current}格`);
    $('#boardNumerator').textContent = current;
    $('#percentValue').textContent = `${current}%`;

    const hundredth = (current / 100).toFixed(2);
    const simplifiedDecimal = String(Number(hundredth));
    $('#decimalHundredth').textContent = hundredth;
    $('#decimalSimple').textContent = simplifiedDecimal;
    $('#decimalEquality').classList.toggle('hidden', hundredth === simplifiedDecimal);
    $('#decimalSimple').classList.toggle('hidden', hundredth === simplifiedDecimal);

    $('#fractionRawN').textContent = current;
    const divisor = gcd(current, 100);
    const reducedNumerator = current / divisor;
    const reducedDenominator = 100 / divisor;
    const unchangedFraction = divisor === 1;
    const wholeNumber = reducedDenominator === 1;
    $('#fractionEquality').classList.toggle('hidden', unchangedFraction);
    $('#fractionReduced').classList.toggle('hidden', unchangedFraction || wholeNumber);
    $('#fractionWhole').classList.toggle('hidden', unchangedFraction || !wholeNumber);
    $('#fractionWhole').textContent = wholeNumber ? String(reducedNumerator) : '';
    $('#fractionReducedN').textContent = reducedNumerator;
    $('#fractionReducedD').textContent = reducedDenominator;

    $('#valueSlider').value = current;
    $('#valueSlider').setAttribute('aria-valuetext', `${current}格，${current}%`);
    $$('.game-values button').forEach(button => button.classList.toggle('active', Number(button.dataset.value) === current));
  }

  $('#valueSlider').addEventListener('input', event => updateEquivalence(event.target.value));
  function updateSliderFromTouch(event) {
    const touch = event.touches[0] || event.changedTouches[0];
    if (!touch) return;
    const slider = $('#valueSlider');
    const rect = slider.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (touch.clientX - rect.left) / Math.max(1, rect.width)));
    updateEquivalence(Math.round(ratio * 100));
    event.preventDefault();
  }
  $('#valueSlider').addEventListener('touchstart', updateSliderFromTouch, { passive: false });
  $('#valueSlider').addEventListener('touchmove', updateSliderFromTouch, { passive: false });
  $$('.eye-btn').forEach(button => activate(button, () => {
    const card = button.closest('.representation-card');
    setRepresentationMask(button.dataset.toggle, !card.classList.contains('masked'));
  }));
  $$('.game-values button').forEach(button => activate(button, () => updateEquivalence(button.dataset.value)));
  activate($('#showAllRepresentations'), () => {
    ['percent', 'decimal', 'fraction'].forEach(name => setRepresentationMask(name, false));
  });
  activate($('#resetValue'), () => updateEquivalence(40));
  updateEquivalence(40);

  // Page 3: four complement pairs from the game card pool.
  const pairDesigns = {
    20: { leftForm: 'fraction', rightForm: 'percent' },
    25: { leftForm: 'decimal', rightForm: 'fraction' },
    30: { leftForm: 'percent', rightForm: 'decimal' },
    40: { leftForm: 'fraction', rightForm: 'percent' }
  };
  const formCycle = ['fraction', 'decimal', 'percent'];
  const formNames = { fraction: '分数', decimal: '小数', percent: '百分比' };
  const complementBoard = $('#complementBoard');
  let activePair = null;
  for (let index = 0; index < 100; index += 1) complementBoard.appendChild(document.createElement('i'));

  function renderPairCard(side, animate = false) {
    const card = side === 'left' ? $('#pairLeftCard') : $('#pairRightCard');
    const value = activePair[side];
    const formKey = `${side}Form`;
    const form = activePair[formKey];
    const nextForm = formCycle[(formCycle.indexOf(form) + 1) % formCycle.length];
    card.innerHTML = valueMarkup(value, form);
    card.setAttribute('aria-label', `当前是${formNames[form]}写法，点击切换成${formNames[nextForm]}写法`);
    if (animate) {
      card.classList.remove('form-swapped');
      void card.offsetWidth;
      card.classList.add('form-swapped');
    }
  }

  function cyclePairCard(side) {
    const formKey = `${side}Form`;
    const currentIndex = formCycle.indexOf(activePair[formKey]);
    activePair[formKey] = formCycle[(currentIndex + 1) % formCycle.length];
    renderPairCard(side, true);
    const value = activePair[side];
    say(`${value / 100}现在显示为${formNames[activePair[formKey]]}写法`);
  }

  function renderComplementPair(leftValue) {
    const left = Number(leftValue);
    const right = 100 - left;
    const design = pairDesigns[left];
    activePair = { left, right, leftForm: design.leftForm, rightForm: design.rightForm };
    $$('#complementBoard i').forEach((cell, index) => {
      cell.classList.toggle('selected-part', index < left);
      cell.classList.toggle('partner-part', index >= left);
    });
    complementBoard.setAttribute('aria-label', `${left}格与${right}格合起来填满百格图`);
    $('#leftHundredCount').textContent = left;
    $('#rightHundredCount').textContent = right;
    $('.complement-board-equation').setAttribute('aria-label', `${left}/100加${right}/100等于100/100等于1`);
    renderPairCard('left');
    renderPairCard('right');
    $$('#pairButtons button').forEach(button => button.classList.toggle('active', Number(button.dataset.left) === left));
    say(`${left / 100}与${right / 100}合起来是1`);
  }
  $$('#pairButtons button').forEach(button => activate(button, () => renderComplementPair(button.dataset.left)));
  $$('.cycle-card').forEach(card => activate(card, () => cyclePairCard(card.dataset.side)));
  renderComplementPair(40);

  // Page 4: classify live game collisions.
  const collisionChallenges = [
    {
      incoming: { value: 60, form: 'percent' },
      hand: [{ value: 60, form: 'fraction' }, { value: 40, form: 'decimal' }, { value: 25, form: 'fraction' }, { value: 70, form: 'decimal' }]
    },
    {
      incoming: { value: 25, form: 'fraction' },
      hand: [{ value: 75, form: 'percent' }, { value: 25, form: 'decimal' }, { value: 30, form: 'percent' }, { value: 80, form: 'fraction' }]
    },
    {
      incoming: { value: 80, form: 'decimal' },
      hand: [{ value: 75, form: 'fraction' }, { value: 20, form: 'percent' }, { value: 80, form: 'fraction' }, { value: 30, form: 'decimal' }]
    }
  ];
  let collisionIndex = 0;

  function valueText(value, form) {
    const representation = REPRESENTATIONS[value];
    if (!representation) return String(value / 100);
    if (form === 'fraction') return `${representation.fraction[0]}/${representation.fraction[1]}`;
    return representation[form];
  }

  function resetCollisionDemo() {
    $$('.rule-card').forEach(card => card.classList.remove('revealed'));
    $$('.rule-demo').forEach(demo => {
      demo.hidden = true;
      demo.classList.remove('play');
    });
    $('#rulePrompt').hidden = false;
  }

  function revealCollisionDemo(outcome, incoming, selected) {
    resetCollisionDemo();
    const ruleCard = $(`.rule-card[data-outcome="${outcome}"]`);
    const demo = ruleCard.querySelector('.rule-demo');
    demo.querySelector('.left-unit').innerHTML = valueMarkup(incoming.value, incoming.form);
    demo.querySelector('.right-unit').innerHTML = valueMarkup(selected.value, selected.form);
    const outcomeText = outcome === 'equivalent' ? '等值抵消' : outcome === 'complement' ? '凑整反弹' : '错身而过';
    demo.setAttribute('aria-label', `${valueText(incoming.value, incoming.form)}与${valueText(selected.value, selected.form)}相遇后${outcomeText}`);
    $('#rulePrompt').hidden = true;
    ruleCard.classList.add('revealed');
    demo.hidden = false;
    void demo.offsetWidth;
    demo.classList.add('play');
  }

  function renderCollision() {
    const challenge = collisionChallenges[collisionIndex];
    $('#incomingCard').innerHTML = valueMarkup(challenge.incoming.value, challenge.incoming.form);
    $('#collisionProgress').textContent = `第${collisionIndex + 1}组 / ${collisionChallenges.length}`;
    $('#collisionResult').className = 'collision-result';
    $('#collisionResult').innerHTML = '<span>先读来牌，再从手牌中选择。你可以尝试不同答案。</span>';
    $('#handCards').innerHTML = '';
    challenge.hand.forEach(card => {
      const button = document.createElement('button');
      button.innerHTML = valueMarkup(card.value, card.form);
      activate(button, () => evaluateCollision(card, button));
      $('#handCards').appendChild(button);
    });
    resetCollisionDemo();
  }

  function evaluateCollision(card, button) {
    const incoming = collisionChallenges[collisionIndex].incoming;
    $$('#handCards button').forEach(item => item.classList.remove('selected', 'equivalent-hit', 'complement-hit', 'miss'));
    button.classList.add('selected');
    const result = $('#collisionResult');
    let outcome;
    if (card.value === incoming.value) {
      outcome = 'equivalent';
      button.classList.add('equivalent-hit');
      result.className = 'collision-result good';
      result.innerHTML = '<span><b>等值抵消！</b> 两张牌虽然写法不同，但数值一样。</span>';
    } else if (card.value + incoming.value === 100) {
      outcome = 'complement';
      button.classList.add('complement-hit');
      result.className = 'collision-result gold';
      result.innerHTML = `<span><b>凑整反弹！</b> ${incoming.value}/100 ＋ ${card.value}/100 ＝ 1，生成金刚。</span>`;
    } else {
      outcome = 'miss';
      button.classList.add('miss');
      result.className = 'collision-result warn';
      result.innerHTML = '<span>既不一样大，也不能补成1：双方会错身而过。</span>';
    }
    revealCollisionDemo(outcome, incoming, card);
    say(result.textContent);
  }
  activate($('#nextCollision'), () => {
    collisionIndex = (collisionIndex + 1) % collisionChallenges.length;
    renderCollision();
  });
  renderCollision();

  // Page 5: armor removal is the same complement relation read backwards.
  const stripChallenges = [
    { strip: { value: 30, form: 'percent' }, options: [{ value: 60, form: 'percent' }, { value: 70, form: 'decimal' }, { value: 30, form: 'fraction' }] },
    { strip: { value: 25, form: 'fraction' }, options: [{ value: 25, form: 'decimal' }, { value: 75, form: 'percent' }, { value: 80, form: 'fraction' }] },
    { strip: { value: 80, form: 'decimal' }, options: [{ value: 20, form: 'fraction' }, { value: 80, form: 'percent' }, { value: 40, form: 'decimal' }] }
  ];
  let stripIndex = 0;
  let stripAnswered = false;
  let stripCompleted = 0;

  function renderStripChallenge() {
    stripAnswered = false;
    const challenge = stripChallenges[stripIndex];
    $('#stripCard').innerHTML = valueMarkup(challenge.strip.value, challenge.strip.form);
    $('#stripEquationValue').textContent = REPRESENTATIONS[challenge.strip.value].decimal;
    $('#stripUnknown').textContent = '？';
    $('#stripProgress').textContent = `第${stripIndex + 1}题 / ${stripChallenges.length}`;
    $('#stripFeedback').className = 'feedback';
    $('#stripFeedback').textContent = '想一想：谁和这张牌合起来刚好是1？';
    $('#nextStrip').disabled = true;
    $('#nextStrip').textContent = stripIndex === stripChallenges.length - 1 ? '完成训练' : '下一题';
    $('#stripOptions').innerHTML = '';
    challenge.options.forEach(option => {
      const button = document.createElement('button');
      button.innerHTML = valueMarkup(option.value, option.form);
      activate(button, () => answerStrip(option, button));
      $('#stripOptions').appendChild(button);
    });
  }

  function answerStrip(option, button) {
    if (stripAnswered) return;
    const challenge = stripChallenges[stripIndex];
    const correctValue = 100 - challenge.strip.value;
    if (option.value === correctValue) {
      stripAnswered = true;
      stripCompleted = Math.max(stripCompleted, stripIndex + 1);
      button.classList.add('correct');
      $('#stripUnknown').textContent = REPRESENTATIONS[correctValue].decimal;
      $('#stripFeedback').className = 'feedback good';
      $('#stripFeedback').textContent = `正确：${challenge.strip.value}/100 ＋ ${correctValue}/100 ＝ 1，所以剩下${correctValue}/100。`;
      $('#nextStrip').disabled = false;
      if (stripCompleted === stripChallenges.length) {
        $('#readySeal').classList.add('complete');
        $('#readySeal').innerHTML = '训练完成<small>准备进入等值交易战</small>';
      }
    } else {
      button.classList.add('wrong');
      $('#stripFeedback').className = 'feedback warn';
      $('#stripFeedback').textContent = '再想一想：这个数与被削去的数，必须合起来等于1。';
    }
    say($('#stripFeedback').textContent);
  }
  activate($('#nextStrip'), () => {
    if (!stripAnswered) return;
    if (stripIndex === stripChallenges.length - 1) {
      stripIndex = 0;
      stripCompleted = 0;
      $('#readySeal').classList.remove('complete');
      $('#readySeal').innerHTML = '训练中<small>完成三题即可过关</small>';
    } else {
      stripIndex += 1;
    }
    renderStripChallenge();
  });
  renderStripChallenge();

  // Shared annotation controller: resize-safe marks, complete-stroke eraser, touch fallback, and stylus-hover safety.
  const penButton = $('#penBtn');
  const eraserButton = $('#eraserBtn');
  annotation = window.createVitAnnotationController({
    canvas: '#annotationCanvas',
    getPageKey: () => String(pageIndex + 1),
    cursorIndicator: '#toolCursor',
    cursorHotspots: {
      pen: { x: 3, y: 23 },
      eraser: { x: 14, y: 23 }
    },
    penColor: '#d83c34',
    penWidth: 4,
    eraserRadius: 8,
    touchFallback: true,
    initialTool: 'off',
    onToolChange(tool) {
      penButton.classList.toggle('active', tool === 'pen');
      eraserButton.classList.toggle('active', tool === 'eraser');
      penButton.setAttribute('aria-pressed', String(tool === 'pen'));
      eraserButton.setAttribute('aria-pressed', String(tool === 'eraser'));
      say(tool === 'off' ? '批注关闭，可以操作教学页面' : tool === 'pen' ? '画笔开启' : '橡皮开启');
    }
  });

  const palette = window.createVitMovablePaletteController({
    palette: '#annotationPalette',
    handle: '#paletteHandle',
    initialCollapsed: true,
    touchFallback: true,
    onCollapse() {
      annotation.setTool('off');
    },
    onCollapsedChange(collapsed) {
      $('#paletteHandle').setAttribute('aria-label', `${collapsed ? '打开或移动' : '收起或移动'}批注工具`);
    }
  });

  activate(penButton, () => annotation.setTool(annotation.getTool() === 'pen' ? 'off' : 'pen'));
  activate(eraserButton, () => annotation.setTool(annotation.getTool() === 'eraser' ? 'off' : 'eraser'));
  activate($('#clearBtn'), () => {
    annotation.clear();
    say('已清除本页全部标注');
  });
  window.addEventListener('resize', () => annotation.resize());
  document.addEventListener('fullscreenchange', () => requestAnimationFrame(() => annotation.resize()));

  // Small, read-only hooks used by the local verification script.
  window.__equivalenceLesson = {
    get pageIndex() { return pageIndex; },
    get stripCompleted() { return stripCompleted; },
    annotation,
    palette,
    setValue: updateEquivalence
  };
})();
