/* localStorage persistence: saved game, settings, lifetime stats. */
(function (root) {
  'use strict';

  const KEYS = {
    save: 'euchre.web.save.v1',
    settings: 'euchre.web.settings.v1',
    stats: 'euchre.web.stats.v1',
  };

  const DEFAULT_STATS = {
    gamesPlayed: 0,
    gamesWon: 0,
    winStreak: 0,
    bestStreak: 0,
    handsPlayed: 0,
    callsMade: 0,     // hands where your team named trump
    callsWon: 0,
    euchresDealt: 0,  // your team euchred the makers
    euchresSuffered: 0,
    lonersAttempted: 0, // by you (player 0)
    lonersWon: 0,
    tricksWon: 0,     // by you personally
    pointsFor: 0,
    pointsAgainst: 0,
  };

  function read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) { /* storage full or unavailable — play on without saving */ }
  }

  const Storage = {
    loadSettings() {
      return Object.assign({}, Euchre.DEFAULT_SETTINGS, read(KEYS.settings, {}));
    },
    saveSettings(settings) {
      write(KEYS.settings, settings);
    },

    loadStats() {
      return Object.assign({}, DEFAULT_STATS, read(KEYS.stats, {}));
    },
    saveStats(stats) {
      write(KEYS.stats, stats);
    },
    resetStats() {
      write(KEYS.stats, DEFAULT_STATS);
      return Object.assign({}, DEFAULT_STATS);
    },

    saveGame(state) {
      write(KEYS.save, state);
    },
    loadGame() {
      const s = read(KEYS.save, null);
      if (!s || s.gameOver || !s.phase || s.phase === 'idle') return null;
      return s;
    },
    clearGame() {
      try { localStorage.removeItem(KEYS.save); } catch (e) { /* ignore */ }
    },
  };

  root.Storage = Storage;
})(window);
