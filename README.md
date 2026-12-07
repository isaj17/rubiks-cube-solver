[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/isaj17/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/isaj17/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

Built for the [make.fun bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206).

# Rubik's Cube Solver

A from-scratch Kociemba two-phase solver for the make.fun
`rubiks-cube-solver-01-run-20261206` bounty, written in a single file of plain
JavaScript (valid TypeScript under Node 22 type stripping, no dependencies).

## How it runs

```
node /bot/main.ts
```

Reads the cubes from `$MAKEFUN_INPUT_DIR` (default `/input`), one
`<id>/cube.txt` per instance (a 54-letter Kociemba facelet string), and writes
one `<id>/solution.txt` per instance to `$MAKEFUN_OUTPUT_DIR` (default
`/output`): a space-separated move string (`U`, `U2`, `U'`, ...), half-turn
metric, at most 1024 bytes. The whole set of 10 instances finishes in about
18 seconds on the reference machine, well inside the 60 second limit, and two
runs on the same input produce byte-identical output (the search is budgeted
by node counts, never by the clock).

## How it works

- Phase 1 drives the cube into the subgroup `<U, D, R2, F2, L2, B2>` (all
  corners and edges oriented, E-slice edges in the E slice), using the
  coordinates twist (2187), flip (2048) and slice (495) with breadth-first
  pruning tables in `(flip, slice)` and `(twist, slice)`.
- Phase 2 solves inside the subgroup with the coordinates corner permutation
  (40320), U/D edge permutation (40320) and slice permutation (24), with
  pruning tables in `(corner perm, slice perm)` and `(edge perm, slice perm)`.
- The search is iterative deepening over phase-1 depth (no cap: any depth
  under the current best length is tried), and for every phase-1 solution it
  runs phase 2 from the shortest possible depth upward, keeping the shortest
  solution found until a fixed node budget (20 million search nodes per cube)
  is spent.
- All move tables and pruning tables are built at startup from the cube's own
  move definitions (about 2 seconds); nothing is read from disk but the
  input cubes, and no network or model is used.

## Measured results (practice set, 10 cubes)

- All 10 solved; mean length 19.8 moves against mean par 15.0.
- Mean score 667.4 points per cube (house baseline: 580.6).
- 20 further random scrambles (16–18 moves, no cancelling neighbours): all
  solved, mean length 19.4, mean score 664.8, longest single solve 1.8 s.
