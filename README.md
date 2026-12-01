# token-radar-launch-intelligence

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/eddiezhan/token-radar-launch-intelligence/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/eddiezhan/token-radar-launch-intelligence/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar is a deterministic pre-token launch dashboard for make.fun's **Build the best token launch radar** bounty. It ranks all 40 watchlist protocols and adds 120 data-selected early candidates, with a transparent launch-valuation model and a six-step farm plan for every row.

The model uses only the sealed snapshot's TVL, seven-day TVL growth, first-listing age, chain count and category multiple. Protocol names are never special-cased. Bridges, wrapped assets, staking receipts, version pools and exchange products are excluded from the early-radar selection. Protocols that already record a token stay in a separate facts-only view.

## What is here

- `main.ts` reads `/input/snapshot.json` and writes the board, dashboard data, screenshots and dossier to `/output`.
- `lib/model.ts` ranks 160 candidates, covers 40/40 watchlist rows and builds six concrete farm steps per protocol.
- `dashboard/` is a static, network-free dashboard with sorting, search, category and segment filters, a methodology panel, and a detail view for every candidate.
- `screenshots/` contains the board, Gauntlet detail view and a `Watchlist + RWA` filtered view.
- `tests/model.test.ts` checks watchlist coverage, candidate hygiene, farm-step limits, age binding and deterministic output.
- `vendor/makefun-board.ts` is the official make.fun dossier builder copied byte for byte from the competition kit.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input tests/fixtures/snapshot.json
node --test tests/model.test.ts
```

The official runner mounts the sealed snapshot at `/input/snapshot.json` and a writable `/output` directory. The program uses only the Node standard library and requires no install, network request or build step.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
