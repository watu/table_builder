/* UI controller: renders state, drives AI turns, handles input, persists progress. */
(function () {
  'use strict';

  const E = window.Euchre;
  const $ = (id) => document.getElementById(id);

  const SPEED = {
    slow:   { ai: 1400, trick: 2000, msg: 2200 },
    normal: { ai: 850,  trick: 1300, msg: 1600 },
    fast:   { ai: 400,  trick: 700,  msg: 1000 },
  };

  let state = null;              // engine state
  let settings = Storage.loadSettings();
  let stats = Storage.loadStats();
  let timer = null;              // pending AI/flow timeout
  let flowToken = 0;             // invalidates stale timeouts
  let handStatsCounted = false;  // guard: count each hand once
  let discardMode = false;       // human dealer choosing a discard

  /* ---------------- helpers ---------------- */

  // Game flow is strictly sequential: only one step is ever pending. Clear any
  // prior timer so a stale step can't fire alongside the new one.
  function delay(ms, fn) {
    if (timer) { clearTimeout(timer); timer = null; }
    const token = flowToken;
    timer = setTimeout(() => { if (token === flowToken) { timer = null; fn(); } }, ms);
  }

  function cancelFlow() {
    flowToken++;
    if (timer) { clearTimeout(timer); timer = null; }
  }

  function speed() { return SPEED[settings.animSpeed] || SPEED.normal; }

  function save() {
    if (state && !state.gameOver) Storage.saveGame(state);
    else Storage.clearGame();
  }

  function teamName(team) { return team === 0 ? 'Us' : 'Them'; }
  function playerName(p) { return state.names[p]; }

  /* ---------------- screens ---------------- */

  const screens = ['menu', 'game', 'settings', 'stats', 'help'];
  let backTarget = 'menu';

  function showScreen(name) {
    for (const s of screens) $('screen-' + s).classList.toggle('hidden', s !== name);
    if (name === 'stats') renderStats();
    if (name === 'settings') renderSettings();
    if (name === 'menu') {
      $('btn-resume').classList.toggle('hidden', !Storage.loadGame());
    }
  }

  /* ---------------- card DOM ---------------- */

  function cardEl(card, opts) {
    opts = opts || {};
    const el = document.createElement('div');
    el.className = 'card' + (E.isRed(card.suit) ? ' red' : '');
    const ch = E.SUIT_CHAR[card.suit];
    el.innerHTML =
      '<span class="corner tl"><b>' + card.rank + '</b><i>' + ch + '</i></span>' +
      '<span class="pip">' + ch + '</span>' +
      '<span class="corner br"><b>' + card.rank + '</b><i>' + ch + '</i></span>';
    if (opts.small) el.classList.add('small');
    return el;
  }

  function backEl() {
    const el = document.createElement('div');
    el.className = 'card back';
    return el;
  }

  /* ---------------- rendering ---------------- */

  function render() {
    if (!state) return;
    // HUD
    $('score-us').textContent = state.score[0];
    $('score-them').textContent = state.score[1];
    $('tricks-us').textContent = state.tricksWon[0];
    $('tricks-them').textContent = state.tricksWon[1];

    const trumpBox = $('hud-trump');
    if (state.trump) {
      trumpBox.classList.remove('hidden');
      const ts = $('trump-suit');
      ts.textContent = E.SUIT_CHAR[state.trump];
      ts.classList.toggle('red', E.isRed(state.trump));
      $('trump-caller').textContent = playerName(state.maker) + (state.alone ? ' · alone' : '');
    } else {
      trumpBox.classList.add('hidden');
    }

    // Dealer chips
    for (let p = 0; p < 4; p++) {
      $('dealer-' + p).classList.toggle('hidden', state.dealer !== p);
    }

    // Opponent card backs + active glow + sitting out
    for (let p = 1; p < 4; p++) {
      const box = $('back-' + p);
      box.innerHTML = '';
      const n = state.hands[p].length;
      for (let i = 0; i < n; i++) box.appendChild(backEl());
      const seat = $('seat-' + p);
      seat.classList.toggle('sitting-out', state.sittingOut === p);
      seat.classList.toggle('active', isActingPlayer(p));
    }
    $('seat-0').classList.toggle('sitting-out', state.sittingOut === 0);
    $('seat-0').classList.toggle('active', isActingPlayer(0));

    // Kitty / upcard
    const kitty = $('kitty');
    const slot = $('upcard-slot');
    slot.innerHTML = '';
    if (state.phase === 'bid1' && state.upcard) {
      kitty.classList.remove('hidden');
      slot.appendChild(cardEl(state.upcard));
    } else if (state.phase === 'bid2' && state.upcard) {
      kitty.classList.remove('hidden');
      const down = backEl();
      down.classList.add('turned-down');
      slot.appendChild(down);
    } else {
      kitty.classList.add('hidden');
    }

    // Trick area
    for (let p = 0; p < 4; p++) $('played-' + p).innerHTML = '';
    for (const t of state.trick) {
      $('played-' + t.player).appendChild(cardEl(t.card));
    }

    renderHand();
    renderBidPanel();
  }

  function isActingPlayer(p) {
    if (!state) return false;
    if (state.phase === 'bid1' || state.phase === 'bid2') return state.bidTurn === p;
    if (state.phase === 'play' || state.phase === 'discard') return state.turn === p;
    return false;
  }

  function renderHand() {
    const handBox = $('hand');
    handBox.innerHTML = '';
    const hint = $('hand-hint');
    hint.classList.add('hidden');

    const hand = E.sortHand(state.hands[0], state.trump);
    const myTurnToPlay = state.phase === 'play' && state.turn === 0 && state.sittingOut !== 0;
    const legal = myTurnToPlay ? E.legalPlays(state.hands[0], state.trick, state.trump) : [];

    if (discardMode) {
      hint.textContent = 'Tap a card to discard';
      hint.classList.remove('hidden');
    } else if (myTurnToPlay) {
      hint.textContent = 'Your turn';
      hint.classList.remove('hidden');
    }

    hand.forEach((card) => {
      const el = cardEl(card);
      if (discardMode) {
        el.classList.add('playable');
        el.addEventListener('click', () => onHumanDiscard(card));
      } else if (myTurnToPlay) {
        const ok = legal.some((c) => E.sameCard(c, card));
        el.classList.toggle('playable', ok);
        el.classList.toggle('disabled', !ok);
        if (ok) el.addEventListener('click', () => onHumanPlay(card));
      }
      handBox.appendChild(el);
    });

    if (state.sittingOut === 0) {
      hint.textContent = 'You are sitting out — ' + playerName(2) + ' is going alone';
      hint.classList.remove('hidden');
    }
  }

  /* ---------------- bubbles & messages ---------------- */

  function bubble(player, text, sticky) {
    const el = $('bubble-' + player);
    el.textContent = text;
    el.classList.remove('hidden');
    if (!sticky) {
      const token = flowToken;
      setTimeout(() => { if (token === flowToken) el.classList.add('hidden'); }, speed().msg);
    }
  }

  function clearBubbles() {
    for (let p = 0; p < 4; p++) $('bubble-' + p).classList.add('hidden');
  }

  function tableMsg(text, ms) {
    const el = $('table-msg');
    el.textContent = text;
    el.classList.remove('hidden');
    if (ms) {
      const token = flowToken;
      setTimeout(() => { if (token === flowToken) el.classList.add('hidden'); }, ms);
    }
  }

  function hideTableMsg() { $('table-msg').classList.add('hidden'); }

  /* ---------------- bid panel ---------------- */

  function renderBidPanel() {
    const panel = $('bid-panel');
    const humanBidding = (state.phase === 'bid1' || state.phase === 'bid2') && state.bidTurn === 0;
    panel.classList.toggle('hidden', !humanBidding);
    if (!humanBidding) return;

    const isDealer = state.dealer === 0;
    const stuck = state.phase === 'bid2' && isDealer && settings.stickTheDealer && state.passes === 3;
    const aloneRow = $('alone-row');
    aloneRow.classList.toggle('hidden', settings.allowAlone === false);
    $('alone-check').checked = false;

    if (state.phase === 'bid1') {
      $('bid-title').textContent = isDealer
        ? 'Pick up the ' + state.upcard.rank + E.SUIT_CHAR[state.upcard.suit] + '?'
        : 'Order up ' + E.SUIT_NAME[state.upcard.suit].toLowerCase() + '?';
      $('bid-suits').classList.add('hidden');
      $('btn-bid-call').textContent = isDealer ? 'Pick It Up' : 'Order It Up';
      $('btn-bid-pass').classList.remove('hidden');
    } else {
      $('bid-title').textContent = stuck ? 'You are stuck — name trump' : 'Name trump?';
      const row = $('bid-suits');
      row.classList.remove('hidden');
      row.innerHTML = '';
      let firstAvailable = null;
      for (const suit of E.SUITS) {
        const b = document.createElement('button');
        b.className = 'suit-btn' + (E.isRed(suit) ? ' red' : '');
        b.textContent = E.SUIT_CHAR[suit];
        b.dataset.suit = suit;
        if (suit === state.upcard.suit) {
          b.disabled = true;
        } else {
          if (!firstAvailable) firstAvailable = suit;
          b.addEventListener('click', () => {
            row.querySelectorAll('.suit-btn').forEach((x) => x.classList.remove('selected'));
            b.classList.add('selected');
            row.dataset.selected = suit;
          });
        }
        row.appendChild(b);
      }
      row.dataset.selected = '';
      $('btn-bid-call').textContent = 'Call It';
      $('btn-bid-pass').classList.toggle('hidden', stuck);
    }
  }

  function onBidPass() {
    if (!(state.phase === 'bid1' || state.phase === 'bid2') || state.bidTurn !== 0) return;
    bubble(0, 'Pass');
    const result = E.bidPass(state, 0);
    afterBidStep(result);
  }

  function onBidCall() {
    if (!(state.phase === 'bid1' || state.phase === 'bid2') || state.bidTurn !== 0) return;
    const alone = settings.allowAlone !== false && $('alone-check').checked;
    if (state.phase === 'bid1') {
      bubble(0, (state.dealer === 0 ? 'Pick it up' : 'Order it up') + (alone ? ' — alone!' : ''));
      const r = E.bidOrderUp(state, 0, alone);
      announceTrump();
      afterTrumpNamed(r);
    } else {
      const suit = $('bid-suits').dataset.selected;
      if (!suit) { tableMsg('Choose a suit first', 900); return; }
      bubble(0, E.SUIT_NAME[suit] + (alone ? ' — alone!' : ''));
      const r = E.bidCallSuit(state, 0, suit, alone);
      announceTrump();
      afterTrumpNamed(r);
    }
  }

  function announceTrump() {
    const who = playerName(state.maker);
    const msg = E.SUIT_NAME[state.trump] + ' is trump — ' + (state.maker === 0 ? 'you' : who) +
      (state.alone ? ' (going alone)' : '');
    tableMsg(msg, speed().msg + 500);
  }

  function afterTrumpNamed(result) {
    save();
    render();
    if (result === 'discard') {
      if (state.dealer === 0) {
        discardMode = true;
        renderHand();
      } else {
        delay(speed().ai, () => {
          const drop = E.chooseDiscard(state.hands[state.dealer], state.trump);
          E.dealerDiscard(state, drop);
          save();
          render();
          delay(speed().ai, step);
        });
      }
    } else {
      delay(speed().ai, step);
    }
  }

  function onHumanDiscard(card) {
    if (!discardMode) return;
    discardMode = false;
    E.dealerDiscard(state, card);
    save();
    render();
    delay(speed().ai, step);
  }

  function afterBidStep(result) {
    save();
    render();
    if (result === 'round2') {
      tableMsg('Everyone passed — pick a suit or pass again', speed().msg);
      delay(speed().ai, step);
    } else if (result === 'redeal') {
      tableMsg('Everyone passed — throwing the hand in', speed().msg);
      delay(speed().msg, () => {
        E.redeal(state);
        save();
        startHandUI();
      });
    } else {
      delay(speed().ai, step);
    }
  }

  /* ---------------- game flow ---------------- */

  function startNewGame() {
    cancelFlow();
    settings = Storage.loadSettings();
    state = E.newGame(settings);
    handStatsCounted = false;
    discardMode = false;
    E.deal(state);
    save();
    showScreen('game');
    startHandUI();
  }

  function resumeGame() {
    const saved = Storage.loadGame();
    if (!saved) return;
    cancelFlow();
    state = saved;
    settings = Object.assign({}, Storage.loadSettings(), state.settings);
    state.settings = settings;
    handStatsCounted = false;
    discardMode = state.phase === 'discard' && state.dealer === 0;
    showScreen('game');
    clearBubbles();
    hideTableMsg();
    render();
    delay(600, step);
  }

  function startHandUI() {
    clearBubbles();
    hideTableMsg();
    discardMode = false;
    handStatsCounted = false;
    render();
    tableMsg(playerName(state.dealer) + (state.dealer === 0 ? ' deal' : ' deals'), speed().msg);
    delay(speed().ai, step);
  }

  // Advance the game: schedule AI actions, wait on human input.
  function step() {
    if (!state || state.gameOver) return;
    render();

    if (state.phase === 'bid1' || state.phase === 'bid2') {
      if (state.bidTurn === 0) return; // wait for human via panel
      delay(speed().ai, aiBid);
      return;
    }

    if (state.phase === 'play') {
      if (state.turn === 0) return; // wait for human tap
      delay(speed().ai, aiPlay);
      return;
    }

    if (state.phase === 'trickEnd') {
      delay(speed().trick, finishTrick);
      return;
    }

    if (state.phase === 'handEnd') {
      showHandResult();
      return;
    }
  }

  function aiBid() {
    const p = state.bidTurn;
    if (state.phase === 'bid1') {
      const bid = E.aiBidRound1(state, p);
      if (bid.call) {
        bubble(p, (p === state.dealer ? 'Pick it up' : 'Order it up') + (bid.alone ? ' — alone!' : ''));
        const r = E.bidOrderUp(state, p, bid.alone);
        announceTrump();
        afterTrumpNamed(r);
      } else {
        bubble(p, 'Pass');
        afterBidStep(E.bidPass(state, p));
      }
      return;
    }
    // Round 2
    const stuck = settings.stickTheDealer && p === state.dealer && state.passes === 3;
    const bid = E.aiBidRound2(state, p, stuck);
    if (bid.call) {
      bubble(p, E.SUIT_NAME[bid.suit] + (bid.alone ? ' — alone!' : ''));
      const r = E.bidCallSuit(state, p, bid.suit, bid.alone);
      announceTrump();
      afterTrumpNamed(r);
    } else {
      bubble(p, 'Pass');
      afterBidStep(E.bidPass(state, p));
    }
  }

  function aiPlay() {
    const p = state.turn;
    const card = E.aiChoosePlay(state, p);
    const result = E.playCard(state, p, card);
    save();
    render();
    if (result === 'next') delay(speed().ai, step);
    else delay(speed().trick, finishTrick);
  }

  function onHumanPlay(card) {
    if (state.phase !== 'play' || state.turn !== 0) return;
    const legal = E.legalPlays(state.hands[0], state.trick, state.trump);
    if (!legal.some((c) => E.sameCard(c, card))) return;
    const result = E.playCard(state, 0, card);
    save();
    render();
    if (result === 'next') delay(speed().ai, step);
    else delay(speed().trick, finishTrick);
  }

  function finishTrick() {
    const winner = state.lastTrickWinner;
    if (winner === 0) stats.tricksWon++;
    tableMsg((winner === 0 ? 'You win' : playerName(winner) + ' wins') + ' the trick', speed().msg);
    const r = E.collectTrick(state);
    save();
    render();
    if (r === 'hand') {
      recordHandStats();
      delay(600, showHandResult);
    } else {
      delay(speed().ai, step);
    }
  }

  /* ---------------- hand & game results ---------------- */

  function recordHandStats() {
    if (handStatsCounted || !state.handResult) return;
    handStatsCounted = true;
    const r = state.handResult;
    stats.handsPlayed++;
    if (r.makerTeam === 0) {
      stats.callsMade++;
      if (r.team === 0) stats.callsWon++;
      else stats.euchresSuffered++;
    } else if (r.kind === 'euchre') {
      stats.euchresDealt++;
    }
    if (r.alone && r.maker === 0) {
      stats.lonersAttempted++;
      if (r.kind === 'alone-march') stats.lonersWon++;
    }
    if (r.team === 0) stats.pointsFor += r.points;
    else stats.pointsAgainst += r.points;

    if (state.gameOver) {
      stats.gamesPlayed++;
      if (state.winner === 0) {
        stats.gamesWon++;
        stats.winStreak++;
        if (stats.winStreak > stats.bestStreak) stats.bestStreak = stats.winStreak;
      } else {
        stats.winStreak = 0;
      }
    }
    Storage.saveStats(stats);
  }

  function handResultText(r) {
    const makerNames = r.makerTeam === 0 ? 'Your team' : 'Kate & Sam';
    if (r.kind === 'euchre') {
      return makerNames + ' got euchred! ' + teamName(r.team) + ' +' + r.points;
    }
    if (r.kind === 'alone-march') {
      return playerName(r.maker) + ' went alone and swept all 5 tricks! ' + teamName(r.team) + ' +' + r.points;
    }
    if (r.kind === 'march') {
      return makerNames + ' marched — all 5 tricks! ' + teamName(r.team) + ' +' + r.points;
    }
    return makerNames + ' made it with ' + r.makerTricks + ' tricks. ' + teamName(r.team) + ' +' + r.points;
  }

  function showHandResult() {
    recordHandStats();
    const r = state.handResult;
    if (!r) { delay(200, step); return; }
    if (state.gameOver) { showGameOver(); return; }
    showOverlay(
      r.team === 0 ? (r.kind === 'euchre' ? 'Euchre!' : 'Point' + (r.points > 1 ? 's' : '') + '!') : (r.kind === 'euchre' ? 'Euchred!' : 'They score'),
      handResultText(r) + '<div class="score-line">Us ' + state.score[0] + ' — ' + state.score[1] + ' Them</div>',
      [{ label: 'Next Hand', primary: true, fn: () => {
        hideOverlay();
        E.nextHand(state);
        save();
        startHandUI();
      } }]
    );
  }

  function showGameOver() {
    Storage.clearGame();
    const won = state.winner === 0;
    showOverlay(
      won ? '🏆 You win!' : 'You lose',
      (won ? 'Congratulations — your team takes the game ' : 'Kate & Sam take the game ') +
      state.score[0] + ' to ' + state.score[1] + '.' +
      '<div class="score-line">Games won: ' + stats.gamesWon + ' / ' + stats.gamesPlayed + '</div>',
      [
        { label: 'Play Again', primary: true, fn: () => { hideOverlay(); startNewGame(); } },
        { label: 'Main Menu', fn: () => { hideOverlay(); showScreen('menu'); } },
      ]
    );
  }

  /* ---------------- overlay ---------------- */

  function showOverlay(title, bodyHtml, buttons) {
    $('overlay-title').innerHTML = title;
    $('overlay-body').innerHTML = bodyHtml;
    const box = $('overlay-buttons');
    box.innerHTML = '';
    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.className = 'btn' + (b.primary ? ' btn-primary' : '') + (b.danger ? ' btn-danger' : '');
      btn.textContent = b.label;
      btn.addEventListener('click', b.fn);
      box.appendChild(btn);
    }
    $('overlay').classList.remove('hidden');
  }

  function hideOverlay() { $('overlay').classList.add('hidden'); }

  /* ---------------- settings screen ---------------- */

  function renderSettings() {
    settings = Storage.loadSettings();
    setSegmented('set-difficulty', settings.difficulty);
    setSegmented('set-target', String(settings.targetScore));
    setSegmented('set-speed', settings.animSpeed);
    $('set-stick').checked = !!settings.stickTheDealer;
    $('set-alone').checked = settings.allowAlone !== false;
  }

  function setSegmented(id, val) {
    $(id).querySelectorAll('button').forEach((b) => {
      b.classList.toggle('selected', b.dataset.val === val);
    });
  }

  function bindSegmented(id, key, transform) {
    $(id).querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => {
        settings[key] = transform ? transform(b.dataset.val) : b.dataset.val;
        Storage.saveSettings(settings);
        setSegmented(id, b.dataset.val);
        if (state && (key === 'animSpeed')) state.settings.animSpeed = settings.animSpeed;
      });
    });
  }

  /* ---------------- stats screen ---------------- */

  function renderStats() {
    stats = Storage.loadStats();
    const pct = stats.gamesPlayed ? Math.round((stats.gamesWon / stats.gamesPlayed) * 100) : 0;
    const callPct = stats.callsMade ? Math.round((stats.callsWon / stats.callsMade) * 100) : 0;
    const rows = [
      ['Games played', stats.gamesPlayed],
      ['Games won', stats.gamesWon + ' (' + pct + '%)'],
      ['Current win streak', stats.winStreak],
      ['Best win streak', stats.bestStreak],
      ['Hands played', stats.handsPlayed],
      ['Trump calls made', stats.callsMade],
      ['Calls converted', stats.callsWon + ' (' + callPct + '%)'],
      ['Euchres dealt', stats.euchresDealt],
      ['Times euchred', stats.euchresSuffered],
      ['Loners attempted', stats.lonersAttempted],
      ['Loners won', stats.lonersWon],
      ['Tricks won (you)', stats.tricksWon],
      ['Points for', stats.pointsFor],
      ['Points against', stats.pointsAgainst],
    ];
    $('stats-list').innerHTML = rows
      .map((r) => '<div class="stat-row"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>')
      .join('');
  }

  /* ---------------- in-game menu ---------------- */

  function openGameMenu() {
    showOverlay('Paused', 'Your game is saved automatically.', [
      { label: 'Continue', primary: true, fn: () => { hideOverlay(); delay(200, step); } },
      { label: 'New Game', fn: () => {
        hideOverlay();
        showOverlay('Start over?', 'The current game will be abandoned.', [
          { label: 'Start New Game', danger: true, fn: () => { hideOverlay(); Storage.clearGame(); startNewGame(); } },
          { label: 'Cancel', fn: () => { hideOverlay(); delay(200, step); } },
        ]);
      } },
      { label: 'Main Menu', fn: () => { hideOverlay(); cancelFlow(); save(); showScreen('menu'); } },
    ]);
  }

  /* ---------------- wire up ---------------- */

  function init() {
    $('btn-new-game').addEventListener('click', () => {
      if (Storage.loadGame()) {
        showOverlay('Start a new game?', 'You have a game in progress — it will be abandoned.', [
          { label: 'Start New Game', danger: true, fn: () => { hideOverlay(); Storage.clearGame(); startNewGame(); } },
          { label: 'Cancel', fn: hideOverlay },
        ]);
        showScreen('game'); // overlay lives on game screen
        // If user cancels, go back to menu:
        const cancelBtn = $('overlay-buttons').lastChild;
        cancelBtn.addEventListener('click', () => showScreen('menu'));
      } else {
        startNewGame();
      }
    });
    $('btn-resume').addEventListener('click', resumeGame);
    $('btn-stats').addEventListener('click', () => { backTarget = 'menu'; showScreen('stats'); });
    $('btn-settings').addEventListener('click', () => { backTarget = 'menu'; showScreen('settings'); });
    $('btn-help').addEventListener('click', () => { backTarget = 'menu'; showScreen('help'); });
    document.querySelectorAll('[data-back]').forEach((b) => {
      b.addEventListener('click', () => showScreen(backTarget));
    });

    $('btn-game-menu').addEventListener('click', openGameMenu);
    $('btn-bid-pass').addEventListener('click', onBidPass);
    $('btn-bid-call').addEventListener('click', onBidCall);

    bindSegmented('set-difficulty', 'difficulty');
    bindSegmented('set-target', 'targetScore', (v) => parseInt(v, 10));
    bindSegmented('set-speed', 'animSpeed');
    $('set-stick').addEventListener('change', (e) => {
      settings.stickTheDealer = e.target.checked;
      Storage.saveSettings(settings);
    });
    $('set-alone').addEventListener('change', (e) => {
      settings.allowAlone = e.target.checked;
      Storage.saveSettings(settings);
    });

    $('btn-reset-stats').addEventListener('click', () => {
      if (confirm('Reset all statistics?')) {
        stats = Storage.resetStats();
        renderStats();
      }
    });

    // Keep the saved game fresh if the tab is closed mid-animation.
    window.addEventListener('pagehide', save);

    showScreen('menu');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
