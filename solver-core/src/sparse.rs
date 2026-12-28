//! solverExactValues for a group of positions that lead back to each other: V(i) = cost(i) + sum of p V(j), by elimination in sparse rows, and in a full matrix at the end.

use crate::work::{End, FULL, MERGE, Talk};

const FULL_MAX: usize = 2000;
const FULL_FILL: f64 = 0.02;

/// A heap of (score, position) that moves its entries just as the one in the JavaScript does: which of two equal scores comes first depends on that.
#[derive(Default)]
struct Heap { key: Vec<f64>, id: Vec<u32> }
impl Heap {
    fn push(&mut self, key: f64, id: u32) {
        let mut n = self.key.len(); self.key.push(key); self.id.push(id);
        while n > 0 { let up = (n - 1) >> 1; if self.key[up] <= key { break; } self.key[n] = self.key[up]; self.id[n] = self.id[up]; n = up; }
        self.key[n] = key; self.id[n] = id;
    }
    fn pop(&mut self) -> (f64, u32) {
        let top = (self.key[0], self.id[0]); let (last, id) = (self.key.pop().unwrap(), self.id.pop().unwrap()); let size = self.key.len();
        if size > 0 {
            let mut n = 0;
            loop { let mut c = 2 * n + 1; if c >= size { break; } if c + 1 < size && self.key[c + 1] < self.key[c] { c += 1; } if self.key[c] >= last { break; } self.key[n] = self.key[c]; self.id[n] = self.id[c]; n = c; }
            self.key[n] = last; self.id[n] = id;
        }
        top
    }
}

/// rows[i]: the positions that i leads to (never i itself; one can be there twice, where its chance is too small for a number) and the chances. cost[i]: what its step costs, with what leads out of the group.
pub async fn exact_values(talk: &Talk, rows: Vec<Vec<(u32, f64)>>, cost: &[f64]) -> Result<Vec<f64>, End> {
    let n = rows.len(); let mut v = vec![0.0; n]; let mut rhs = cost.to_vec(); let mut gone = vec![false; n]; let mut filled = 0i64;
    let mut rows: Vec<Vec<(u32, f64)>> = rows.into_iter().map(|mut r| { r.sort_by_key(|e| e.0); let mut m = 0; for k in 0..r.len() { let (j, q) = r[k]; if m > 0 && r[m - 1].0 == j { r[m - 1].1 -= q; } else { r[m] = (j, -q); m += 1; } } r.truncate(m); filled += m as i64; r }).collect();
    let mut left = n; let mut order: Vec<usize> = Vec::new();
    let full = |left: usize, filled: i64| left <= FULL_MAX && filled as f64 >= FULL_FILL * left as f64 * left as f64;
    if left > 0 && !full(left, filled) {
        // users: the rows that mention a position. (No row is in one of them twice: a row that gets an entry did not have it.)
        let mut users: Vec<Vec<u32>> = vec![Vec::new(); n]; for (i, r) in rows.iter().enumerate() { for e in r { users[e.0 as usize].push(i as u32); } }
        let mut heap = Heap::default(); let score = |users: &[Vec<u32>], rows: &[Vec<(u32, f64)>], i: usize| (users[i].len() * rows[i].len()) as u64 as f64;
        for i in 0..n { heap.push(score(&users, &rows, i), i as u32); }
        let mut merged: Vec<(u32, f64)> = Vec::new();
        while left > 0 && !full(left, filled) {
            let (key, i) = heap.pop(); let i = i as usize; if gone[i] { continue; }
            let now = score(&users, &rows, i); if now > key { heap.push(now, i as u32); continue; }
            // Eliminate i: it goes into every row that mentions it.
            let own = std::mem::take(&mut rows[i]); gone[i] = true; left -= 1; order.push(i); filled -= own.len() as i64; let mut steps = 0;
            for r in std::mem::take(&mut users[i]) {
                let row = &rows[r as usize]; steps += row.len() + own.len(); let at = row.binary_search_by_key(&(i as u32), |e| e.0).expect("a row that mentions it"); let f = row[at].1;
                let (mut x, mut y, mut diag) = (0, 0, 1.0f64); merged.clear();
                while x < row.len() || y < own.len() {
                    if x == at { x += 1; continue; }
                    if y < own.len() && own[y].0 == r { diag -= f * own[y].1; y += 1; continue; }
                    let ja = if x < row.len() { row[x].0 } else { u32::MAX }; let jb = if y < own.len() { own[y].0 } else { u32::MAX };
                    if ja < jb { merged.push(row[x]); x += 1; } else if ja > jb { merged.push((jb, -f * own[y].1)); users[jb as usize].push(r); y += 1; } else { merged.push((ja, row[x].1 - f * own[y].1)); x += 1; y += 1; }
                }
                // (One less in filled than there are, as the JavaScript counts: when the full matrix begins goes by it, and with it the last bits.)
                let mut b = rhs[r as usize] - f * rhs[i];
                if !(diag > 1e-12) { b = f64::INFINITY; diag = 1.0; }
                if diag != 1.0 { let inv = 1.0 / diag; for e in &mut merged { e.1 *= inv; } b *= inv; }
                rhs[r as usize] = b; filled += merged.len() as i64 - row.len() as i64 - 1; let row = &mut rows[r as usize]; row.clear(); row.extend_from_slice(&merged);
            }
            for e in &own { let list = &mut users[e.0 as usize]; let k = list.iter().position(|&r| r as usize == i).expect("a row that mentions it"); list.swap_remove(k); }
            rows[i] = own; talk.spend_and_look(MERGE * steps as f64).await?;
        }
    }
    if left > 0 { whole(talk, &rows, &rhs, &gone, left, &mut v).await?; }
    for &i in order.iter().rev() { let mut x = rhs[i]; for &(j, q) in &rows[i] { x -= q * v[j as usize]; } v[i] = x; }
    Ok(v)
}

/// The full matrix of what is left.
async fn whole(talk: &Talk, rows: &[Vec<(u32, f64)>], rhs: &[f64], gone: &[bool], size: usize, v: &mut [f64]) -> Result<(), End> {
    let ids: Vec<usize> = (0..rows.len()).filter(|&i| !gone[i]).collect(); let mut at = vec![0usize; rows.len()]; for (k, &i) in ids.iter().enumerate() { at[i] = k; }
    let mut a = vec![0.0f64; size * size]; let (mut b, mut x) = (vec![0.0f64; size], vec![0.0f64; size]); let (mut full, mut cols) = (vec![0i64; size], vec![0i64; size]); let mut out = vec![false; size]; let mut seq = Vec::with_capacity(size); let mut pivots: Vec<(usize, f64)> = Vec::new();
    for (r, &i) in ids.iter().enumerate() { a[r * size + r] = 1.0; for &(j, q) in &rows[i] { let c = at[j as usize]; a[r * size + c] = q; full[r] += 1; cols[c] += 1; } b[r] = rhs[i]; }
    for _ in 0..size {
        let (mut k, mut best) = (0, i64::MAX); for r in 0..size { if out[r] { continue; } let score = full[r] * cols[r]; if score < best { best = score; k = r; if score == 0 { break; } } }
        out[k] = true; seq.push(k); let pivot = a[k * size + k]; let dead = !(pivot > 1e-13); pivots.clear();
        for c in 0..size { if out[c] { continue; } let q = a[k * size + c]; if q != 0.0 { pivots.push((c, q)); cols[c] -= 1; } }
        let mut steps = size; if dead { b[k] = f64::INFINITY; }
        for r in 0..size {
            if out[r] { continue; } let row = &mut a[r * size..(r + 1) * size]; let q = row[k]; if q == 0.0 { continue; } row[k] = 0.0; full[r] -= 1;
            if dead { b[r] = f64::INFINITY; continue; } let f = q / pivot; steps += pivots.len();
            for &(c, w) in &pivots { let old = row[c]; if old == 0.0 { full[r] += 1; cols[c] += 1; } row[c] = old - f * w; }
            b[r] -= f * b[k];
        }
        talk.spend_and_look(FULL * steps as f64).await?;
    }
    for &k in seq.iter().rev() {
        let row = &a[k * size..(k + 1) * size]; let mut t = b[k]; if t != f64::INFINITY { for c in 0..size { if c == k { continue; } let q = row[c]; if q != 0.0 { t -= q * x[c]; } } }
        x[k] = if t == f64::INFINITY { f64::INFINITY } else { t / row[k] };
    }
    for (k, &i) in ids.iter().enumerate() { v[i] = x[k]; }
    Ok(())
}
