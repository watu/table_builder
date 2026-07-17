/*
 * Euchre engine — pure game logic, no DOM.
 * Players: 0 = South (human), 1 = West, 2 = North (partner), 3 = East.
 * Teams:   0 = players 0 & 2 ("Us"), 1 = players 1 & 3 ("Them").
 */
(function (root) {
  'use strict';

  const SUITS = ['S', 'H', 'C', 'D'];
  const RANKS = ['9', '10', 'J', 'Q', 'K', 'A'];
  const SUIT_CHAR = { S: '♠', H: '♥', C: '♣', D: '♦' };
  const SUIT_NAME = { S: 'Spades', H: 'Hearts', C: 'Clubs', D: 'Diamonds' };
  const SAME_COLOR = { S: 'C', C: 'S', H: 'D', D: 'H' };
  const RED_SUITS = { H: true, D: true };

  function makeDeck() {
    const deck = [];
    for (const suit of SUITS) {
      for (const rank of RANKS) deck.push({ suit, rank });
    }
    return deck;
  }

  function shuffle(deck, rng) {
    rng = rng || Math.random;
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
  }

  function cardId(card) { return card.rank + card.suit; }
  function sameCard(a, b) { return a && b && a.suit === b.suit && a.rank === b.rank; }
  function isRed(suit) { return !!RED_SUITS[suit]; }

  function isRightBower(card, trump) {
    return card.rank === 'J' && card.suit === trump;
  }
  function isLeftBower(card, trump) {
    return card.rank === 'J' && card.suit === SAME_COLOR[trump];
  }

  // Suit the card behaves as, given trump (left bower counts as trump).
  function effectiveSuit(card, trump) {
    if (trump && isLeftBower(card, trump)) return trump;
    return card.suit;
  }

  // Higher value wins the trick. 0 means the card cannot win.
  function cardPower(card, trump, ledSuit) {
    const eff = effectiveSuit(card, trump);
    if (trump && eff === trump) {
      if (isRightBower(card, trump)) return 114;
      if (isLeftBower(card, trump)) return 113;
      return 100 + RANKS.indexOf(card.rank); // A=105 K=104 Q=103 10=101 9=100
    }
    if (eff === ledSuit) return 10 + RANKS.indexOf(card.rank);
    return 0;
  }

  // trick: array of {player, card}; returns player index of the winner.
  function trickWinner(trick, trump) {
    const led = effectiveSuit(trick[0].card, trump);
    let best = trick[0];
    let bestPower = cardPower(best.card, trump, led);
    for (let i = 1; i < trick.length; i++) {
      const p = cardPower(trick[i].card, trump, led);
      if (p > bestPower) { best = trick[i]; bestPower = p; }
    }
    return best.player;
  }

  function legalPlays(hand, trick, trump) {
    if (!trick.length) return hand.slice();
    const led = effectiveSuit(trick[0].card, trump);
    const follow = hand.filter((c) => effectiveSuit(c, trump) === led);
    return follow.length ? follow : hand.slice();
  }

  function sortHand(hand, trump) {
    const suitOrder = { S: 0, H: 1, C: 2, D: 3 };
    return hand.slice().sort((a, b) => {
      const ea = trump ? effectiveSuit(a, trump) : a.suit;
      const eb = trump ? effectiveSuit(b, trump) : b.suit;
      if (ea !== eb) {
        // Trump first, then alternate colors for readability.
        if (trump) {
          if (ea === trump) return -1;
          if (eb === trump) return 1;
        }
        return suitOrder[ea] - suitOrder[eb];
      }
      const pa = trump ? cardPower(a, trump, ea) : RANKS.indexOf(a.rank);
      const pb = trump ? cardPower(b, trump, eb) : RANKS.indexOf(b.rank);
      return pb - pa;
    });
  }

  function partnerOf(player) { return (player + 2) % 4; }
  function teamOf(player) { return player % 2; }

  /* ---------------- Bidding heuristics ---------------- */

  // Rough hand strength if `trump` were named. ~13+ is a call, ~20+ is alone.
  function handStrength(hand, trump) {
    let s = 0;
    const suitsHeld = {};
    for (const c of hand) {
      const eff = effectiveSuit(c, trump);
      suitsHeld[eff] = (suitsHeld[eff] || 0) + 1;
      if (eff === trump) {
        if (isRightBower(c, trump)) s += 7;
        else if (isLeftBower(c, trump)) s += 6;
        else if (c.rank === 'A') s += 5;
        else if (c.rank === 'K') s += 4;
        else if (c.rank === 'Q') s += 3;
        else s += 2;
      } else if (c.rank === 'A') {
        s += 2;
      } else if (c.rank === 'K') {
        s += 0.5;
      }
    }
    // Short suits make trumping easier.
    let voids = 0;
    for (const suit of SUITS) {
      if (suit !== trump && !suitsHeld[suit]) voids++;
    }
    s += voids;
    return s;
  }

  const DIFF = {
    easy:   { call: 16, alone: 26, jitter: 4 },
    normal: { call: 13, alone: 21, jitter: 1.5 },
    hard:   { call: 12.5, alone: 20, jitter: 0 },
  };

  // Round 1: decide whether `player` orders up `upSuit` (dealer would pick up upcard).
  // Returns {call: bool, alone: bool}
  function aiBidRound1(state, player) {
    const cfg = DIFF[state.settings.difficulty] || DIFF.normal;
    const hand = state.hands[player].slice();
    const upSuit = state.upcard.suit;
    const dealerTeam = teamOf(state.dealer);
    const myTeam = teamOf(player);
    let strength;

    if (player === state.dealer) {
      // Dealer evaluates hand as if the upcard were picked up and worst card dropped.
      const withUp = hand.concat([state.upcard]);
      const drop = chooseDiscard(withUp, upSuit);
      const kept = withUp.filter((c) => !sameCard(c, drop));
      strength = handStrength(kept, upSuit);
    } else {
      strength = handStrength(hand, upSuit);
      if (myTeam === dealerTeam) {
        strength += 1.5; // partner (dealer) gains the upcard
      } else {
        strength -= 2;   // ordering up hands the enemy dealer a trump
      }
    }
    const jitter = cfg.jitter ? (Math.random() * 2 - 1) * cfg.jitter : 0;
    const call = strength + jitter >= cfg.call;
    const alone = call && strength >= cfg.alone && state.settings.allowAlone !== false;
    return { call, alone };
  }

  // Round 2: pick best suit other than the turned-down suit, or pass.
  // Returns {call: bool, suit, alone: bool}
  function aiBidRound2(state, player, forced) {
    const cfg = DIFF[state.settings.difficulty] || DIFF.normal;
    const hand = state.hands[player];
    const banned = state.upcard.suit;
    let bestSuit = null;
    let bestStrength = -1;
    for (const suit of SUITS) {
      if (suit === banned) continue;
      const s = handStrength(hand, suit);
      if (s > bestStrength) { bestStrength = s; bestSuit = suit; }
    }
    if (forced) {
      return { call: true, suit: bestSuit, alone: false };
    }
    const jitter = cfg.jitter ? (Math.random() * 2 - 1) * cfg.jitter : 0;
    const call = bestStrength + jitter >= cfg.call - 0.5;
    const alone = call && bestStrength >= cfg.alone && state.settings.allowAlone !== false;
    return { call, suit: bestSuit, alone };
  }

  // Dealer discard after picking up: dump the weakest off-suit card.
  function chooseDiscard(sixCards, trump) {
    let worst = null;
    let worstScore = Infinity;
    // Prefer creating a void: penalize discarding from long suits.
    const counts = {};
    for (const c of sixCards) {
      const eff = effectiveSuit(c, trump);
      counts[eff] = (counts[eff] || 0) + 1;
    }
    for (const c of sixCards) {
      const eff = effectiveSuit(c, trump);
      if (eff === trump) continue; // never throw trump if avoidable
      let score = RANKS.indexOf(c.rank) * 2;
      if (c.rank === 'A') score += 20; // keep off-aces
      score += (counts[eff] - 1) * 1.5; // breaking a singleton is best
      if (score < worstScore) { worstScore = score; worst = c; }
    }
    if (worst) return worst;
    // All trump: throw the lowest.
    let low = sixCards[0];
    for (const c of sixCards) {
      if (cardPower(c, trump, trump) < cardPower(low, trump, trump)) low = c;
    }
    return low;
  }

  /* ---------------- Play heuristics ---------------- */

  function highestCard(cards, trump, ledSuit) {
    let best = cards[0];
    for (const c of cards) {
      if (cardPower(c, trump, ledSuit) > cardPower(best, trump, ledSuit)) best = c;
    }
    return best;
  }

  function lowestCard(cards, trump, ledSuit) {
    let best = cards[0];
    for (const c of cards) {
      if (cardPower(c, trump, ledSuit) < cardPower(best, trump, ledSuit)) best = c;
    }
    return best;
  }

  // Throw-away when not winning: lowest non-trump; keep aces if possible.
  function chooseDiscardPlay(cards, trump) {
    const nonTrump = cards.filter((c) => effectiveSuit(c, trump) !== trump);
    const pool = nonTrump.length ? nonTrump : cards;
    let best = null;
    let bestScore = Infinity;
    for (const c of pool) {
      let score = RANKS.indexOf(c.rank);
      if (effectiveSuit(c, trump) === trump) score += 20;
      if (c.rank === 'A' && effectiveSuit(c, trump) !== trump) score += 10;
      if (best === null || score < bestScore) { best = c; bestScore = score; }
    }
    return best;
  }

  function aiChoosePlay(state, player) {
    const trump = state.trump;
    const hand = state.hands[player];
    const legal = legalPlays(hand, state.trick, trump);
    if (legal.length === 1) return legal[0];

    const trick = state.trick;
    const isMakerTeam = teamOf(player) === teamOf(state.maker);

    if (!trick.length) {
      // Leading.
      const trumps = legal.filter((c) => effectiveSuit(c, trump) === trump);
      const offAces = legal.filter((c) => c.rank === 'A' && effectiveSuit(c, trump) !== trump);
      const right = trumps.find((c) => isRightBower(c, trump));
      if (isMakerTeam) {
        // Draw trump while strong.
        if (right) return right;
        if (trumps.length >= 2) return highestCard(trumps, trump, trump);
        if (offAces.length) return offAces[0];
        if (trumps.length) return highestCard(trumps, trump, trump);
      } else {
        if (offAces.length) return offAces[0];
        if (right) return right;
      }
      // Lead low from a short off suit.
      return chooseDiscardPlay(legal, trump);
    }

    const led = effectiveSuit(trick[0].card, trump);
    const winnerSoFar = trickWinner(trick, trump);
    const winningCard = trick.find((t) => t.player === winnerSoFar).card;
    const winningPower = cardPower(winningCard, trump, led);
    const partnerWinning = winnerSoFar === partnerOf(player);
    const lastToAct = trick.length === state.trickSize - 1;

    const winners = legal.filter((c) => cardPower(c, trump, led) > winningPower);

    if (partnerWinning) {
      // Only overtake a shaky partner card when not last to act.
      const partnerStrong = winningPower >= 100 || winningPower >= 10 + RANKS.indexOf('A');
      if (lastToAct || partnerStrong || !winners.length) {
        return chooseDiscardPlay(legal, trump);
      }
      return lowestCard(winners, trump, led);
    }

    if (winners.length) {
      // Win as cheaply as possible.
      return lowestCard(winners, trump, led);
    }
    return chooseDiscardPlay(legal, trump);
  }

  /* ---------------- Game state machine ---------------- */

  const DEFAULT_SETTINGS = {
    difficulty: 'normal',
    stickTheDealer: true,
    allowAlone: true,
    targetScore: 10,
    animSpeed: 'normal',
    sound: true,
  };

  const PLAYER_NAMES = ['You', 'Kate', 'Alex', 'Sam'];

  function newGame(settings, firstDealer) {
    const state = {
      settings: Object.assign({}, DEFAULT_SETTINGS, settings || {}),
      names: PLAYER_NAMES.slice(),
      score: [0, 0],
      dealer: typeof firstDealer === 'number' ? firstDealer : Math.floor(Math.random() * 4),
      handNumber: 0,
      phase: 'idle',
      hands: [[], [], [], []],
      kitty: [],
      upcard: null,
      upcardTurnedDown: false,
      trump: null,
      maker: null,
      alone: false,
      sittingOut: null,
      bidTurn: null,
      bidRound: 1,
      passes: 0,
      trick: [],
      trickSize: 4,
      leader: null,
      turn: null,
      tricksWon: [0, 0],
      trickCount: 0,
      lastTrick: null,
      lastTrickWinner: null,
      handResult: null,
      gameOver: false,
      winner: null,
    };
    return state;
  }

  function deal(state) {
    state.handNumber++;
    const deck = shuffle(makeDeck());
    state.hands = [[], [], [], []];
    for (let p = 0; p < 4; p++) {
      state.hands[p] = deck.slice(p * 5, p * 5 + 5);
    }
    state.kitty = deck.slice(20);
    state.upcard = state.kitty[0];
    state.upcardTurnedDown = false;
    state.trump = null;
    state.maker = null;
    state.alone = false;
    state.sittingOut = null;
    state.trick = [];
    state.trickSize = 4;
    state.tricksWon = [0, 0];
    state.trickCount = 0;
    state.lastTrick = null;
    state.lastTrickWinner = null;
    state.handResult = null;
    state.bidRound = 1;
    state.passes = 0;
    state.bidTurn = (state.dealer + 1) % 4;
    state.phase = 'bid1';
  }

  // player passes during bidding. Returns event string.
  function bidPass(state, player) {
    state.passes++;
    if (state.passes === 4) {
      if (state.bidRound === 1) {
        state.bidRound = 2;
        state.passes = 0;
        state.upcardTurnedDown = true;
        state.bidTurn = (state.dealer + 1) % 4;
        state.phase = 'bid2';
        return 'round2';
      }
      if (state.settings.stickTheDealer) {
        // Dealer is forced; put the turn on the dealer, phase stays bid2.
        state.bidTurn = state.dealer;
        return 'stuck';
      }
      state.phase = 'redeal';
      return 'redeal';
    }
    state.bidTurn = (state.bidTurn + 1) % 4;
    // In stick-the-dealer, round 2 dealer cannot pass — handled by caller UI/AI.
    return 'next';
  }

  // Round 1 call: upcard suit becomes trump, dealer picks up the upcard.
  function bidOrderUp(state, player, alone) {
    state.trump = state.upcard.suit;
    state.maker = player;
    state.alone = !!alone;
    state.sittingOut = state.alone ? partnerOf(player) : null;
    state.trickSize = state.alone ? 3 : 4;
    state.hands[state.dealer].push(state.upcard);
    if (state.sittingOut === state.dealer) {
      // Dealer sits out but still exchanges: auto-discard.
      const drop = chooseDiscard(state.hands[state.dealer], state.trump);
      state.hands[state.dealer] = state.hands[state.dealer].filter((c) => !sameCard(c, drop));
      startPlay(state);
      return 'play';
    }
    state.phase = 'discard';
    state.turn = state.dealer;
    return 'discard';
  }

  function bidCallSuit(state, player, suit, alone) {
    state.trump = suit;
    state.maker = player;
    state.alone = !!alone;
    state.sittingOut = state.alone ? partnerOf(player) : null;
    state.trickSize = state.alone ? 3 : 4;
    startPlay(state);
    return 'play';
  }

  function dealerDiscard(state, card) {
    const hand = state.hands[state.dealer];
    state.hands[state.dealer] = hand.filter((c) => !sameCard(c, card));
    startPlay(state);
  }

  function nextActive(state, player) {
    let p = (player + 1) % 4;
    if (p === state.sittingOut) p = (p + 1) % 4;
    return p;
  }

  function startPlay(state) {
    let leader = (state.dealer + 1) % 4;
    if (leader === state.sittingOut) leader = (leader + 1) % 4;
    state.leader = leader;
    state.turn = leader;
    state.trick = [];
    state.phase = 'play';
  }

  // Play `card` for `player`. Returns 'trick' if the trick completed, 'hand' if hand over, else 'next'.
  function playCard(state, player, card) {
    const hand = state.hands[player];
    state.hands[player] = hand.filter((c) => !sameCard(c, card));
    state.trick.push({ player, card });
    if (state.trick.length === state.trickSize) {
      const winner = trickWinner(state.trick, state.trump);
      state.tricksWon[teamOf(winner)]++;
      state.trickCount++;
      state.lastTrick = state.trick.slice();
      state.lastTrickWinner = winner;
      state.phase = 'trickEnd';
      return state.trickCount === 5 ? 'hand' : 'trick';
    }
    state.turn = nextActive(state, player);
    return 'next';
  }

  function collectTrick(state) {
    if (state.trickCount === 5) {
      scoreHand(state);
      return 'hand';
    }
    state.trick = [];
    state.leader = state.lastTrickWinner;
    state.turn = state.lastTrickWinner;
    state.phase = 'play';
    return 'play';
  }

  function scoreHand(state) {
    const makerTeam = teamOf(state.maker);
    const defTeam = 1 - makerTeam;
    const makerTricks = state.tricksWon[makerTeam];
    let team, points, kind;
    if (makerTricks === 5) {
      team = makerTeam;
      points = state.alone ? 4 : 2;
      kind = state.alone ? 'alone-march' : 'march';
    } else if (makerTricks >= 3) {
      team = makerTeam;
      points = 1;
      kind = 'made';
    } else {
      team = defTeam;
      points = 2;
      kind = 'euchre';
    }
    state.score[team] += points;
    state.handResult = { team, points, kind, makerTeam, makerTricks, maker: state.maker, alone: state.alone, trump: state.trump };
    if (state.score[team] >= state.settings.targetScore) {
      state.gameOver = true;
      state.winner = team;
      state.phase = 'gameOver';
    } else {
      state.phase = 'handEnd';
    }
  }

  function nextHand(state) {
    state.dealer = (state.dealer + 1) % 4;
    deal(state);
  }

  function redeal(state) {
    state.dealer = (state.dealer + 1) % 4;
    deal(state);
  }

  const api = {
    SUITS, RANKS, SUIT_CHAR, SUIT_NAME, SAME_COLOR,
    makeDeck, shuffle, cardId, sameCard, isRed,
    isRightBower, isLeftBower, effectiveSuit, cardPower,
    trickWinner, legalPlays, sortHand, partnerOf, teamOf,
    handStrength, aiBidRound1, aiBidRound2, chooseDiscard, aiChoosePlay,
    DEFAULT_SETTINGS, PLAYER_NAMES,
    newGame, deal, bidPass, bidOrderUp, bidCallSuit, dealerDiscard,
    playCard, collectTrick, scoreHand, nextHand, redeal, nextActive, startPlay,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Euchre = api;
})(typeof window !== 'undefined' ? window : globalThis);
