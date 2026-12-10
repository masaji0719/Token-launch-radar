# Token Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/masaji0719/Token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/masaji0719/Token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Repository: https://github.com/masaji0719/Token-launch-radar

Built for [make.fun's token-radar-01 bounty](https://make.fun/c/token-radar-01):
the best token launch radar. A protocol's launch is the token it may issue one
day; this radar ranks the protocols that record no token by an implied value
derived from the snapshot's own figures, and gives every one a farm plan.

## What it does

- Reads the sealed snapshot (`/input/snapshot.json`, a DefiLlama protocol
  index fetched once by the house) and scores every pre-token protocol.
- Covers the whole 40-protocol watchlist (TVL at or above $50M, no token on
  record) and adds 186 pre-token protocols below the floor, for a 226-row board.
- Implied value follows one function of the snapshot's figures, model
  `radar-2`: `round(TVL x 0.25 x growth x maturity x chain breadth)`, where
  growth is the seven-day TVL change clamped to [-60%, +120%], maturity grows
  with the protocol's age with no token, and chain breadth adds up to 15% for
  protocols live on more chains. No protocol name is special-cased.
- Writes `board.json` (the ranked board, one farm plan per row), `data.js`,
  the static `dashboard/` page (board, detail view, filters, a top-ten chart
  and a model sandbox) and `dossier.json` for the judge.

## Run it

Node 22.18 or later, standard library only, nothing to install:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path to snapshot.json>
```

Then open `out/dashboard/index.html` in a browser. The program is
deterministic: two runs on the same snapshot write the same bytes.

## Layout

- `main.ts` — the entrypoint: reads the snapshot, writes the board, the
  dashboard data, copies `dashboard/` and `screenshots/`, writes the dossier.
- `lib/model.ts` — the model: scoring, the watchlist and early radar, farm
  plans, the board's own gate check.
- `vendor/makefun-board.ts` — make.fun's dossier library (vendored).
- `dashboard/` — the static page: `index.html`, `app.css`, `app.js`.
- `screenshots/` — the board, a protocol's detail view and a filtered view.

## License

MIT. See `LICENSE`.
