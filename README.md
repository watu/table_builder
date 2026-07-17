# Euchre

A fully featured **mobile web euchre game** you play against three AI opponents.
No build step, no dependencies, no back end — just an offline-capable static site
you can host anywhere (GitHub Pages included).

You sit South and partner with Alex against Kate and Sam. Bid, name trump, go
alone, and race to 10 points. Progress is saved automatically in your browser, so
you can close the tab mid-hand and pick up right where you left off.

## Features

- **Full euchre rules** — right/left bowers, ordering up, second-round trump
  calls, dealer pick-up and discard, marches, and euchres.
- **Going alone** for a shot at 4 points, with your partner sitting out.
- **Stick the dealer** (optional) — the dealer must name trump if everyone passes.
- **Smart AI** with three difficulty levels that bids on hand strength and plays
  position-aware trick logic (leads trump when making, ducks under a winning
  partner, wins as cheaply as possible).
- **Saved progress** in `localStorage` — resume an in-progress game any time.
- **Lifetime statistics** — win rate, streaks, calls converted, euchres,
  loners, and more.
- **Installable PWA** — add it to your home screen and play **fully offline**.
- **Mobile-first UI** — a green felt table, tap-to-play cards, and layouts that
  adapt from phones to tablets. Every card is drawn in CSS; there are no image
  assets to load.

## Play it

The game is a plain static site. Any of these work:

**Open locally**

```sh
# From the repo root — any static file server works:
python3 -m http.server 8000
# then open http://localhost:8000
```

Opening `index.html` directly via `file://` mostly works too, but a local
server is recommended so the service worker (offline mode) can register.

**GitHub Pages**

This repo ships a workflow at `.github/workflows/deploy.yml` that publishes the
site automatically. To turn it on once:

1. Push this branch to GitHub.
2. In the repo, go to **Settings → Pages** and set **Source** to
   **GitHub Actions**.
3. The next push runs the workflow and publishes the site. Its URL appears in
   the workflow run summary and under **Settings → Pages**
   (typically `https://<user>.github.io/<repo>/`).

Because the site uses only relative paths, it works whether it is served from a
domain root or a project subpath.

## How to play

Euchre is a 4-player, 2-team, trick-taking game played with 24 cards
(9 through Ace in each suit). Each player gets 5 cards and one card is turned up.

- **Bidding** — going clockwise from the dealer's left, each player may order the
  dealer to pick up the turned card (making its suit trump) or pass. If everyone
  passes, a second round lets players name any other suit. The calling team are
  the *makers* and must take at least 3 of the 5 tricks.
- **Bowers** — the jack of trump (*right bower*) is the highest card; the jack of
  the same color (*left bower*) is second and counts as trump.
- **Play** — follow the led suit if you can. Highest trump wins the trick, else
  the highest card of the suit led. The winner leads the next trick.
- **Scoring** — makers taking 3–4 tricks score 1; all 5 (a march) scores 2; a
  successful loner scores 4; makers held under 3 tricks are *euchred* and the
  defenders score 2. First team to the target score (5 or 10) wins.

Tap **How to Play** in the app for the same reference on your phone.

## Project layout

```
index.html              markup and screens
css/style.css           all styling (felt table, CSS-drawn cards, responsive)
js/engine.js            pure game logic + AI (no DOM); unit-tested headlessly
js/storage.js           localStorage: saved game, settings, lifetime stats
js/ui.js                rendering, input, animation, and game-flow controller
manifest.webmanifest    PWA metadata
sw.js                   service worker for offline play
icon.svg, icon-*.png    app icons
.github/workflows       GitHub Pages deployment
```

The engine in `js/engine.js` is a self-contained module with no DOM
dependencies, so game rules and AI can be exercised in Node. It has been
verified across hundreds of simulated full games (all four seats played by the
AI) to confirm legal play, correct scoring, and sane bidding.

## License

MIT — see [MIT-LICENSE](MIT-LICENSE).
