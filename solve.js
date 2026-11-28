// Fast drop-in for makefun-diff 1.0.0, written from scratch for this bounty.
//
// Rule (from the competition description): a text is cut after every "\n"
// (the only separator; "\r" stays part of its line) and a final line with no
// "\n" is a line too; two lines are equal only when identical as code units,
// newline-or-absence included. The edit script keeps the longest common
// prefix, then the longest common suffix of what is left; between them a
// greedy Myers search keeps, on each diagonal, the path furthest into the
// old text, preferring a deletion when deletion and insertion reach the
// same point, never stepping past either text's end, and following every
// run of equal lines to its end. The patch groups change runs into hunks
// with up to 3 kept lines of context on each side, merging runs at most 6
// kept lines apart, deletions before insertions inside a run, and a line
// with no trailing newline is written with one plus a "%" line after it.
//
// How this module gets there quickly, without copying the reference:
// lines are interned once per case to small integer ids (one Map, shared
// by both texts), so every comparison in the search is one integer
// compare; the search itself runs on flat Int32Array rows, one row per
// edit distance, holding the furthest old-text position per diagonal;
// backtracking replays the same deletion-tie-break from those rows, so
// the script it recovers is exactly the search's first reaching path.
// Nothing is kept between cases: every call builds its own table.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;
const CONTEXT = 3;

// Split one text into interned line ids. `table` maps a line string to its
// id; `pool` holds each distinct line once, at its id. Returns the ids.
function internLines(text, table, pool) {
  const ids = [];
  let start = 0;
  const len = text.length;
  for (;;) {
    const nl = text.indexOf("\n", start);
    if (nl === -1) {
      if (start < len) {
        const line = text.slice(start);
        let id = table.get(line);
        if (id === undefined) {
          id = pool.length;
          table.set(line, id);
          pool.push(line);
        }
        ids.push(id);
      }
      break;
    }
    const line = text.slice(start, nl + 1);
    let id = table.get(line);
    if (id === undefined) {
      id = pool.length;
      table.set(line, id);
      pool.push(line);
    }
    ids.push(id);
    start = nl + 1;
    if (start === len) break;
  }
  return Int32Array.from(ids);
}

// Greedy Myers search over the middle slices a[a0 .. a0+n) and
// b[b0 .. b0+m), returning the edit runs [{kind, count}] in order.
// Runs are recovered by walking the stored frontier rows backwards and
// replaying the forward step choice (deletion wins ties) at each level.
function middleRuns(a, a0, n, b, b0, m) {
  if (n === 0 && m === 0) return [];
  const aa = a.subarray(a0, a0 + n);
  const bb = b.subarray(b0, b0 + m);
  // rows[d] is the frontier after d edits: rows[d][k + d + 2] is the
  // furthest old-text position (lines consumed) on diagonal k, or -1
  // when no path reaches that diagonal with d edits. Two spare -1
  // sentinels on each side make every predecessor index valid, so the
  // loop below needs no bounds checks.
  const rows = [];
  let foundD = -1;
  let foundK = 0;

  // d = 0: the snake from the origin.
  let row = new Int32Array(5);
  row.fill(-1);
  let x = 0;
  while (x < n && x < m && aa[x] === bb[x]) x++;
  row[2] = x;
  rows.push(row);
  if (x === n && x === m) {
    foundD = 0;
  } else {
    outer: for (let d = 1; ; d++) {
      const prev = rows[d - 1];
      const width = 2 * d + 5;
      row = new Int32Array(width);
      row.fill(-1);
      for (let k = -d; k <= d; k += 2) {
        // Deletion candidate: one old line past the (d-1) point on k-1.
        const pxDel = prev[k + d];
        const delX = pxDel >= 0 && pxDel < n ? pxDel + 1 : -1;
        // Insertion candidate: the (d-1) point on k+1, old position kept.
        const pxIns = prev[k + d + 2];
        const insX = pxIns >= 0 && pxIns - (k + 1) < m ? pxIns : -1;
        if (delX < 0 && insX < 0) continue;
        // Furthest into the old text wins; a tie goes to the deletion.
        let nx = delX >= insX ? delX : insX;
        let y = nx - k;
        while (nx < n && y < m && aa[nx] === bb[y]) {
          nx++;
          y++;
        }
        row[k + d + 2] = nx;
        if (nx === n && y === m) {
          foundD = d;
          foundK = k;
          rows.push(row);
          break outer;
        }
      }
      rows.push(row);
    }
  }

  // Walk back from the reaching point, replaying each step's choice.
  const rev = [];
  let k = foundK;
  x = n;
  for (let d = foundD; d >= 1; d--) {
    const prev = rows[d - 1];
    const pxDel = prev[k + d];
    const delX = pxDel >= 0 && pxDel < n ? pxDel + 1 : -1;
    const pxIns = prev[k + d + 2];
    const insX = pxIns >= 0 && pxIns - (k + 1) < m ? pxIns : -1;
    const byDeletion = delX >= 0 && delX >= insX;
    const preX = byDeletion ? delX : insX;
    const snake = x - preX;
    if (snake > 0) rev.push(KEEP, snake);
    rev.push(byDeletion ? DELETE : INSERT, 1);
    const pk = byDeletion ? k - 1 : k + 1;
    x = prev[pk + d + 1];
    k = pk;
  }
  if (x > 0) rev.push(KEEP, x);

  // Reverse the walk into forward runs, merging neighbours of one kind.
  const runs = [];
  for (let i = rev.length - 2; i >= 0; i -= 2) {
    const kind = rev[i];
    const count = rev[i + 1];
    const last = runs.length - 1;
    if (last >= 0 && runs[last].kind === kind) runs[last].count += count;
    else runs.push({ kind, count });
  }
  return runs;
}

/** makefun-diff 1.0.0's answer for one case's input { old, new }. */
export function run(input) {
  if (
    input === null ||
    typeof input !== "object" ||
    typeof input.old !== "string" ||
    typeof input.new !== "string"
  ) {
    throw new TypeError("diff: the input is { old, new }, two strings");
  }
  const table = new Map();
  const pool = [];
  const a = internLines(input.old, table, pool);
  const b = internLines(input.new, table, pool);
  const n = a.length;
  const m = b.length;

  // Longest common prefix, then longest common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < n - prefix &&
    suffix < m - prefix &&
    a[n - 1 - suffix] === b[m - 1 - suffix]
  ) {
    suffix++;
  }

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  const mid = middleRuns(a, prefix, n - prefix - suffix, b, prefix, m - prefix - suffix);
  for (const r of mid) runs.push(r);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // Change runs: stretches of deletions/insertions between kept lines.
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

  // Hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [
    `makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`,
  ];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    const emit = (op, line) =>
      out.push(line.endsWith("\n") ? op + line : op + line + "\n%\n");
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) emit("=", pool[a[at]]);
      for (let i = 0; i < c.dels; i++) emit("-", pool[a[c.o + i]]);
      for (let i = 0; i < c.ins; i++) emit("+", pool[b[c.p + i]]);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) emit("=", pool[a[at]]);
  }
  return out.join("");
}
