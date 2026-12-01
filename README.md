# token-launch-radar-v2

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/deppil90/token-launch-radar-v2/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/deppil90/token-launch-radar-v2/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar v3: value terms fitted and blind-tested twice, launch odds from the peers' record, costed farm verdicts in $/hour.

The board ranks the 198 protocols that record no token yet by what their launch would be worth. Each row's implied value is priced off the tokens that already trade in its category — the winsorised median market-cap-to-TVL ratio of live comparables, cut by a pre-token haircut taken from the category's own first quartile, and moved by seven-day growth with a slope fitted by OLS on the live set. Nothing is asserted: the growth term is kept only because it beats the simpler model on both a walk-forward split and leave-one-out cross-validation, and the age term is fitted, reported, and dropped because it loses both tests. Every row also carries its launch odds (the live share of its category, Laplace-smoothed), its odds-weighted expected value, a range from the category's interquartile multiple, and a ten-step farm plan that ends in a costed verdict — fees, active hours, net dollars per active hour.

All 758 protocols in the snapshot are accounted for in four named lanes: 198 ranked pre-token, 416 live-token set aside with their market caps, 144 pre-token set aside with a reason each, and the 40-protocol watchlist as a flagged subset of the ranked lane. The dashboard is a static page with no network: a sortable, filterable board with search and chain filter, a detail view for every protocol with the model's own arithmetic and a recompute check, the comparable-multiples table, a TVL-against-multiple scatter of the live comparables, and a model sandbox that recomputes the board live from changed constants.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=p2frk8rs&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
