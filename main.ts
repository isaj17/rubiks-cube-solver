// Rubik's cube solver: Herbert Kociemba's two-phase algorithm, written from scratch.
// One program answers 10 cubes in a single run. Every limit is a node count, never the
// wall clock, so two executions write the same bytes. A cube is a 54-letter facelet
// string (Kociemba order U, R, F, D, L, B); the answer is a move string in the
// half-turn metric (U, U2, U' each count one move).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const FACES = 'URFDLB';
const MOVE_NAMES = ['U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'", 'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'"];

// The six face turns: cubie permutations and orientation changes for a clockwise
// quarter turn of each face as seen looking at it. (The problem's own move
// definitions: a corner or edge at position i moves to the position the table names.)
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet positions (the net: U on top, F front; each face read row by row as seen
// from outside, U up for R, F, L, B, F at the bottom of U and at the top of D).
const F = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [F('U', 9), F('R', 1), F('F', 3)], [F('U', 7), F('F', 1), F('L', 3)],
  [F('U', 1), F('L', 1), F('B', 3)], [F('U', 3), F('B', 1), F('R', 3)],
  [F('D', 3), F('F', 9), F('R', 7)], [F('D', 1), F('L', 9), F('F', 7)],
  [F('D', 7), F('B', 9), F('L', 7)], [F('D', 9), F('R', 9), F('B', 7)],
];
const EDGE_FACELET = [
  [F('U', 6), F('R', 2)], [F('U', 8), F('F', 2)], [F('U', 4), F('L', 2)], [F('U', 2), F('B', 2)],
  [F('D', 6), F('R', 8)], [F('D', 2), F('F', 8)], [F('D', 4), F('L', 8)], [F('D', 8), F('B', 8)],
  [F('F', 6), F('R', 4)], [F('F', 4), F('L', 6)], [F('B', 6), F('L', 4)], [F('B', 4), F('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// ---------------------------------------------------------------- cubie state

function solvedState() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}
function cloneState(s) {
  return { cp: s.cp.slice(), co: s.co.slice(), ep: s.ep.slice(), eo: s.eo.slice() };
}
// One clockwise quarter turn of BASIC[face], in place.
function applyFace(s, face) {
  const m = BASIC[face];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { const f = m.cp[i]; cp[i] = s.cp[f]; co[i] = (s.co[f] + m.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const f = m.ep[i]; ep[i] = s.ep[f]; eo[i] = (s.eo[f] + m.eo[i]) % 2; }
  s.cp = cp; s.co = co; s.ep = ep; s.eo = eo;
}
// Move number m (face * 3 + power: 0 quarter, 1 half, 2 counter-quarter).
function applyMove(s, m) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyFace(s, face);
}
function applyMoves(s, moves) {
  for (const m of moves) applyMove(s, m);
  return s;
}
function isSolved(s) {
  for (let i = 0; i < 8; i++) if (s.cp[i] !== i || s.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (s.ep[i] !== i || s.eo[i] !== 0) return false;
  return true;
}

/** The cube a facelet string names, or null when it names none a cube can be in. */
function fromFacelets(str) {
  if (typeof str !== 'string' || !/^[URFDLB]{54}$/.test(str)) return null;
  for (let i = 0; i < 6; i++) if (str[9 * i + 4] !== FACES[i]) return null;
  const s = solvedState();
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && str[CORNER_FACELET[i][ori]] !== 'U' && str[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c1 = str[CORNER_FACELET[i][(ori + 1) % 3]], c2 = str[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === str[CORNER_FACELET[i][ori]] && cc[1] === c1 && cc[2] === c2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); s.cp[i] = j; s.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = str[EDGE_FACELET[i][0]], b = str[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); s.ep[i] = j; s.eo[i] = o;
  }
  return s;
}

// ---------------------------------------------------------------- combinatorics

function cnk(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = 0; i < k; i++) s = (s * (n - i)) / (i + 1);
  return Math.round(s);
}
function fact(n) {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}
// Lehmer code of a permutation of 0..n-1.
function permIndex(p) {
  const n = p.length;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    idx = idx * (n - i) + c;
  }
  return idx;
}
function permFromIndex(idx, n, out) {
  const el = [];
  for (let i = 0; i < n; i++) el.push(i);
  for (let i = 0; i < n; i++) {
    const f = fact(n - 1 - i);
    const c = (idx / f) | 0;
    idx %= f;
    out[i] = el.splice(c, 1)[0];
  }
  return out;
}
// Colex rank of the sorted k-subset pos, flipped so the subset holding the
// largest positions ranks 0: the solved E-slice positions [8,9,10,11] are
// slice 0, which is what the phase-1 goal and the pruning tables' origin need.
function combIndex(pos, n) {
  let idx = 0;
  for (let i = 0; i < pos.length; i++) idx += cnk(pos[i], i + 1);
  return cnk(n, pos.length) - 1 - idx;
}
function combFromIndex(idx, n, k, out) {
  let x = cnk(n, k) - 1 - idx;
  for (let i = k; i >= 1; i--) {
    let q = i - 1;
    while (q + 1 <= n - 1 && cnk(q + 1, i) <= x) q++;
    out[i - 1] = q;
    x -= cnk(q, i);
  }
  return out;
}

// ---------------------------------------------------------------- coordinates
// Phase 1: twist (corner orientation, 2187), flip (edge orientation, 2048),
// slice (which 4 of the 12 edge positions hold the E-slice edges FR, FL, BL, BR; 495).
// Phase 2: corner permutation (40320), edge permutation of the 8 U/D edges (40320),
// slice permutation (order of the 4 E edges in the E slice; 24).

function getTwist(s) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + s.co[i];
  return v;
}
function getFlip(s) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + s.eo[i];
  return v;
}
function getSlice(s) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (s.ep[i] >= 8) pos.push(i);
  return combIndex(pos, 12);
}
function getSlicePerm(s) {
  return permIndex([s.ep[8] - 8, s.ep[9] - 8, s.ep[10] - 8, s.ep[11] - 8]);
}
function getCornerPerm(s) {
  return permIndex(s.cp);
}
function getEdgePermUD(s) {
  return permIndex(s.ep.slice(0, 8));
}
function setTwist(s, t) {
  let sum = 0;
  for (let i = 6; i >= 0; i--) { s.co[i] = t % 3; sum += s.co[i]; t = (t / 3) | 0; }
  s.co[7] = (3 - (sum % 3)) % 3;
}
function setFlip(s, f) {
  let sum = 0;
  for (let i = 10; i >= 0; i--) { s.eo[i] = f % 2; sum += s.eo[i]; f = (f / 2) | 0; }
  s.eo[11] = (2 - (sum % 2)) % 2;
}
function setSlice(s, v) {
  const pos = combFromIndex(v, 12, 4, []);
  const inSlice = new Set(pos);
  const rest = [];
  for (let i = 0; i < 12; i++) if (!inSlice.has(i)) rest.push(i);
  for (let i = 0; i < 4; i++) s.ep[pos[i]] = 8 + i;
  for (let i = 0; i < 8; i++) s.ep[rest[i]] = i;
}
function setSlicePerm(s, v) {
  const p = permFromIndex(v, 4, []);
  for (let i = 0; i < 4; i++) s.ep[8 + i] = 8 + p[i];
}
function setCornerPerm(s, v) {
  const p = permFromIndex(v, 8, []);
  for (let i = 0; i < 8; i++) s.cp[i] = p[i];
}
function setEdgePermUD(s, v) {
  const p = permFromIndex(v, 8, []);
  for (let i = 0; i < 8; i++) s.ep[i] = p[i];
}

// ---------------------------------------------------------------- move tables
// Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2 (quarter turns of U/D,
// half turns elsewhere: the subgroup <U, D, R2, F2, L2, B2>).
const P2MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_P2 = new Uint8Array(18);
for (const m of P2MOVES) IN_P2[m] = 1;
const P2POS = new Int8Array(18).fill(-1);
for (let k = 0; k < P2MOVES.length; k++) P2POS[P2MOVES[k]] = k;

const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_CP = 40320, N_EP = 40320, N_SP = 24;
export let twistM, flipM, sliceM, cpM, epM, spM;

function buildMoveTables() {
  twistM = new Int32Array(N_TWIST * 18);
  flipM = new Int32Array(N_FLIP * 18);
  sliceM = new Int32Array(N_SLICE * 18);
  cpM = new Int32Array(N_CP * 10);
  epM = new Int32Array(N_EP * 10);
  spM = new Int32Array(N_SP * 10);
  let s;
  for (let i = 0; i < N_TWIST; i++) {
    for (let m = 0; m < 18; m++) { s = solvedState(); setTwist(s, i); applyMove(s, m); twistM[i * 18 + m] = getTwist(s); }
  }
  for (let i = 0; i < N_FLIP; i++) {
    for (let m = 0; m < 18; m++) { s = solvedState(); setFlip(s, i); applyMove(s, m); flipM[i * 18 + m] = getFlip(s); }
  }
  for (let i = 0; i < N_SLICE; i++) {
    for (let m = 0; m < 18; m++) { s = solvedState(); setSlice(s, i); applyMove(s, m); sliceM[i * 18 + m] = getSlice(s); }
  }
  for (let i = 0; i < N_CP; i++) {
    for (let k = 0; k < 10; k++) { s = solvedState(); setCornerPerm(s, i); applyMove(s, P2MOVES[k]); cpM[i * 10 + k] = getCornerPerm(s); }
  }
  for (let i = 0; i < N_EP; i++) {
    for (let k = 0; k < 10; k++) { s = solvedState(); setEdgePermUD(s, i); applyMove(s, P2MOVES[k]); epM[i * 10 + k] = getEdgePermUD(s); }
  }
  for (let i = 0; i < N_SP; i++) {
    for (let k = 0; k < 10; k++) { s = solvedState(); setSlicePerm(s, i); applyMove(s, P2MOVES[k]); spM[i * 10 + k] = getSlicePerm(s); }
  }
}

// ---------------------------------------------------------------- pruning tables
// Breadth-first distances: phase 1 in (flip, slice) and (twist, slice); phase 2
// in (corner perm, slice perm) and (edge perm, slice perm). 255 means unvisited.
function bfsPrune(size, moves, step) {
  const t = new Uint8Array(size).fill(255);
  const q = new Int32Array(size);
  t[0] = 0;
  q[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const cur = q[head++];
    const d = t[cur];
    for (let k = 0; k < moves.length; k++) {
      const nxt = step(cur, moves[k], k);
      if (t[nxt] === 255) { t[nxt] = d + 1; q[tail++] = nxt; }
    }
  }
  return t;
}

export let p1f, p1t, p2c, p2e;
function buildPruneTables() {
  const all18 = [];
  for (let m = 0; m < 18; m++) all18.push(m);
  p1f = bfsPrune(N_FLIP * N_SLICE, all18, (cur, m) => {
    const slice = cur % N_SLICE, flip = (cur / N_SLICE) | 0;
    return flipM[flip * 18 + m] * N_SLICE + sliceM[slice * 18 + m];
  });
  p1t = bfsPrune(N_TWIST * N_SLICE, all18, (cur, m) => {
    const slice = cur % N_SLICE, twist = (cur / N_SLICE) | 0;
    return twistM[twist * 18 + m] * N_SLICE + sliceM[slice * 18 + m];
  });
  p2c = bfsPrune(N_CP * N_SP, P2MOVES, (cur, m, k) => {
    const sp = cur % N_SP, cp = (cur / N_SP) | 0;
    return cpM[cp * 10 + k] * N_SP + spM[sp * 10 + k];
  });
  p2e = bfsPrune(N_EP * N_SP, P2MOVES, (cur, m, k) => {
    const sp = cur % N_SP, ep = (cur / N_SP) | 0;
    return epM[ep * 10 + k] * N_SP + spM[sp * 10 + k];
  });
}

// ---------------------------------------------------------------- the search
// Phase 1: iterative deepening to the subgroup <U, D, R2, F2, L2, B2> (all corners
// and edges oriented, E-slice edges in the E slice), depth at most 12: any state
// of that subgroup is that close, so a longer phase 1 can never shorten a solution.
// For each phase-1 solution, phase 2 searches inside the moves left. The search
// keeps the shortest solution it finds until the node budget is spent.

const OPP = [3, 4, 5, 0, 1, 2];
function allowedAfter(lastFace, moves) {
  const out = [];
  for (const m of moves) {
    const f = (m / 3) | 0;
    if (lastFace === 6) { out.push(m); continue; }
    if (f === lastFace) continue;
    if (OPP[lastFace] === f && OPP[lastFace] < lastFace) continue;
    out.push(m);
  }
  return out;
}
const ALL18 = [];
for (let m = 0; m < 18; m++) ALL18.push(m);
const NEXT1 = [], NEXT2 = [];
for (let last = 0; last <= 6; last++) {
  NEXT1.push(allowedAfter(last, ALL18));
  NEXT2.push(allowedAfter(last, P2MOVES));
}

const NODE_BUDGET = 20000000;

function replayState(s0, path, d1) {
  const s = cloneState(s0);
  for (let i = 0; i < d1; i++) applyMove(s, path[i]);
  return s;
}

function solveCube(s0) {
  const flip0 = getFlip(s0), twist0 = getTwist(s0), slice0 = getSlice(s0);
  const path = new Int8Array(32);
  let best = null, bestLen = 23, spent = 0, stop = false;

  const dist1 = (flip, twist, slice) => {
    const a = p1f[flip * N_SLICE + slice];
    const b = p1t[twist * N_SLICE + slice];
    return a > b ? a : b;
  };
  const dist2 = (cp, ep, sp) => {
    const a = p2c[cp * N_SP + sp];
    const b = p2e[ep * N_SP + sp];
    return a > b ? a : b;
  };

  function phase2(depth, togo, cp, ep, sp, lastFace) {
    if (++spent > NODE_BUDGET) { stop = true; return false; }
    if (togo === 0) return cp === 0 && ep === 0 && sp === 0;
    if (dist2(cp, ep, sp) > togo) return false;
    const next = NEXT2[lastFace];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      const kk = P2POS[m];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, cpM[cp * 10 + kk], epM[ep * 10 + kk], spM[sp * 10 + kk], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    const st = replayState(s0, path, d1);
    const cp = getCornerPerm(st), ep = getEdgePermUD(st), sp = getSlicePerm(st);
    const lastFace = d1 === 0 ? 6 : ((path[d1 - 1] / 3) | 0);
    const d2min = dist2(cp, ep, sp);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, cp, ep, sp, lastFace)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, lastFace) {
    if (++spent > NODE_BUDGET) { stop = true; return; }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_P2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[lastFace];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, flipM[flip * 18 + m], twistM[twist * 18 + m], sliceM[slice * 18 + m], (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, NODE_BUDGET) };
}

// ---------------------------------------------------------------- driver

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  buildMoveTables();
  buildPruneTables();
  for (const id of readdirSync(I).sort()) {
    const s = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const st = fromFacelets(s);
    if (!st) throw new Error(`${id}/cube.txt names no cube`);
    const { moves } = solveCube(st);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map((m) => MOVE_NAMES[m]).join(' ') + '\n');
  }
}

export { BASIC, solvedState, cloneState, applyMove, applyMoves, isSolved, fromFacelets,
  cnk, fact, permIndex, permFromIndex, combIndex, combFromIndex,
  getTwist, getFlip, getSlice, getSlicePerm, getCornerPerm, getEdgePermUD,
  setTwist, setFlip, setSlice, setSlicePerm, setCornerPerm, setEdgePermUD,
  buildMoveTables, buildPruneTables, solveCube,
  MOVE_NAMES, P2MOVES, N_TWIST, N_FLIP, N_SLICE, N_CP, N_EP, N_SP };
