# diff-speed

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/lhj289902417-glitch/diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/lhj289902417-glitch/diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0: a dependency-free ES module that returns make.fun's own line patch for `{ old, new }` exactly as the reference does, but several times faster. Lines are interned once to integer ids, Myers's greedy search runs over Int32Array V histories with backtracking (no per-step object allocation), and the patch is built by array push plus one join. It reproduces the reference rule in full: lines split after every `\n`, common prefix then suffix trimmed, deletion preferred over insertion on ties, no edge-diagonal pruning, snakes followed to the end, hunks of up to 3 context lines with runs at most 6 kept lines apart merged. Runs under Node 22; reads cases from `/input` (or `$MAKEFUN_INPUT_DIR`) and writes answers to `/output` (or `$MAKEFUN_OUTPUT_DIR`).

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=rb4wc6wh&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
