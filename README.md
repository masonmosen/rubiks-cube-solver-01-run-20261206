[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/masonmosen/rubiks-cube-solver-01-run-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/masonmosen/rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

# Rubik's Cube Solver — Kociemba Two-Phase

A Rubik's Cube solver for the make.fun bounty
[Build the best Rubik's Cube solver, 6 December 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206).

One program, `main.ts` (Node 22, no dependencies), answers a set of 10
scrambled cubes. It reads each cube's 54-letter facelet string from
`/input/<id>/cube.txt` and writes a move string that solves it to
`/output/<id>/solution.txt`, in the half-turn metric, in one run of at
most 60 seconds for the whole set. Deterministic: two runs write identical
bytes (no clock, no randomness, fixed node budgets).

## Method

Herbert Kociemba's two-phase algorithm, written from scratch:

- **Cubie model** — corners and edges with permutation and orientation,
  the competition's own move tables.
- **Coordinates** — corner orientation (2,187), edge orientation (2,048),
  E-slice edges (495) for phase 1; corner permutation (40,320), U/D edge
  permutation (40,320), E edge permutation (24) for phase 2.
- **Move and pruning tables computed at startup** — including combined
  pair tables (flip × slice; U/D edges × E edges; corners × E edges)
  that give the tight bounds IDA* needs.
- **IDA\* in each phase** — phase 1 reduces the cube to the subgroup H,
  phase 2 solves inside H using only the 10 H-preserving moves.
  Several phase-1 routes are tried (up to 30, across depths) and the
  shortest total is kept.

Practice set (kit): **574,487 / 1,000,000**, all 10 instances answered.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
