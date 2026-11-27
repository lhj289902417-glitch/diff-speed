// solve.js — a faster drop-in for makefun-diff 1.0.0 (MIT).
//
// Written from the rule stated in the house baseline's vendor/makefun-diff/index.js header
// (make.fun's own line diff, derived from jsdiff 9.0.0's Myers line diff):
//   - Lines: a text is cut after every "\n" (the only separator; "\r" is part of its line),
//     and a last line with no "\n" is a line too. Two lines are equal only when they are the
//     same code units, their "\n" (or its absence) included.
//   - Edit script: the common prefix of lines is kept, then the common suffix of the lines
//     left; between them Myers's greedy search from the first lines, keeping on each diagonal
//     the path reaching furthest into the old text, deletion preferred over insertion on ties,
//     never past either text's end, no edge-diagonal pruning, every run of equal lines
//     followed as far as it goes; the first path to reach both ends is the script.
//   - Patch: "makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I", then per hunk
//     "@ os ol ns nl" and one line per covered line ("=", "-" or "+"); each run of changes
//     lists deletions before insertions, up to 3 kept lines before/after, runs at most 6 kept
//     lines apart share a hunk; a line ending its text with no newline is written with one
//     and followed by a "%" line; identical texts give the header line alone.
//
// Speed, against that reference: lines are interned once to integer ids (one Map lookup per
// line), so the Myers inner loop compares integers; the search keeps only Int32Array V
// histories (one per edit distance d, diagonal k at index k+d+2) and backtracks from the end
// to rebuild the exact same script — no per-step object allocation, no linked-list path;
// the patch is built by array push + one join. Nothing is cached between cases.

/** The patch's first word. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** Run kinds, as the patch writes them. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** No-line sentinel for a V entry: the diagonal was unreachable at that edit distance. */
const UNREACHABLE = -1;

/**
 * A text's lines as integer ids. Lines are cut after every "\n"; a last line with no "\n"
 * is a line too. Equal lines (same code units, newline included) share one id, so the
 * Myers loop compares integers. lineById[id] is the line's string, for the patch output.
 */
function tokenizeIds(text, idByLine, lineById) {
  const ids = [];
  let start = 0;
  for (;;) {
    const nl = text.indexOf('\n', start);
    if (nl === -1) {
      if (start < text.length) {
        const line = text.slice(start);
        let id = idByLine.get(line);
        if (id === undefined) {
          id = lineById.length;
          idByLine.set(line, id);
          lineById.push(line);
        }
        ids.push(id);
      }
      break;
    }
    const line = text.slice(start, nl + 1);
    let id = idByLine.get(line);
    if (id === undefined) {
      id = lineById.length;
      idByLine.set(line, id);
      lineById.push(line);
    }
    ids.push(id);
    start = nl + 1;
  }
  return Int32Array.from(ids);
}

/**
 * The runs of the edit script of A[0..N) into B[0..M): [{ kind, count }], in order.
 * The forward search stores, for each edit distance d, the furthest old-line count reached
 * on every diagonal; the backtrack from (N, M) replays the same choices (deletion preferred
 * on ties, a move past either end no candidate), so the script is the reference's.
 */
function myersRuns(A, B, N, M) {
  // Vs[d]: Int32Array(2d+5); diagonal k lives at index k+d+2. Slots 0, 1, 2d+3, 2d+4 are
  // padding for diagonals out of range at that d and stay UNREACHABLE; every other slot is
  // written by the d loop. A fresh Int32Array is zero-filled, so the padding is set by hand.
  const Vs = [];

  // d = 0: the snake from the first lines.
  let Vc = new Int32Array(5);
  Vc[0] = UNREACHABLE;
  Vc[1] = UNREACHABLE;
  Vc[3] = UNREACHABLE;
  Vc[4] = UNREACHABLE;
  let x = 0;
  let y = 0;
  while (x < N && y < M && A[x] === B[y]) {
    ++x;
    ++y;
  }
  Vc[2] = x;
  Vs.push(Vc);
  if (x === N && y === M) return [];

  let D = -1;
  for (let d = 1; ; ++d) {
    const Vp = Vs[d - 1];
    Vc = new Int32Array(2 * d + 5);
    Vc[0] = UNREACHABLE;
    Vc[1] = UNREACHABLE;
    Vc[2 * d + 3] = UNREACHABLE;
    Vc[2 * d + 4] = UNREACHABLE;
    let done = false;
    // k from -d to d in steps of 2; j = k+d+2 is Vc's index for k. Vp[j-2] is the deletion
    // predecessor (diagonal k-1), Vp[j] the insertion predecessor (diagonal k+1).
    for (let j = 2, k = -d; k <= d; k += 2, j += 2) {
      const x1 = Vp[j - 2];
      const x2 = Vp[j];
      // A deletion is a candidate only while an old line is left (x1 < N); an insertion
      // only while a new line is left (x2 - (k+1) < M). The candidate further into the old
      // text wins, the deletion when both reach one point; -1 means no candidate.
      const delX = x1 >= 0 && x1 < N ? x1 + 1 : -1;
      const insX = x2 >= 0 && x2 - k - 1 < M ? x2 : -1;
      let xx = delX >= insX ? delX : insX;
      if (xx < 0) {
        Vc[j] = UNREACHABLE;
        continue;
      }
      let yy = xx - k;
      while (xx < N && yy < M && A[xx] === B[yy]) {
        ++xx;
        ++yy;
      }
      Vc[j] = xx;
      if (xx === N && yy === M) {
        D = d;
        done = true;
        break;
      }
    }
    Vs.push(Vc);
    if (done) break;
  }

  // Backtrack from (N, M) on diagonal N-M, replaying the forward choices.
  // segs is flat [kind, count, ...] in reverse order: snake, move, snake, move, ...
  const segs = [];
  x = N;
  y = M;
  let k = N - M;
  for (let d = D; d >= 1; --d) {
    const Vp = Vs[d - 1];
    const x1 = Vp[k + d]; // diagonal k-1 at index (k-1)+(d-1)+2
    const x2 = Vp[k + d + 2]; // diagonal k+1 at index (k+1)+(d-1)+2
    const delX = x1 >= 0 && x1 < N ? x1 + 1 : -1;
    const insX = x2 >= 0 && x2 - k - 1 < M ? x2 : -1;
    let del;
    let px;
    let py;
    if (delX >= 0 && (insX < 0 || delX >= insX)) {
      del = true;
      px = x1;
      py = x1 - (k - 1);
    } else if (insX >= 0) {
      del = false;
      px = x2;
      py = x2 - (k + 1);
    } else {
      throw new Error('makefun-diff: the backtrack lost the path');
    }
    const mx = del ? px + 1 : px;
    const snake = x - mx;
    if (snake > 0) segs.push(KEEP, snake);
    segs.push(del ? DELETE : INSERT, 1);
    x = px;
    y = py;
    k = del ? k - 1 : k + 1;
  }
  if (x > 0) segs.push(KEEP, x);

  // Reverse, merging runs of one kind (a zero-length snake between two moves of one kind
  // is one run, as the reference's path merging does).
  const runs = [];
  for (let i = segs.length - 2; i >= 0; i -= 2) {
    const kind = segs[i];
    const count = segs[i + 1];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function pushWritten(out, op, line) {
  if (line.charCodeAt(line.length - 1) === 10) {
    out.push(op, line);
  } else {
    out.push(op, line, '\n%\n');
  }
}

/** make.fun's own patch of input.old into input.new, as one JSON string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const lineById = [];
  const idByLine = new Map();
  const A = tokenizeIds(input.old, idByLine, lineById);
  const B = tokenizeIds(input.new, idByLine, lineById);
  const n = A.length;
  const m = B.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) ++prefix;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) ++suffix;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...myersRuns(A.subarray(prefix, n - suffix), B.subarray(prefix, m - suffix), n - prefix - suffix, m - prefix - suffix));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; ++at) pushWritten(out, '=', lineById[A[at]]);
      for (let i = 0; i < c.dels; ++i) pushWritten(out, '-', lineById[A[c.o + i]]);
      for (let i = 0; i < c.ins; ++i) pushWritten(out, '+', lineById[B[c.p + i]]);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; ++at) pushWritten(out, '=', lineById[A[at]]);
  }
  return out.join('');
}
