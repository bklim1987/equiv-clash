
    'use strict';

    const CONFIG = Object.freeze({
      UNIT_CAP: 2,
      CROSS_SEC: { standard: 14, slow: 20 },
      START_SCORE: 500,
      MAX_SCORE: 1000,
      GOLD_POINTS: 100,
      EQUIV_POINTS: 20,
      LANES: 2,
      HAND: 4,
      INPUT_DEBOUNCE_MS: 250,
      ROUND_SEC: 120,
      DRAW_DELAY_MS: 300,
      UNIT_START: 0.035,
      UNIT_END: 0.965,
      MIDLINE: 0.5,
      GOLD_SPEED: 1.5,
      MIN_GAP_UNIT_WIDTHS: 1.06
    });

    const VALUES = Object.freeze([200, 250, 300, 400, 600, 700, 750, 800]);
    const LABELS = Object.freeze({
      200: { fraction: '1/5', decimal: '0.2', percent: '20%' },
      250: { fraction: '1/4', decimal: '0.25', percent: '25%' },
      300: { fraction: '3/10', decimal: '0.3', percent: '30%' },
      400: { fraction: '2/5', decimal: '0.4', percent: '40%' },
      600: { fraction: '3/5', decimal: '0.6', percent: '60%' },
      700: { fraction: '7/10', decimal: '0.7', percent: '70%' },
      750: { fraction: '3/4', decimal: '0.75', percent: '75%' },
      800: { fraction: '4/5', decimal: '0.8', percent: '80%' },
      1000: { fraction: '1', decimal: '1.0', percent: '100%' }
    });
    const FORM_SETS = Object.freeze({
      A: ['decimal', 'fraction'],
      B: ['decimal', 'percent'],
      C: ['fraction', 'percent'],
      D: ['fraction', 'decimal', 'percent']
    });
    const FORM_NAMES = Object.freeze({ fraction: '分数', decimal: '小数', percent: '百分比' });

    const query = new URLSearchParams(location.search);
    const isTournament = query.get('mode') === 'tournament';
    const firstQuery = keys => keys.map(key => query.get(key)?.trim()).find(Boolean);

    /** Hub topic / difficulty 参数 → 游戏内部设置（与锦标赛系统游戏管理约定一致） */
    const TOPIC_TO_FORM = Object.freeze({
      'decimal-fraction': 'A',
      'decimal-percent': 'B',
      'fraction-percent': 'C',
      'mixed': 'D'
    });
    const DIFFICULTY_TO_SPEED = Object.freeze({
      standard14: '14',
      slow20: '20'
    });
    const FORM_DISPLAY = Object.freeze({
      A: '小数 ↔ 分数',
      B: '小数 ↔ 百分比',
      C: '分数 ↔ 百分比',
      D: '综合互换'
    });

    const tournamentMatchId = isTournament ? (query.get('matchId') || '') : '';
    const tournamentTeamB = isTournament ? (query.get('teamB')?.trim() || '') : '';

    const PLAYER_NAMES = Object.freeze({
      A: firstQuery(['teamA', 'playerA', 'playerAName', 'nameA', 'player1', 'player1Name', 'p1']) || '玩家 A',
      B: firstQuery(['teamB', 'playerB', 'playerBName', 'nameB', 'player2', 'player2Name', 'p2']) || '玩家 B'
    });
    const CARD_KEY_HINTS = Object.freeze({
      A: Object.freeze([['1', 'Q'], ['2', 'W'], ['3', 'E'], ['4', 'R']]),
      B: Object.freeze([['7', 'U'], ['8', 'I'], ['9', 'O'], ['0', 'P']])
    });
    const CARD_LANE_KEYS = Object.freeze(Object.fromEntries(
      Object.entries(CARD_KEY_HINTS).flatMap(([player, pairs]) =>
        pairs.flatMap(([topKey, bottomKey], slot) => [
          [topKey.toLowerCase(), [player, slot, 0]],
          [bottomKey.toLowerCase(), [player, slot, 1]]
        ])
      )
    ));
    const settings = { forms: isTournament ? 'D' : 'B', speed: '14', reveal: true };

    let game = null;
    let rafId = 0;
    let audio = null;
    let unitSerial = 0;
    const hintTimers = { A: 0, B: 0 };
    const scoreFeedbackTimers = { A: 0, B: 0 };

    const $ = (selector, root = document) => root.querySelector(selector);
    const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
    const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
    const other = p => p === 'A' ? 'B' : 'A';
    const direction = p => p === 'A' ? 1 : -1;
    const playerStart = p => p === 'A' ? CONFIG.UNIT_START : CONFIG.UNIT_END;
    const nowMs = () => performance.now();

    function shuffle(source) {
      const a = [...source];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    }

    function randomFrom(items) { return items[Math.floor(Math.random() * items.length)]; }
    function formLabel(card) { return card ? LABELS[card.value][card.form] : ''; }
    function formLabelHtml(card) {
      const label = formLabel(card);
      if (!card || card.form !== 'fraction') return label;
      const [numerator, denominator] = label.split('/');
      return `<span class="stacked-fraction"><span class="numerator">${numerator}</span><span class="denominator">${denominator}</span></span>`;
    }
    function pointsFromValue(value) { return Math.round(value / 10); }
    function scoreChangeLabel(score) {
      const delta = score - CONFIG.START_SCORE;
      return `本局 ${delta > 0 ? '+' : delta < 0 ? '−' : '±'}${Math.abs(delta)} 分`;
    }

    function buildDeck() {
      return shuffle(VALUES.flatMap(value => [value, value, value]));
    }

    function newStats() {
      return {
        bounce: 0, cancel: 0, strip: 0,
        interceptSuccess: 0, misses: 0, crossFormHits: 0,
        redealRescue: 0, goldFinish: 0,
        ordinaryBasePoints: 0, goldBasePoints: 0,
        equivalencePoints: 0, pointsLost: 0
      };
    }

    function newPlayer(id) {
      return {
        id,
        score: CONFIG.START_SCORE,
        hand: Array(CONFIG.HAND).fill(null),
        deck: buildDeck(),
        discard: [],
        drawQueue: [],
        redealUsed: false,
        lastInputs: new Map(),
        stats: newStats()
      };
    }

    function drawValue(player) {
      if (player.deck.length === 0) {
        player.deck = shuffle(player.discard);
        player.discard = [];
      }
      const value = player.deck.pop();
      return value;
    }

    function makeCard(value, fromRedeal = false) {
      if (value === undefined) return null;
      return { value, form: randomFrom(FORM_SETS[settings.forms]), fromRedeal };
    }

    function drawCard(player, slot) {
      const value = drawValue(player);
      if (value === undefined) return;
      player.hand[slot] = makeCard(value);
    }

    function responseValuesFor(threat) {
      if (threat.kind === 'gold') return [...VALUES];
      return [...new Set([threat.value, 1000 - threat.value])];
    }

    function threatTimeToBase(threat) {
      const distance = threat.dir > 0
        ? CONFIG.UNIT_END - threat.x
        : threat.x - CONFIG.UNIT_START;
      return distance / (threat.kind === 'gold' ? CONFIG.GOLD_SPEED : 1);
    }

    function mostUrgentThreat(playerId) {
      return activeThreats(playerId)
        .sort((a, b) => threatTimeToBase(a) - threatTimeToBase(b))[0] || null;
    }

    function takeMatchingValue(player, validValues) {
      const valid = new Set(validValues);
      for (const pile of [player.deck, player.discard]) {
        const candidates = pile
          .map((value, index) => valid.has(value) ? index : -1)
          .filter(index => index >= 0);
        if (!candidates.length) continue;
        const index = randomFrom(candidates);
        return pile.splice(index, 1)[0];
      }
      return randomFrom(validValues);
    }

    function redealHand(player, threat) {
      const validValues = responseValuesFor(threat);
      const valid = new Set(validValues);
      const validCards = player.hand.filter(card => card && valid.has(card.value));
      let guaranteedValue;

      if (validCards.length) {
        const keptCard = randomFrom(validCards);
        guaranteedValue = keptCard.value;
        let kept = false;
        for (const card of player.hand) {
          if (!kept && card === keptCard) {
            kept = true;
            continue;
          }
          if (card) player.discard.push(card.value);
        }
      } else {
        for (const card of player.hand) {
          if (card) player.discard.push(card.value);
        }
        guaranteedValue = takeMatchingValue(player, validValues);
      }

      const nextHand = [makeCard(guaranteedValue, true)];
      while (nextHand.length < CONFIG.HAND) nextHand.push(makeCard(drawValue(player), true));
      return shuffle(nextHand);
    }

    function showScreen(id) {
      $$('.screen').forEach(el => el.classList.toggle('active', el.id === id));
    }

    function renderPlayerNames() {
      for (const id of ['A', 'B']) {
        $('#playerName' + id).textContent = PLAYER_NAMES[id];
        $('#resultName' + id).textContent = PLAYER_NAMES[id];
      }
    }

    function initSettings() {
      if (isTournament) {
        const topicKey = query.get('topic') || 'decimal-percent';
        const difficultyKey = query.get('difficulty') || 'standard14';
        settings.forms = TOPIC_TO_FORM[topicKey] || 'B';
        settings.speed = DIFFICULTY_TO_SPEED[difficultyKey] || '14';
        settings.reveal = true;
        $('#modeNote').textContent =
          `锦标赛 · ${FORM_DISPLAY[settings.forms] || settings.forms} · ${settings.speed} 秒 · 明牌`;
        $('.result-actions').style.display = 'none';
      } else {
        $('#modeNote').textContent = '一般模式 · 设置可调整';
      }

      $$('.choice').forEach(btn => {
        const key = btn.dataset.setting;
        const raw = btn.dataset.value;
        const value = key === 'reveal' ? raw === 'true' : raw;
        btn.classList.toggle('selected', settings[key] === value);
        btn.disabled = isTournament;
      });
    }

    function applySetting(e) {
      const btn = e.currentTarget;
      if (btn.disabled) return;
      const key = btn.dataset.setting;
      const value = key === 'reveal' ? btn.dataset.value === 'true' : btn.dataset.value;
      settings[key] = value;
      $$(`.choice[data-setting="${key}"]`).forEach(item => item.classList.toggle('selected', item === btn));
    }

    function setRulesOpen(open) {
      $('#rulesModal').classList.toggle('open', open);
      if (open) $('#rulesCloseBtn').focus();
      else $('#rulesBtn').focus();
    }

    function resetGame() {
      cancelAnimationFrame(rafId);
      $$('.unit, .fx, .equiv-burst', $('#battlefield')).forEach(el => el.remove());
      for (const id of ['A', 'B']) {
        clearTimeout(hintTimers[id]);
        clearTimeout(scoreFeedbackTimers[id]);
        $('#hint' + id).classList.remove('show');
        $('#hint' + id).textContent = '';
        $('#scoreDelta' + id).className = 'live-score-delta';
        $('#scoreDelta' + id).textContent = '';
      }
      $('#startCountdown').classList.add('active');
      $('#countdownNumber').textContent = '3';
      $('#lane0').classList.remove('gold-active');
      $('#lane1').classList.remove('gold-active');
      const start = nowMs();
      game = {
        running: true,
        ended: false,
        tournamentSent: false,
        phase: 'countdown',
        countdownStart: start,
        lastStartCountdown: null,
        lastEndCountdown: null,
        start,
        lastFrame: start,
        remaining: CONFIG.ROUND_SEC,
        players: { A: newPlayer('A'), B: newPlayer('B') },
        units: [],
        liveScores: null,
        scoreCapReached: null,
        passedPairs: new Set()
      };
      for (const p of Object.values(game.players)) {
        for (let i = 0; i < CONFIG.HAND; i++) drawCard(p, i);
      }
      renderAll();
      showScreen('gameScreen');
      ensureAudio();
      rafId = requestAnimationFrame(frame);
    }

    function inputAllowed(player, key) {
      const t = nowMs();
      const previous = player.lastInputs.get(key) ?? -Infinity;
      if (t - previous < CONFIG.INPUT_DEBOUNCE_MS) return false;
      player.lastInputs.set(key, t);
      return true;
    }

    function handleCard(e) {
      e.preventDefault();
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!game?.running || game.phase !== 'playing') return;
      const btn = e.currentTarget;
      const rect = btn.getBoundingClientRect();
      const verticalRatio = (e.clientY - rect.top) / Math.max(1, rect.height);
      const lane = verticalRatio < .4 ? 0 : verticalRatio > .6 ? 1 : null;
      if (lane === null) return;
      playCard(btn.dataset.player, Number(btn.dataset.slot), lane, btn);
    }

    function playCard(playerId, slot, lane, sourceBtn = null) {
      const player = game.players[playerId];
      if (!player.hand[slot] || !inputAllowed(player, `card:${slot}`)) return;

      const threats = activeThreats(playerId, lane);
      const isIntercept = threats.length > 0;
      if (!isIntercept && attackCount(playerId) >= CONFIG.UNIT_CAP) {
        showPlayerHint(playerId, '进攻名额已满');
        playTone('blocked');
        return;
      }

      const card = player.hand[slot];
      player.hand[slot] = null;
      player.discard.push(card.value);
      player.drawQueue.push({ slot, readyAt: nowMs() + CONFIG.DRAW_DELAY_MS });

      if (isIntercept) {
        threats[0].interceptionUsed = true;
      }
      spawnUnit({ owner: playerId, lane, card, kind: isIntercept ? 'intercept' : 'attack' });
      playTone('launch');

      const cardButton = sourceBtn || $(`.card[data-player="${playerId}"][data-slot="${slot}"]`);
      if (cardButton) {
        cardButton.disabled = true;
        showCardToggle(cardButton, lane);
      }
      renderLaneStatusAndMeta(playerId);
      setTimeout(() => renderControls(playerId), 180);
    }

    function handleRedeal(e) {
      e.preventDefault();
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!game?.running || game.phase !== 'playing') return;

      const playerId = e.currentTarget.dataset.player;
      const player = game.players[playerId];
      if (player.redealUsed || !inputAllowed(player, 'redeal')) return;
      if (player.hand.some(card => !card) || player.drawQueue.length) {
        showPlayerHint(playerId, '补牌完成后再重新配牌');
        playTone('blocked');
        return;
      }

      const threat = mostUrgentThreat(playerId);
      if (!threat) {
        showPlayerHint(playerId, '敌人越过中线后才能重新配牌');
        playTone('blocked');
        return;
      }

      player.hand = redealHand(player, threat);
      player.redealUsed = true;
      renderControls(playerId);
      if (settings.reveal) renderOpponentHands();
      const cards = $$(`.card[data-player="${playerId}"]`);
      cards.forEach(card => card.classList.remove('redeal-shuffle'));
      void cards[0]?.offsetWidth;
      cards.forEach(card => {
        card.classList.add('redeal-shuffle');
        setTimeout(() => card.classList.remove('redeal-shuffle'), 620);
      });
      showPlayerHint(playerId, '重新配牌！找出能挡住最前来牌的牌');
      playTone('redeal');
    }

    function activeThreats(playerId, lane = null) {
      return game.units
        .filter(u => u.owner !== playerId && u.crossedMid && !u.interceptionUsed && !u.removed && u.kind !== 'intercept' && (lane === null || u.lane === lane))
        .sort((a, b) => a.crossedAt - b.crossedAt);
    }

    function attackCount(playerId) {
      return game.units.filter(u => !u.removed && u.owner === playerId && u.kind === 'attack').length;
    }

    function showCardToggle(btn, lane) {
      btn.classList.remove('card-toggle-top', 'card-toggle-bottom');
      void btn.offsetWidth;
      btn.classList.add(lane === 0 ? 'card-toggle-top' : 'card-toggle-bottom');
      setTimeout(() => btn.classList.remove('card-toggle-top', 'card-toggle-bottom'), 380);
    }

    function spawnUnit({ owner, lane, card, kind, x = playerStart(owner), born = nowMs() }) {
      const unit = {
        id: `u${++unitSerial}`,
        owner,
        lane,
        value: card.value,
        form: card.form,
        kind,
        x,
        dir: direction(owner),
        born,
        fromRedeal: Boolean(card.fromRedeal),
        strippedGold: false,
        crossedMid: false,
        crossedAt: 0,
        interceptionUsed: false,
        removed: false,
        element: null
      };
      const el = document.createElement('div');
      el.className = `unit ${owner.toLowerCase()} ${kind} ${unit.dir > 0 ? 'dir-right' : 'dir-left'}`;
      el.dataset.unitId = unit.id;
      el.innerHTML = `<span class="dir">${unit.dir > 0 ? '▶' : '◀'}</span><span class="value">${formLabelHtml(card)}</span>`;
      $('#lane' + lane).appendChild(el);
      unit.element = el;
      game.units.push(unit);
      positionUnit(unit);
      return unit;
    }

    function frame(t) {
      if (!game?.running) return;

      if (game.phase === 'countdown') {
        const elapsed = t - game.countdownStart;
        if (elapsed < 3000) {
          const value = 3 - Math.floor(elapsed / 1000);
          if (value !== game.lastStartCountdown) {
            game.lastStartCountdown = value;
            showStartCountdown(value);
          }
          game.lastFrame = t;
          rafId = requestAnimationFrame(frame);
          return;
        }
        game.phase = 'playing';
        game.start = t;
        game.lastFrame = t;
        game.remaining = CONFIG.ROUND_SEC;
        $('#startCountdown').classList.remove('active');
        renderLiveState();
        rafId = requestAnimationFrame(frame);
        return;
      }

      const dt = Math.min(.05, (t - game.lastFrame) / 1000);
      game.lastFrame = t;
      game.remaining = Math.max(0, CONFIG.ROUND_SEC - (t - game.start) / 1000);
      const endCount = Math.ceil(game.remaining);
      if (endCount >= 1 && endCount <= 3 && endCount !== game.lastEndCountdown) {
        game.lastEndCountdown = endCount;
        playEndCountdownTone(endCount);
      }
      processDraws(t);
      moveUnits(dt, t);
      if (!game.scoreCapReached) resolveCollisions(t);
      removeMarkedUnits();
      renderLiveState();
      if (game.scoreCapReached) endGame('率先达到 1000 分');
      else if (game.remaining <= 0) endGame('时间到');
      else rafId = requestAnimationFrame(frame);
    }

    function showStartCountdown(value) {
      const el = $('#countdownNumber');
      el.textContent = value;
      el.classList.remove('pop');
      void el.offsetWidth;
      el.classList.add('pop');
      tone(value === 1 ? 784 : value === 2 ? 622 : 494, .22, 'sine', .065);
    }

    function playEndCountdownTone(value) {
      tone(value === 1 ? 988 : value === 2 ? 784 : 659, .18, 'square', .045);
    }

    function processDraws(t) {
      for (const player of Object.values(game.players)) {
        const ready = player.drawQueue.filter(item => item.readyAt <= t);
        player.drawQueue = player.drawQueue.filter(item => item.readyAt > t);
        if (ready.length) {
          ready.forEach(item => drawCard(player, item.slot));
          renderControls(player.id);
        }
      }
    }

    function moveUnits(dt, t) {
      const span = CONFIG.UNIT_END - CONFIG.UNIT_START;
      const baseSpeed = span / Number(settings.speed);
      for (const unit of game.units) {
        if (unit.removed) continue;
        const multiplier = unit.kind === 'gold' ? CONFIG.GOLD_SPEED : 1;
        unit.x += unit.dir * baseSpeed * multiplier * dt;

        if (unit.kind === 'intercept') {
          const passed = unit.dir > 0 ? unit.x >= CONFIG.MIDLINE : unit.x <= CONFIG.MIDLINE;
          if (passed) {
            unit.x = CONFIG.MIDLINE;
            unit.removed = true;
            game.players[unit.owner].stats.misses++;
            fx(unit.lane, unit.x, 'miss', '迎击落空');
            playTone('miss');
          }
          continue;
        }

        if (!unit.crossedMid) {
          const crossed = unit.dir > 0 ? unit.x >= CONFIG.MIDLINE : unit.x <= CONFIG.MIDLINE;
          if (crossed) {
            unit.crossedMid = true;
            unit.crossedAt = t;
            renderControls(other(unit.owner));
          }
        }

        const reached = unit.dir > 0 ? unit.x >= CONFIG.UNIT_END : unit.x <= CONFIG.UNIT_START;
        if (reached) hitBase(unit);
      }
      enforceSpacing();
      game.units.forEach(positionUnit);
    }

    function enforceSpacing() {
      const fieldWidth = Math.max(1, $('#battlefield').clientWidth);
      const unitWidth = clamp(fieldWidth * .066, 58, 94);
      const minGap = unitWidth * CONFIG.MIN_GAP_UNIT_WIDTHS / fieldWidth;
      for (let lane = 0; lane < CONFIG.LANES; lane++) {
        for (const owner of ['A', 'B']) {
          const list = game.units.filter(u => !u.removed && u.lane === lane && u.owner === owner)
            .sort((a, b) => owner === 'A' ? b.x - a.x : a.x - b.x);
          for (let i = 1; i < list.length; i++) {
            if (owner === 'A') list[i].x = Math.min(list[i].x, list[i - 1].x - minGap);
            else list[i].x = Math.max(list[i].x, list[i - 1].x + minGap);
          }
        }
      }
    }

    function hitBase(unit) {
      const targetId = other(unit.owner);
      const points = unit.kind === 'gold' ? CONFIG.GOLD_POINTS : pointsFromValue(unit.value);
      const source = unit.kind === 'gold' || unit.strippedGold ? 'goldBasePoints' : 'ordinaryBasePoints';
      const shifted = shiftScore(unit.owner, points, source);
      unit.removed = true;
      if (!shifted) return;
      const targetX = targetId === 'A' ? .03 : .97;
      fx(unit.lane, targetX, 'loss', `−${shifted} 分`);
      const base = $('#base' + targetId);
      base.classList.remove('hit');
      void base.offsetWidth;
      base.classList.add('hit');
      playTone('loss');
    }

    function shiftScore(gainingId, requestedPoints, source) {
      if (game.scoreCapReached) return 0;
      const gaining = game.players[gainingId];
      const losing = game.players[other(gainingId)];
      const shifted = Math.min(requestedPoints, CONFIG.MAX_SCORE - gaining.score, losing.score);
      gaining.score += shifted;
      losing.score -= shifted;
      if (shifted && source) {
        gaining.stats[source] += shifted;
        losing.stats.pointsLost += shifted;
      }
      if (gaining.score >= CONFIG.MAX_SCORE) game.scoreCapReached = gainingId;
      return shifted;
    }

    function resolveCollisions(t) {
      const fieldWidth = Math.max(1, $('#battlefield').clientWidth);
      const threshold = clamp(fieldWidth * .066, 58, 94) * .84 / fieldWidth;
      for (let lane = 0; lane < CONFIG.LANES; lane++) {
        if (game.scoreCapReached) break;
        const left = game.units.filter(u => !u.removed && u.lane === lane && u.dir > 0);
        const right = game.units.filter(u => !u.removed && u.lane === lane && u.dir < 0);
        for (const a of left) {
          if (game.scoreCapReached) break;
          for (const b of right) {
            if (game.scoreCapReached) break;
            if (a.removed || b.removed) continue;
            const key = [a.id, b.id].sort().join('|');
            if (Math.abs(a.x - b.x) > threshold) continue;
            if (game.passedPairs.has(key)) continue;
            if (!resolvePair(a, b, t)) game.passedPairs.add(key);
          }
        }
      }
    }

    function resolvePair(a, b, t) {
      const x = (a.x + b.x) / 2;
      const lane = a.lane;
      const hasGold = a.kind === 'gold' || b.kind === 'gold';
      const bothGold = a.kind === 'gold' && b.kind === 'gold';

      if (!hasGold && a.value + b.value === 1000) {
        const later = a.born > b.born ? a : b;
        const earlier = later === a ? b : a;
        recordGoldFinishes(a, b);
        a.removed = true;
        b.removed = true;
        game.players[later.owner].stats.bounce++;
        recordSuccessfulHit(a, b, later, earlier);
        fx(lane, x, 'gold', '1.0 金刚！');
        playTone('gold');
        spawnGold(later.owner, lane, x, t + .01);
        return true;
      }

      if (bothGold) {
        a.removed = true;
        b.removed = true;
        fx(lane, x, 'gold', '金刚互相抵消！');
        playTone('goldClash');
        return true;
      }

      if (!hasGold && a.value === b.value) {
        const later = a.born > b.born ? a : b;
        const earlier = later === a ? b : a;
        recordGoldFinishes(a, b);
        equivalenceFx(a, b, lane, x);
        a.removed = true;
        b.removed = true;
        const points = shiftScore(later.owner, CONFIG.EQUIV_POINTS, 'equivalencePoints');
        const player = game.players[later.owner];
        player.stats.cancel++;
        recordSuccessfulHit(a, b, later, earlier);
        showPlayerHint(later.owner, points ? `等值！+${points} 分` : '等值！已到 1000 分');
        playTone('gain');
        return true;
      }

      if (hasGold && !(a.kind === 'gold' && b.kind === 'gold')) {
        const gold = a.kind === 'gold' ? a : b;
        const normal = gold === a ? b : a;
        normal.removed = true;
        gold.kind = 'attack';
        gold.strippedGold = true;
        gold.value = 1000 - normal.value;
        gold.form = randomFrom(FORM_SETS[settings.forms]);
        gold.element.classList.remove('gold');
        gold.element.classList.add(gold.owner.toLowerCase());
        gold.element.innerHTML = `<span class="dir">${gold.dir > 0 ? '▶' : '◀'}</span><span class="value">${formLabelHtml({ value: gold.value, form: gold.form })}</span>`;
        const defenderStats = game.players[normal.owner].stats;
        defenderStats.strip++;
        if (normal.kind === 'intercept') recordInterceptSuccess(normal);
        fx(lane, x, 'gold', `削甲 → ${LABELS[gold.value][gold.form]}`);
        playTone('strip');
        return true;
      }

      return false;
    }

    function equivalenceFx(a, b, lane, x) {
      const laneEl = $('#lane' + lane);
      const laneWidth = Math.max(1, laneEl.clientWidth);
      [a, b].forEach((unit, index) => {
        if (!unit.element) return;
        const ghost = unit.element.cloneNode(true);
        ghost.removeAttribute('data-unit-id');
        ghost.classList.add('equiv-ghost');
        ghost.style.left = `${unit.x * 100}%`;
        ghost.style.setProperty('--equiv-shift', `${(x - unit.x) * laneWidth}px`);
        ghost.style.setProperty('--equiv-spin', index === 0 ? '-16deg' : '16deg');
        laneEl.appendChild(ghost);
        setTimeout(() => ghost.remove(), 780);
      });

      const burst = document.createElement('div');
      burst.className = 'equiv-burst';
      burst.style.left = `${x * 100}%`;
      burst.style.top = lane === 0 ? '25%' : '75%';
      const vectors = [
        [0, -72], [46, -48], [72, 0], [46, 48],
        [0, 72], [-46, 48], [-72, 0], [-46, -48]
      ];
      burst.innerHTML = `
        <span class="equiv-ring"></span>
        <span class="equiv-mark">=</span>
        <span class="equiv-label">等值！</span>
        ${vectors.map(([px, py]) => `<span class="equiv-particle" style="--particle-x:${px}px;--particle-y:${py}px"></span>`).join('')}
      `;
      $('#battlefield').appendChild(burst);
      setTimeout(() => burst.remove(), 960);
    }

    function recordGoldFinishes(a, b) {
      if (a.strippedGold) game.players[b.owner].stats.goldFinish++;
      if (b.strippedGold) game.players[a.owner].stats.goldFinish++;
    }

    function recordInterceptSuccess(unit) {
      const stats = game.players[unit.owner].stats;
      stats.interceptSuccess++;
      if (unit.fromRedeal && stats.redealRescue === 0) stats.redealRescue = 1;
    }

    function recordSuccessfulHit(a, b, later, earlier) {
      const playerStats = game.players[later.owner].stats;
      [a, b].filter(unit => unit.kind === 'intercept').forEach(recordInterceptSuccess);
      if (a.form !== b.form) playerStats.crossFormHits++;
    }

    function spawnGold(owner, lane, x, born) {
      const unit = spawnUnit({ owner, lane, card: { value: 1000, form: 'decimal' }, kind: 'gold', x, born });
      unit.element.classList.remove(owner.toLowerCase());
      unit.element.classList.add('gold');
      unit.form = 'gold';
      unit.crossedMid = owner === 'A' ? x >= CONFIG.MIDLINE : x <= CONFIG.MIDLINE;
      if (unit.crossedMid) unit.crossedAt = nowMs();
      return unit;
    }

    function positionUnit(unit) {
      if (!unit.element || unit.removed) return;
      unit.element.style.left = `${unit.x * 100}%`;
    }

    function removeMarkedUnits() {
      const removedIds = new Set(game.units.filter(u => u.removed).map(u => u.id));
      game.units.filter(u => u.removed).forEach(u => u.element?.remove());
      game.units = game.units.filter(u => !u.removed);
      if (removedIds.size) {
        for (const key of [...game.passedPairs]) {
          if (key.split('|').some(id => removedIds.has(id))) game.passedPairs.delete(key);
        }
        renderControls('A');
        renderControls('B');
      }
    }

    function fx(lane, x, type, text) {
      const el = document.createElement('div');
      el.className = `fx ${type}`;
      el.textContent = text;
      el.style.left = `${x * 100}%`;
      el.style.top = lane === 0 ? '27%' : '77%';
      $('#battlefield').appendChild(el);
      setTimeout(() => el.remove(), 900);
    }

    function renderAll() {
      $('#opponentStrip').classList.toggle('hidden', !settings.reveal);
      renderLiveState();
      renderControls('A');
      renderControls('B');
    }

    function renderLiveState() {
      renderScoreTug();
      const seconds = Math.ceil(Math.min(CONFIG.ROUND_SEC, game.remaining));
      $('#timer').textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
      $('#timer').classList.toggle('urgent', seconds <= 10);
      for (let lane = 0; lane < CONFIG.LANES; lane++) {
        $('#lane' + lane).classList.toggle('gold-active', game.units.some(u => u.lane === lane && u.kind === 'gold'));
      }
      if (settings.reveal) renderOpponentHands();
    }

    function renderScoreTug() {
      const scores = { A: game.players.A.score, B: game.players.B.score };
      const previous = game.liveScores;
      const leader = scores.A === scores.B ? 'tie' : scores.A > scores.B ? 'A' : 'B';
      const scoreChanged = !previous || previous.A !== scores.A;

      if (scoreChanged) {
        $('#liveScoreA').textContent = scores.A;
        $('#liveScoreB').textContent = scores.B;
        $('#tugFillA').style.width = `${scores.A / 10}%`;
        $('#tugFillB').style.width = `${scores.B / 10}%`;
        $('#tugMarker').style.left = `${scores.A / 10}%`;
        $('#scoreTug').setAttribute(
          'aria-label',
          `实时分数：${PLAYER_NAMES.A} ${scores.A} 分，${PLAYER_NAMES.B} ${scores.B} 分，${leader === 'tie' ? '双方持平' : `${PLAYER_NAMES[leader]}领先 ${Math.abs(scores.A - scores.B)} 分`}`
        );

        if (previous) {
          showScoreDelta('A', scores.A - previous.A);
          showScoreDelta('B', scores.B - previous.B);
        }

        for (const id of ['A', 'B']) {
          const el = $('#liveScore' + id);
          el.classList.remove('pop');
          void el.offsetWidth;
          el.classList.add('pop');
        }
        game.liveScores = scores;
      }

    }

    function showScoreDelta(playerId, delta) {
      if (!delta) return;
      const el = $('#scoreDelta' + playerId);
      el.textContent = delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`;
      el.className = `live-score-delta ${delta > 0 ? 'positive' : 'negative'}`;
      void el.offsetWidth;
      el.classList.add('show');
      clearTimeout(scoreFeedbackTimers[playerId]);
      scoreFeedbackTimers[playerId] = setTimeout(() => {
        el.className = 'live-score-delta';
      }, 820);
    }

    function renderControls(playerId) {
      if (!game) return;
      const player = game.players[playerId];
      $$(`.card[data-player="${playerId}"]`).forEach(btn => {
        const slot = Number(btn.dataset.slot);
        const card = player.hand[slot];
        const [topKey, bottomKey] = CARD_KEY_HINTS[playerId][slot];
        btn.classList.toggle('empty', !card);
        btn.disabled = !card;
        btn.innerHTML = card
          ? `<span class="card-zone-label top" aria-hidden="true">${topKey}</span><span class="card-value">${formLabelHtml(card)}</span><span class="card-zone-label bottom" aria-hidden="true">${bottomKey}</span>`
          : '';
        if (card) btn.setAttribute('aria-label', `${formLabel(card)} ${FORM_NAMES[card.form]}，点击上方发射到轨道 1，点击下方发射到轨道 2`);
        else btn.removeAttribute('aria-label');
      });

      renderLaneStatusAndMeta(playerId);
    }

    function renderLaneStatusAndMeta(playerId) {
      const player = game.players[playerId];
      const attacks = attackCount(playerId);
      $$(`.lane-status[data-player="${playerId}"]`).forEach(status => {
        const laneIndex = Number(status.dataset.lane);
        const laneThreats = activeThreats(playerId, laneIndex);
        const canUse = laneThreats.length > 0 || attacks < CONFIG.UNIT_CAP;
        status.classList.toggle('intercept-ready', laneThreats.length > 0);
        status.classList.toggle('blocked', !canUse);
        status.classList.toggle('can-fire', laneThreats.length === 0 && canUse);
        const laneNumber = laneIndex + 1;
        const stateText = laneThreats.length
          ? `仅可迎击 ×${laneThreats.length}`
          : canUse ? '可出击' : '进攻已满';
        $('.lane-status-text', status).textContent = stateText;
        status.setAttribute('aria-label', `轨道 ${laneNumber}：${stateText}`);
      });

      const slotEl = $('#slots' + playerId);
      const open = Math.max(0, CONFIG.UNIT_CAP - attacks);
      $('.slots-dots', slotEl).textContent = `${'●'.repeat(open)}${'○'.repeat(attacks)}`;
      slotEl.classList.toggle('full', open === 0);

      const redealButton = $(`.redeal-button[data-player="${playerId}"]`);
      const redealLabel = $('.redeal-label', redealButton);
      const hasThreat = Boolean(mostUrgentThreat(playerId));
      const handReady = player.hand.every(Boolean) && player.drawQueue.length === 0;
      const canRedeal = game.running && game.phase === 'playing' && !player.redealUsed && hasThreat && handReady;
      redealButton.disabled = !canRedeal;
      redealButton.classList.toggle('ready', canRedeal);
      redealButton.classList.toggle('used', player.redealUsed);
      redealLabel.textContent = player.redealUsed ? '配牌已用' : '重新配牌 ×1';
      redealButton.setAttribute(
        'aria-label',
        player.redealUsed
          ? '本局重新配牌机会已使用'
          : hasThreat
            ? '重新配牌一次，保证至少一张牌能应对最先撞家的敌人'
            : '重新配牌一次，敌人越过中线后可用'
      );

      const remainingByValue = new Map(VALUES.map(value => [value, 0]));
      player.deck.forEach(value => remainingByValue.set(value, remainingByValue.get(value) + 1));
      const deckCells = VALUES.map(value => {
        const count = remainingByValue.get(value);
        return `<span class="deck-count-cell${count === 0 ? ' empty' : ''}" aria-label="${LABELS[value].decimal} 剩余 ${count} 张">${count}</span>`;
      });
      const deckCounts = $('#deckCounts' + playerId);
      $('.deck-counts-first', deckCounts).innerHTML = deckCells.slice(0, 4).join('');
      $('.deck-counts-last', deckCounts).innerHTML = deckCells.slice(4).join('');
    }

    function renderOpponentHands() {
      const configs = [
        { el: $('#opponentForA'), label: 'B 的手牌', player: game.players.B },
        { el: $('#opponentForB'), label: 'A 的手牌', player: game.players.A }
      ];
      for (const item of configs) {
        item.el.innerHTML = `<span class="mini-label">${item.label}</span>` + item.player.hand.map(card => `<span class="mini-card">${formLabelHtml(card)}</span>`).join('');
      }
    }

    function endGame(reason) {
      if (!game || game.ended) return;
      game.running = false;
      game.ended = true;
      cancelAnimationFrame(rafId);
      $('#startCountdown').classList.remove('active');
      const scoreA = game.players.A.score;
      const scoreB = game.players.B.score;
      const winner = scoreA === scoreB ? null : scoreA > scoreB ? 'A' : 'B';
      renderResultTitle(winner);
      $('#resultReason').textContent = `${reason} · 双方分数合计 1000`;
      $('#scoreA').textContent = scoreA;
      $('#scoreB').textContent = scoreB;
      $('#scoreChangeA').textContent = scoreChangeLabel(scoreA);
      $('#scoreChangeB').textContent = scoreChangeLabel(scoreB);
      renderMetrics('A');
      renderMetrics('B');
      showScreen('resultScreen');
      playTone(winner ? 'win' : 'gain');

      if (isTournament && !game.tournamentSent) {
        game.tournamentSent = true;
        const winner = scoreA > scoreB ? 'A' : scoreB > scoreA ? 'B' : 'draw';
        window.parent.postMessage({
          type: 'tournamentMatchEnd',
          matchId: tournamentMatchId,
          scoreA,
          scoreB: tournamentTeamB ? scoreB : 0,
          winner,
          extra: {
            topic: query.get('topic') || null,
            difficulty: query.get('difficulty') || null
          }
        }, '*');
      }
    }

    function renderResultTitle(winner) {
      const title = $('#resultTitle');
      const text = winner ? `${PLAYER_NAMES[winner]} 获胜` : '平手';
      const punct = document.createElement('span');
      punct.className = 'result-title-punct';
      punct.setAttribute('aria-hidden', 'true');
      punct.textContent = '!';
      title.replaceChildren(document.createTextNode(text), punct);
      title.setAttribute('aria-label', `${text}！`);
    }

    function renderMetrics(playerId) {
      const m = game.players[playerId].stats;
      const ledgerItems = [
        [m.ordinaryBasePoints, '普通牌攻入', 'gain'],
        [m.goldBasePoints, '金刚攻势', 'gain'],
        [m.equivalencePoints, '等值奖励', 'gain'],
        [m.pointsLost, '本局失分', 'loss']
      ];
      $('#ledger' + playerId).innerHTML = ledgerItems.map(([value, label, tone]) => {
        const sign = tone === 'loss' ? '−' : '+';
        return `<div class="ledger-item ${tone}"><strong>${sign}${value}</strong><span>${label}</span></div>`;
      }).join('');

      const items = [
        [m.bounce, '凑整反弹'],
        [m.cancel, '等值抵消'],
        [m.strip, '削甲成功'],
        [m.interceptSuccess, '迎击成功'],
        [m.misses, '迎击落空'],
        [m.crossFormHits, '跨形态命中'],
        [m.redealRescue, '重配救援'],
        [m.goldFinish, '金刚终结']
      ];
      $('#metrics' + playerId).innerHTML = items.map(([value, label]) => `<div class="metric"><strong>${value}</strong><span>${label}</span></div>`).join('');
    }

    function showPlayerHint(playerId, text) {
      const el = $('#hint' + playerId);
      el.textContent = text;
      el.classList.remove('show');
      void el.offsetWidth;
      el.classList.add('show');
      clearTimeout(hintTimers[playerId]);
      hintTimers[playerId] = setTimeout(() => el.classList.remove('show'), 1200);
    }

    function ensureAudio() {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
    }

    function tone(freq, duration, type = 'sine', gain = .045, delay = 0, endFreq = null) {
      if (!audio) return;
      const start = audio.currentTime + delay;
      const osc = audio.createOscillator();
      const amp = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);
      amp.gain.setValueAtTime(.001, start);
      amp.gain.exponentialRampToValueAtTime(gain, start + .015);
      amp.gain.exponentialRampToValueAtTime(.001, start + duration);
      osc.connect(amp).connect(audio.destination);
      osc.start(start);
      osc.stop(start + duration + .02);
    }

    function playTone(kind) {
      ensureAudio();
      if (kind === 'gold') { tone(523, .16, 'sine', .06); tone(784, .16, 'sine', .06, .12); tone(1046, .22, 'sine', .06, .24); }
      else if (kind === 'goldClash') { tone(880, .15, 'triangle', .05, 0, 520); tone(660, .18, 'triangle', .045, .08, 260); }
      else if (kind === 'gain') { tone(180, .12, 'square', .025); tone(420, .22, 'sine', .04, .08, 650); }
      else if (kind === 'strip') { tone(1100, .22, 'sawtooth', .035, 0, 170); }
      else if (kind === 'loss') { tone(140, .22, 'sawtooth', .04, 0, 70); }
      else if (kind === 'miss') { tone(120, .12, 'square', .025); }
      else if (kind === 'blocked') { tone(95, .08, 'square', .02); }
      else if (kind === 'launch') { tone(240, .07, 'triangle', .025, 0, 410); }
      else if (kind === 'redeal') { tone(330, .08, 'triangle', .035); tone(440, .09, 'triangle', .04, .08); tone(660, .14, 'sine', .045, .16); }
      else if (kind === 'select') { tone(480, .045, 'sine', .018); }
      else if (kind === 'win') { tone(392, .18, 'sine', .05); tone(523, .18, 'sine', .05, .15); tone(659, .3, 'sine', .05, .3); }
    }

    function handleKeyboard(e) {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      const key = e.key.toLowerCase();

      if ($('#rulesModal').classList.contains('open')) {
        if (key === 'escape') setRulesOpen(false);
        return;
      }

      if (key === 'h' && game?.running && game.phase === 'playing' && !isTournament) {
        e.preventDefault();
        settings.reveal = !settings.reveal;
        $('#opponentStrip').classList.toggle('hidden', !settings.reveal);
        if (settings.reveal) renderOpponentHands();
        showPlayerHint('A', settings.reveal ? '明牌已开启' : '暗牌已开启');
        showPlayerHint('B', settings.reveal ? '明牌已开启' : '暗牌已开启');
        playTone('select');
        return;
      }

      if (!game?.running || game.phase !== 'playing') return;
      if (CARD_LANE_KEYS[key]) {
        e.preventDefault();
        const [player, slot, lane] = CARD_LANE_KEYS[key];
        playCard(player, slot, lane);
      }
    }

    $$('.choice').forEach(btn => btn.addEventListener('click', applySetting));
    $$('.card').forEach(btn => btn.addEventListener('pointerdown', handleCard));
    $$('.redeal-button').forEach(btn => btn.addEventListener('pointerdown', handleRedeal));
    $('#startBtn').addEventListener('click', resetGame);
    $('#rematchBtn').addEventListener('click', resetGame);
    $('#settingsBtn').addEventListener('click', () => { showScreen('setupScreen'); initSettings(); });
    $('#rulesBtn').addEventListener('click', () => setRulesOpen(true));
    $('#rulesCloseBtn').addEventListener('click', () => setRulesOpen(false));
    $('#rulesModal').addEventListener('click', e => { if (e.target === e.currentTarget) setRulesOpen(false); });
    document.addEventListener('contextmenu', e => e.preventDefault(), { capture: true });
    document.addEventListener('keydown', handleKeyboard);
    window.addEventListener('resize', () => game?.units.forEach(positionUnit));
    renderPlayerNames();
    initSettings();
    if (isTournament) {
      resetGame();
      document.documentElement.classList.remove('tournament-launch');
    }
