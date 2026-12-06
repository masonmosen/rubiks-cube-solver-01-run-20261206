// Starlight Salvage? No — a Rubik's Cube solver for make.fun
// rubiks-cube-solver-01-run-20261206. Two-phase (Kociemba) solver, written
// from scratch: cubie model, coordinate move tables and pruning tables
// computed at startup, IDA* search in each phase, deterministic (no clock,
// no randomness, fixed node budgets) so two runs write identical bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Faces U R F D L B, corners URF UFL ULB UBR DFR DLF DBL DRB, edges
// UR UF UL UB DR DF DL DB FR FL BL BR. A move number is face*3 + power
// (0 quarter, 1 half, 2 counter-quarter). The six face turns as cubie
// permutations and orientation changes (the competition's cube model).
const FACES = 'URFDLB';
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// Facelet indices of each corner (three facelets) and each edge (two),
// in Kociemba's 54-letter order (U R F D L B, nine facelets a face).
const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// A cube in cubie form.
class Cube {
  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  clone() {
    const c = new Cube();
    c.cp = this.cp.slice(); c.co = this.co.slice();
    c.ep = this.ep.slice(); c.eo = this.eo.slice();
    return c;
  }
  // Apply one face turn (the BASIC entry), in place.
  faceTurn(face) {
    const m = BASIC[face];
    const cp = new Array(8), co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + m.co[to]) % 3;
    }
    const ep = new Array(12), eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + m.eo[to]) % 2;
    }
    this.cp = cp; this.co = co; this.ep = ep; this.eo = eo;
    return this;
  }
  // Apply move number m (face*3 + power), in place.
  turn(m) {
    const face = (m / 3) | 0;
    for (let k = 0; k <= m % 3; k++) this.faceTurn(face);
    return this;
  }
  apply(moves) {
    for (const m of moves) this.turn(m);
    return this;
  }
  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
  // The cube a 54-letter facelet string names, or null.
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]];
      const b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    return c;
  }
}

// ------------------------------------------------------- coordinate helpers
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const C = (n, k) => {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
};

// Corner orientation as a number 0..2186 (base 3 over the first 7 corners).
const coToTwist = (co) => {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
};
const twistToCo = (t) => {
  const co = new Array(8);
  let s = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = t % 3;
    s += co[i];
    t = (t / 3) | 0;
  }
  co[7] = (3 - (s % 3)) % 3;
  return co;
};
// Edge orientation as a number 0..2047 (base 2 over the first 11 edges).
const eoToFlip = (eo) => {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
};
const flipToEo = (f) => {
  const eo = new Array(12);
  let s = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = f % 2;
    s += eo[i];
    f = (f / 2) | 0;
  }
  eo[11] = (2 - (s % 2)) % 2;
  return eo;
};
// The slice coordinate: which 4 edge positions the four E-slice edges
// (FR, FL, BL, BR, pieces 8..11) occupy. Ranked so that the solved set
// {8,9,10,11} is 0. positionsToSlice takes the sorted 4 positions.
const positionsToSlice = (p) => {
  // Lexicographic rank of the 4-combination, then reversed.
  const rank = C(p[0], 1) + C(p[1], 2) + C(p[2], 3) + C(p[3], 4);
  return 494 - rank;
};
const sliceToPositions = (s) => {
  let rank = 494 - s;
  const p = [0, 0, 0, 0];
  for (let k = 4; k >= 1; k--) {
    let v = k - 1;
    while (C(v + 1, k) <= rank) v++;
    p[k - 1] = v;
    rank -= C(v, k);
  }
  return p;
};
// A permutation of n distinct pieces as a Lehmer-code index 0..n!-1.
const permToIndex = (perm) => {
  const n = perm.length;
  let idx = 0;
  const used = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let v = 0; v < perm[i]; v++) if (!used[v]) smaller++;
    idx += smaller * FACT[n - 1 - i];
    used[perm[i]] = true;
  }
  return idx;
};
const indexToPerm = (idx, n) => {
  const perm = new Array(n);
  const avail = [];
  for (let v = 0; v < n; v++) avail.push(v);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (idx / f) | 0;
    idx -= d * f;
    perm[i] = avail.splice(d, 1)[0];
  }
  return perm;
};

// Coordinates of a cube: twist, flip, slice (phase 1); cornPerm,
// edgePermUD (the 8 U/D edges among positions 0..7), edgePermE (the 4
// E edges among positions 8..11) (phase 2).
const coords1 = (cube) => ({
  twist: coToTwist(cube.co),
  flip: eoToFlip(cube.eo),
  // positions of pieces 8..11 (the E-slice edges)
  slice: positionsToSlice(cube.ep.map((p, i) => (p >= 8 ? i : -1)).filter((i) => i >= 0).sort((a, b) => a - b)),
});
const coords2 = (cube) => ({
  // corner permutation, pieces 0..7 at positions 0..7
  cornPerm: permToIndex(cube.cp),
  // the 8 U/D edges (pieces 0..7) at positions 0..7
  edgePermUD: permToIndex(cube.ep.slice(0, 8)),
  // the 4 E edges (pieces 8..11) at positions 8..11, renumbered 0..3
  edgePermE: permToIndex(cube.ep.slice(8, 12).map((p) => p - 8)),
});

// ------------------------------------------------------------ move tables
// The 18 moves as (face, power). Phase 2 uses only the 10 moves that keep
// the cube inside H: U, U2, U', D, D2, D', R2, L2, F2, B2.
const MOVES18 = [];
for (let face = 0; face < 6; face++) for (let p = 0; p < 3; p++) MOVES18.push(face * 3 + p);
const MOVES10 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U U2 U' D D2 D' R2 L2 F2 B2

// Build a cube with the given corner orientation (and identity elsewhere).
const cubeWithTwist = (t) => {
  const c = new Cube();
  c.co = twistToCo(t);
  return c;
};
const cubeWithFlip = (f) => {
  const c = new Cube();
  c.eo = flipToEo(f);
  return c;
};
// Build a cube whose E-slice edges (pieces 8..11) sit at the positions the
// slice coordinate names, in order, and the rest in order elsewhere.
const cubeWithSlice = (s) => {
  const c = new Cube();
  const pos = sliceToPositions(s);
  const isE = new Array(12).fill(false);
  for (const p of pos) isE[p] = true;
  let e = 8, u = 0;
  for (let i = 0; i < 12; i++) c.ep[i] = isE[i] ? e++ : u++;
  return c;
};

function buildMoveTables() {
  const twistMove = new Array(2187);
  for (let t = 0; t < 2187; t++) {
    const row = new Array(18);
    for (let mi = 0; mi < 18; mi++) {
      const c = cubeWithTwist(t);
      c.turn(MOVES18[mi]);
      row[mi] = coToTwist(c.co);
    }
    twistMove[t] = row;
  }
  const flipMove = new Array(2048);
  for (let f = 0; f < 2048; f++) {
    const row = new Array(18);
    for (let mi = 0; mi < 18; mi++) {
      const c = cubeWithFlip(f);
      c.turn(MOVES18[mi]);
      row[mi] = eoToFlip(c.eo);
    }
    flipMove[f] = row;
  }
  const sliceMove = new Array(495);
  for (let s = 0; s < 495; s++) {
    const row = new Array(18);
    for (let mi = 0; mi < 18; mi++) {
      const c = cubeWithSlice(s);
      c.turn(MOVES18[mi]);
      row[mi] = coords1(c).slice;
    }
    sliceMove[s] = row;
  }
  const cornPermMove = new Array(40320);
  for (let i = 0; i < 40320; i++) {
    const row = new Array(10);
    for (let mi = 0; mi < 10; mi++) {
      const c = new Cube();
      c.cp = indexToPerm(i, 8);
      c.turn(MOVES10[mi]);
      row[mi] = permToIndex(c.cp);
    }
    cornPermMove[i] = row;
  }
  const edgePermUDMove = new Array(40320);
  for (let i = 0; i < 40320; i++) {
    const row = new Array(10);
    for (let mi = 0; mi < 10; mi++) {
      const c = new Cube();
      c.ep = indexToPerm(i, 8).concat([8, 9, 10, 11]);
      c.turn(MOVES10[mi]);
      row[mi] = permToIndex(c.ep.slice(0, 8));
    }
    edgePermUDMove[i] = row;
  }
  const edgePermEMove = new Array(24);
  for (let i = 0; i < 24; i++) {
    const row = new Array(10);
    for (let mi = 0; mi < 10; mi++) {
      const c = new Cube();
      c.ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(indexToPerm(i, 4).map((p) => p + 8));
      c.turn(MOVES10[mi]);
      row[mi] = permToIndex(c.ep.slice(8, 12).map((p) => p - 8));
    }
    edgePermEMove[i] = row;
  }
  return { twistMove, flipMove, sliceMove, cornPermMove, edgePermUDMove, edgePermEMove };
}

// Breadth-first pruning table: distance from 0 over the given move table.
function buildPruning(moveTable, size, moveCount) {
  const prun = new Int8Array(size).fill(-1);
  prun[0] = 0;
  let depth = 0;
  let frontier = [0];
  while (frontier.length) {
    depth++;
    const next = [];
    for (const s of frontier) {
      for (let mi = 0; mi < moveCount; mi++) {
        const ns = moveTable[s][mi];
        if (prun[ns] < 0) {
          prun[ns] = depth;
          next.push(ns);
        }
      }
    }
    frontier = next;
  }
  return prun;
}

// Breadth-first pruning over a PAIR of coordinates (a, b), indexed
// a*sizeB + b. Captures how the two coordinates interact, so the bound is
// far tighter than the max of the two separate tables.
function buildPruning2(moveTableA, sizeA, moveTableB, sizeB, moveCount) {
  const size = sizeA * sizeB;
  const prun = new Int8Array(size).fill(-1);
  prun[0] = 0;
  let depth = 0;
  let frontier = [0];
  while (frontier.length) {
    depth++;
    const next = [];
    for (const s of frontier) {
      const a = (s / sizeB) | 0;
      const b = s % sizeB;
      for (let mi = 0; mi < moveCount; mi++) {
        const ns = moveTableA[a][mi] * sizeB + moveTableB[b][mi];
        if (prun[ns] < 0) {
          prun[ns] = depth;
          next.push(ns);
        }
      }
    }
    frontier = next;
  }
  return prun;
}

// ------------------------------------------------------------------ search
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of U R F D L B

// IDA* that collects up to maxSolutions distinct solutions, at most
// perDepth per depth level, at increasing depths. Used for phase 1:
// several phase-1 routes lead to very different phase-2 lengths, and a
// longer phase 1 often buys a much shorter phase 2, so the best total
// rarely comes from the shortest phase 1 alone.
function idaStarSolutions(coords, moveTables, hFn, moves, maxDepth, nodeBudget, maxSolutions, perDepth) {
  const n = coords.length;
  const nMoves = moves.length;
  const cur = coords.slice();
  const path = [];
  const solutions = [];
  let nodes = 0;
  let limit = 0;
  let depthStartCount = 0;
  function dfs(depth, prevFace, prevPrevFace) {
    if (solutions.length >= maxSolutions) return true;
    if (solutions.length - depthStartCount >= perDepth) return true;
    if (nodes >= nodeBudget) return true;
    nodes++;
    const hv = hFn(cur);
    if (hv === 0) {
      solutions.push(path.slice());
      return solutions.length >= maxSolutions || solutions.length - depthStartCount >= perDepth;
    }
    if (depth + hv > limit) return false;
    for (let mi = 0; mi < nMoves; mi++) {
      const m = moves[mi];
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (prevFace >= 0 && face === OPP[prevFace] && prevPrevFace === face) continue;
      const saved = new Array(n);
      for (let i = 0; i < n; i++) {
        saved[i] = cur[i];
        cur[i] = moveTables[i][cur[i]][mi];
      }
      path.push(m);
      const stop = dfs(depth + 1, face, prevFace);
      path.pop();
      for (let i = 0; i < n; i++) cur[i] = saved[i];
      if (stop) return true;
    }
    return false;
  }
  for (let i = 0; i < n; i++) cur[i] = coords[i];
  const h0 = hFn(cur);
  for (limit = h0; limit <= maxDepth && solutions.length < maxSolutions; limit++) {
    path.length = 0;
    for (let i = 0; i < n; i++) cur[i] = coords[i];
    depthStartCount = solutions.length;
    dfs(0, -1, -1);
    if (nodes >= nodeBudget) break;
  }
  return solutions;
}

// IDA* over coordinate tables. coords: starting coordinate values;
// moveTables[i][state][mi] is the next state of coordinate i under moves[mi];
// hFn(cur) is a lower bound on the moves left (admissible).
// Deterministic: no clock, no randomness, a fixed node budget shared by all
// depths. Returns the move list, or null when the budget or maxDepth runs out.
function idaStar(coords, moveTables, hFn, moves, maxDepth, nodeBudget) {
  const n = coords.length;
  const nMoves = moves.length;
  const cur = coords.slice();
  const path = [];
  let nodes = 0;
  let limit = 0;
  function dfs(depth, prevFace, prevPrevFace) {
    if (nodes >= nodeBudget) return false;
    nodes++;
    const hv = hFn(cur);
    if (hv === 0) return true;
    if (depth + hv > limit) return false;
    for (let mi = 0; mi < nMoves; mi++) {
      const m = moves[mi];
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (prevFace >= 0 && face === OPP[prevFace] && prevPrevFace === face) continue;
      // Save/restore must be per call: a shared buffer is overwritten by
      // the recursive call before the parent restores from it.
      const saved = new Array(n);
      for (let i = 0; i < n; i++) {
        saved[i] = cur[i];
        cur[i] = moveTables[i][cur[i]][mi];
      }
      path.push(m);
      if (dfs(depth + 1, face, prevFace)) return true;
      path.pop();
      for (let i = 0; i < n; i++) cur[i] = saved[i];
      if (nodes >= nodeBudget) return false;
    }
    return false;
  }
  for (let i = 0; i < n; i++) cur[i] = coords[i];
  const h0 = hFn(cur);
  for (limit = h0; limit <= maxDepth; limit++) {
    path.length = 0;
    for (let i = 0; i < n; i++) cur[i] = coords[i];
    if (dfs(0, -1, -1)) {
      if (process.env.RUBIKS_DEBUG) console.error('idaStar solved at depth ' + limit + ' nodes=' + nodes);
      return path.slice();
    }
    if (nodes >= nodeBudget) {
      if (process.env.RUBIKS_DEBUG) console.error('idaStar budget out at limit ' + limit + ' nodes=' + nodes);
      break;
    }
  }
  if (process.env.RUBIKS_DEBUG) console.error('idaStar failed maxDepth=' + maxDepth + ' nodes=' + nodes);
  return null;
}

// Tables, built once at startup.
let T = null;
function tables() {
  if (T) return T;
  const mt = buildMoveTables();
  const twistPrun = buildPruning(mt.twistMove, 2187, 18);
  const flipPrun = buildPruning(mt.flipMove, 2048, 18);
  const slicePrun = buildPruning(mt.sliceMove, 495, 18);
  const cornPermPrun = buildPruning(mt.cornPermMove, 40320, 10);
  const edgePermUDPrun = buildPruning(mt.edgePermUDMove, 40320, 10);
  const edgePermEPrun = buildPruning(mt.edgePermEMove, 24, 10);
  // Combined pair tables: the bound that actually prunes.
  const flipSlicePrun = buildPruning2(mt.flipMove, 2048, mt.sliceMove, 495, 18);
  const edgeUDEPrun = buildPruning2(mt.edgePermUDMove, 40320, mt.edgePermEMove, 24, 10);
  const cornEdgeEPrun = buildPruning2(mt.cornPermMove, 40320, mt.edgePermEMove, 24, 10);
  T = {
    mt, twistPrun, flipPrun, slicePrun,
    cornPermPrun, edgePermUDPrun, edgePermEPrun,
    flipSlicePrun, edgeUDEPrun, cornEdgeEPrun,
  };
  return T;
}

// Solve one cube. Returns the move list (move numbers), or null.
// Tries several phase-1 routes and keeps the shortest total.
function solveCube(cube) {
  const t = tables();
  const c1 = coords1(cube);
  const dbg = !!process.env.RUBIKS_DEBUG;
  const h1 = (cur) => Math.max(t.twistPrun[cur[0]], t.flipSlicePrun[cur[1] * 495 + cur[2]]);
  const h2 = (cur) => Math.max(t.cornPermPrun[cur[0]], t.edgeUDEPrun[cur[1] * 24 + cur[2]], t.cornEdgeEPrun[cur[0] * 24 + cur[2]]);
  const solvePhase2 = (mid) => {
    const c2 = coords2(mid);
    return idaStar(
      [c2.cornPerm, c2.edgePermUD, c2.edgePermE],
      [t.mt.cornPermMove, t.mt.edgePermUDMove, t.mt.edgePermEMove],
      h2, MOVES10, 20, 20000000,
    );
  };
  if (dbg) console.error('start coords twist=' + c1.twist + ' flip=' + c1.flip + ' slice=' + c1.slice + ' h=' + h1([c1.twist, c1.flip, c1.slice]));
  if (c1.twist === 0 && c1.flip === 0 && c1.slice === 0) {
    // Already in H: phase 2 only.
    const p2 = solvePhase2(cube);
    if (dbg) console.error('phase2-only result: ' + (p2 ? p2.length + ' moves' : 'null'));
    return p2;
  }
  // Collect phase-1 routes across depths (at most 2 per depth, up to 6
  // total); a longer phase 1 often buys a much shorter phase 2, so the
  // best total rarely comes from the shortest phase 1 alone.
  const p1s = idaStarSolutions(
    [c1.twist, c1.flip, c1.slice],
    [t.mt.twistMove, t.mt.flipMove, t.mt.sliceMove],
    h1, MOVES18, 15, 10000000, 30, 5,
  );
  if (dbg) console.error('phase1 routes: ' + p1s.length + ' (' + p1s.map((p) => p.length).join(',') + ' moves)');
  if (p1s.length === 0) return null;
  let best = null;
  for (const p1 of p1s) {
    const mid = cube.clone().apply(p1);
    const p2 = solvePhase2(mid);
    if (!p2) continue;
    const total = p1.concat(p2);
    if (!best || total.length < best.length) best = total;
    if (dbg) console.error('  route p1=' + p1.length + ' p2=' + p2.length + ' total=' + total.length);
    // A total at or under 20 is already strong; stop early.
    if (best && best.length <= 20) break;
  }
  if (dbg) console.error('best total: ' + (best ? best.length + ' moves' : 'null'));
  return best;
}

// ---------------------------------------------------------------------- main
// Exported for self-test (node --input-type=module -e "import ...").
export { Cube, coords1, coords2, tables, idaStar, MOVES10, MOVES18, moveName, solveCube };

if (process.argv[1] && process.argv[1].endsWith('main.ts')) {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (const id of readdirSync(I).sort()) {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const cube = Cube.fromFacelets(facelets);
    let text = '\n';
    if (cube) {
      const moves = solveCube(cube);
      if (moves) text = moves.map(moveName).join(' ') + '\n';
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), text);
  }
}
