//! The exact costs of a plan: solverGroupsWork, solverFew and solverPassesWork of renderer/craft-solver.js, sum for sum in the same order.

use crate::order::sorted;
use crate::sparse::exact_values;
use crate::work::{EXACT, End, Talk};
use std::future::Future;
use std::pin::Pin;

const GROUP: usize = 40;
const DIRECT: usize = 100;
const SPARSE: usize = 200000;
const FIRST_PASSES: usize = 20;
const FEW_PASSES: usize = 4;
const ROUND: usize = 80;
const ROUNDS: usize = 12;
const INF: f64 = f64::INFINITY;

/// The rows of the plan in hand: the results of the step that place own[x] takes (of[x]) are the entries from[x] to end[x] of to and p.
#[derive(Default)]
pub struct Rows { pub of: Vec<u32>, pub from: Vec<u32>, pub end: Vec<u32>, pub over: Vec<f64>, pub price: Vec<f64>, pub to: Vec<u32>, pub p: Vec<f64> }

/// The equations of a few positions that lead back to each other, solved by elimination in which no two numbers are subtracted (Grassmann, Taksar and Heyman).
struct Few { m: usize, a: Vec<f64>, b: [f64; GROUP], out: [f64; GROUP], left: [f64; GROUP], v: [f64; GROUP] }
impl Few {
    fn new() -> Few { Few { m: 0, a: vec![0.0; GROUP * GROUP], b: [0.0; GROUP], out: [0.0; GROUP], left: [0.0; GROUP], v: [0.0; GROUP] } }
    fn begin(&mut self, m: usize) { self.m = m; self.a[..m * m].fill(0.0); }
    fn solve(&mut self) -> &[f64] {
        let (m, a, b, out) = (self.m, &mut self.a[..], &mut self.b, &mut self.out);
        for k in (0..m).rev() {
            let mut d = out[k]; for j in 0..k { d += a[k * m + j]; } self.left[k] = d;
            let (above, own) = a.split_at_mut(k * m);
            for i in 0..k {
                let row = &mut above[i * m..(i + 1) * m]; let q = row[k]; if q == 0.0 { continue; } if !(d > 0.0) { b[i] = INF; continue; } let f = q / d;
                for j in 0..k { if j != i { row[j] += f * own[j]; } } out[i] += f * out[k]; b[i] += f * b[k];
            }
        }
        for k in 0..m {
            let mut sum = b[k]; if !(self.left[k] > 0.0) { self.v[k] = INF; continue; }
            for j in 0..k { let q = a[k * m + j]; if q != 0.0 { sum += q * self.v[j]; } } self.v[k] = sum / self.left[k];
        }
        &self.v[..m]
    }
}

const CLOSED: i32 = 0x7fff_ffff;
const NOWHERE: u32 = u32::MAX;

/// The search for the groups (Tarjan). Its lists stay from round to round.
pub struct Groups { place: Vec<u32>, number: Vec<i32>, low: Vec<i32>, next: Vec<u32>, stack: Vec<u32>, path: Vec<u32>, count: i32, at: usize, groups: u32, looked: usize, few: Few }
enum Found { Done, Rest, Group(Vec<u32>) }

impl Groups {
    /// ids: the places that are unknowns, among so many.
    pub fn new(ids: &[u32], places: usize) -> Groups {
        let n = ids.len(); let mut place = vec![NOWHERE; places]; for (x, &i) in ids.iter().enumerate() { place[i as usize] = x as u32; }
        Groups { place, number: vec![0; n], low: vec![0; n], next: vec![0; n], stack: Vec::with_capacity(n), path: Vec::with_capacity(n), count: 0, at: 0, groups: 0, looked: 0, few: Few::new() }
    }
    fn open(&mut self, x: usize, rows: &Rows) { self.count += 1; self.number[x] = self.count; self.low[x] = self.count; self.next[x] = rows.from[x]; self.stack.push(x as u32); self.path.push(x as u32); }
    fn mine(&self, j: u32, group: u32) -> Option<usize> { let w = self.place[j as usize]; if w != NOWHERE && self.number[w as usize] == CLOSED && self.next[w as usize] == group { Some(w as usize) } else { None } }

    /// Goes on until a group is found that takes longer, a while has passed, or all is done. Of a closed position low is its number in its group, and next the group.
    fn walk(&mut self, v: &mut [f64], ids: &[u32], rows: &Rows) -> Found {
        let n = ids.len(); let mut looks = 0;
        loop {
            if self.path.is_empty() {
                while self.at < n && self.number[self.at] != 0 { self.at += 1; }
                if self.at == n { return Found::Done; } looks += 1; if looks > 50000 { return Found::Rest; } self.open(self.at, rows);
            }
            let x = *self.path.last().unwrap() as usize; let (mut e, end) = (self.next[x] as usize, rows.end[x] as usize); let mut low = self.low[x]; let mut down = NOWHERE;
            for &j in &rows.to[e..end] { e += 1; let w = self.place[j as usize]; if w == NOWHERE { continue; } let k = self.number[w as usize]; if k == 0 { down = w; break; } if k < low { low = k; } }
            self.next[x] = e as u32; self.low[x] = low; if down != NOWHERE { self.open(down as usize, rows); continue; }
            self.path.pop(); if let Some(&up) = self.path.last() { let up = &mut self.low[up as usize]; if low < *up { *up = low; } }
            if low != self.number[x] { continue; }
            let mut a = self.stack.len() - 1; while self.stack[a] as usize != x { a -= 1; } let m = self.stack.len() - a; self.groups += 1; let group = self.groups;
            for k in 0..m { let y = self.stack[a + k] as usize; self.number[y] = CLOSED; self.low[y] = k as i32; self.next[y] = group; }
            if m == 1 {
                let (from, end) = (rows.from[x] as usize, rows.end[x] as usize); let mut sum = rows.price[x]; self.looked += 1 + end - from;
                for (&j, &q) in rows.to[from..end].iter().zip(&rows.p[from..end]) { sum += q * v[j as usize]; } v[ids[x] as usize] = sum * rows.over[x];
            } else if m <= GROUP {
                self.few.begin(m); self.looked += m * m * m;
                for k in 0..m {
                    let y = self.stack[a + k] as usize; let f = rows.over[y]; let (from, end) = (rows.from[y] as usize, rows.end[y] as usize); self.looked += end - from; let (mut b, mut out) = (rows.price[y] * f, 0.0);
                    for (&j, &p) in rows.to[from..end].iter().zip(&rows.p[from..end]) { let q = p * f; if let Some(w) = self.mine(j, group) { self.few.a[k * m + self.low[w] as usize] += q; } else { out += q; b += q * v[j as usize]; } }
                    self.few.b[k] = b; self.few.out[k] = out;
                }
                let got = self.few.solve(); for k in 0..m { v[ids[self.stack[a + k] as usize] as usize] = got[k]; }
            } else { let got = self.stack[a..].to_vec(); self.stack.truncate(a); return Found::Group(got); }
            self.stack.truncate(a);
        }
    }
}

/// Solves V(i) = over(i) (price(i) + sum of p V(j)) for the places ids, group by group. Returns whether it all came out.
pub async fn solve(talk: &Talk, g: &mut Groups, v: &mut [f64], ids: &[u32], rows: &Rows) -> Result<bool, End> {
    g.number.fill(0); g.stack.clear(); g.path.clear(); g.count = 0; g.at = 0; g.groups = 0; g.looked = 0; let mut fine = true;
    loop {
        let found = g.walk(v, ids, rows); talk.spend(std::mem::take(&mut g.looked) as f64)?;
        let got = match found { Found::Done => return Ok(fine), Found::Rest => { talk.rest(0).await?; continue; } Found::Group(got) => got };
        talk.rest(0).await?; let (m, group) = (got.len(), g.groups); let entries = |x: u32| rows.from[x as usize] as usize..rows.end[x as usize] as usize;
        // (Nothing leads out of it: the end is never reached.)
        if !got.iter().any(|&x| rows.to[entries(x)].iter().any(|&j| g.mine(j, group).is_none())) { for &x in &got { v[ids[x as usize] as usize] = INF; } continue; }
        if m >= DIRECT { let mut list: Vec<u32> = got.iter().map(|&x| ids[x as usize]).collect(); sorted(&mut list, v); if passes(talk, v, &list, &g.place, rows).await? { continue; } if m > SPARSE { fine = false; continue; } }
        let mut own = Vec::with_capacity(m); let mut acts = Vec::with_capacity(m);
        for &x in &got {
            let f = rows.over[x as usize]; let mut b = rows.price[x as usize] * f; let mut act = Vec::new();
            for e in entries(x) { let (j, p) = (rows.to[e], rows.p[e]); if let Some(w) = g.mine(j, group) { act.push((g.low[w] as u32, p * f)); } else { b += p * f * v[j as usize]; } }
            own.push(b); acts.push(act);
        }
        for (&x, value) in got.iter().zip(exact_values(talk, acts, &own).await?) { v[ids[x as usize] as usize] = value; }
    }
}

/// The equations of one large group, with their places numbered in the order of the passes: 0 to n, and behind them the places outside that they lead to, whose values stay.
struct Local { n: usize, from: Vec<u32>, to: Vec<u32>, p: Vec<f64>, price: Vec<f64>, over: Vec<f64>, v: Vec<f64> }
impl Local {
    fn sum(&self, i: usize, mut sum: f64, v: &[f64]) -> f64 { let e = self.from[i] as usize..self.from[i + 1] as usize; for (&j, &q) in self.to[e.clone()].iter().zip(&self.p[e]) { sum += q * v[j as usize]; } sum }
    /// One pass forwards and one backwards over the values. Returns the largest move.
    fn pass(&mut self, least: f64) -> f64 {
        let mut most = 0.0; let mut v = std::mem::take(&mut self.v);
        for i in (0..self.n).chain((0..self.n).rev()) { let sum = self.sum(i, self.price[i], &v) * self.over[i]; let mut d = (sum - v[i]) / (sum + least); if d < 0.0 { d = -d; } if d > most { most = d; } v[i] = sum; }
        self.v = v; most
    }
    /// The same without the prices.
    fn only(&self, y: &mut [f64]) { for i in (0..self.n).chain((0..self.n).rev()) { y[i] = self.sum(i, 0.0, y) * self.over[i]; } }
    /// (A value far below the largest one need not be so exact.)
    fn least(&self) -> f64 { let mut most = 0.0; for &v in &self.v[..self.n] { if v > most { most = v; } } 1e-9 * most }
}

async fn passes(talk: &Talk, values: &mut [f64], ids: &[u32], place: &[u32], rows: &Rows) -> Result<bool, End> {
    let n = ids.len();
    let mut l = { // (at: the number here, one more, of a place that has one.)
        let mut at = vec![0u32; values.len()]; for (k, &i) in ids.iter().enumerate() { at[i as usize] = k as u32 + 1; } let xs = || ids.iter().map(|&i| place[i as usize] as usize); let size = xs().map(|x| (rows.end[x] - rows.from[x]) as usize).sum();
        let mut l = Local { n, from: Vec::with_capacity(n + 1), to: Vec::with_capacity(size), p: Vec::with_capacity(size), price: xs().map(|x| rows.price[x]).collect(), over: xs().map(|x| rows.over[x]).collect(), v: ids.iter().map(|&i| values[i as usize]).collect() }; l.from.push(0);
        for x in xs() { let e = rows.from[x] as usize..rows.end[x] as usize; for &j in &rows.to[e.clone()] { let k = &mut at[j as usize]; if *k == 0 { l.v.push(values[j as usize]); *k = l.v.len() as u32; } l.to.push(*k - 1); } l.p.extend_from_slice(&rows.p[e]); l.from.push(l.to.len() as u32); }
        l };
    if !(settle(talk, &mut l, 1e-12, false).await?) { return Ok(false); } for (&i, &v) in ids.iter().zip(&l.v) { values[i as usize] = v; } Ok(true)
}
/// The passes, until no value moves by more than enough. once: with no refinement where they don't come to rest. Returns whether the values fit.
fn settle<'a>(talk: &'a Talk, l: &'a mut Local, enough: f64, once: bool) -> Pin<Box<dyn Future<Output = Result<bool, End>> + 'a>> {
    Box::pin(async move { if once { settled(talk, l, enough).await.map(|x| x == Some(true)) } else { match settled(talk, l, enough).await? { Some(fits) => Ok(fits), None => refined(talk, l, enough).await } } })
}
/// None: they go on moving by more than that, though every value is a number.
async fn settled(talk: &Talk, l: &mut Local, enough: f64) -> Result<Option<bool>, End> {
    let n = l.n; let k_most = ROUND.min(n).min(12.max((4e7 / n as f64).floor() as usize)); let last = (ROUNDS as f64 * ROUND as f64 / k_most.max(1) as f64).ceil() as usize; let all = 2.0 * n as f64 + 2.0 * l.to.len() as f64;
    // (What comes from outside of the group has to have a value. A position that has none yet begins with what comes from there.)
    for i in 0..n { let mut c = l.price[i]; for e in l.from[i] as usize..l.from[i + 1] as usize { if l.to[e] as usize >= n { c += l.p[e] * l.v[l.to[e] as usize]; } } c *= l.over[i]; if !(c < INF) { return Ok(Some(false)); } if !(l.v[i] < INF) { l.v[i] = c; } }
    for _ in 0..if n > 20000 { FEW_PASSES } else { FIRST_PASSES } { if n > 200000 { talk.rest(0).await?; } let least = l.least(); talk.spend(all)?; if l.pass(least) <= enough { return Ok(Some(true)); } }
    // Rounds that take the combination of the moves of several passes that leaves the smallest change (GMRES, with the passes as what it is preconditioned with).
    let mut y = vec![0.0; l.v.len()]; let (mut x, mut scale) = (vec![0.0; n], vec![0.0; n]); let mut basis: Vec<Vec<f64>> = vec![vec![0.0; n]]; let mut h = vec![[0.0f64; ROUND]; k_most + 1];
    let dot = |a: &[f64], b: &[f64], scale: &[f64]| { let mut s = 0.0; for ((&a, &b), &c) in a.iter().zip(b).zip(scale) { s += a * b * c; } s };
    for _ in 0..ROUNDS.max(last.min(80)) {
        let least = l.least(); for i in 0..n { let v = l.v[i]; x[i] = v; scale[i] = 1.0 / (v * v + least * least + 1e-300); }
        talk.spend(all)?; if l.pass(least) <= enough { return Ok(Some(true)); }
        for i in 0..n { basis[0][i] = l.v[i] - x[i]; } let length = dot(&basis[0], &basis[0], &scale).sqrt(); if !(length > 0.0) || !(length < INF) { return Ok(Some(false)); } for a in &mut basis[0] { *a /= length; }
        let (mut c, mut sn, mut g) = ([0.0; ROUND], [0.0; ROUND], [0.0; ROUND + 1]); g[0] = length; let mut k = 0;
        while k < k_most {
            if basis.len() == k + 1 { basis.push(vec![0.0; n]); }
            if n > 20000 || k & 15 == 15 { talk.rest(0).await?; }
            let (known, rest) = basis.split_at_mut(k + 1); let (v, w) = (&known[k], &mut rest[0]); y[..n].copy_from_slice(v); l.only(&mut y); for i in 0..n { w[i] = v[i] - y[i]; } talk.spend(all + 4.0 * n as f64 * (k + 1) as f64)?;
            for (j, b) in known.iter().enumerate() { let t = dot(w, b, &scale); h[j][k] = t; for (w, &b) in w.iter_mut().zip(b) { *w -= t * b; } }
            let t = dot(w, w, &scale).sqrt(); if t > 0.0 { for w in w.iter_mut() { *w /= t; } }
            for j in 0..k { let (a, b) = (h[j][k], h[j + 1][k]); h[j][k] = c[j] * a + sn[j] * b; h[j + 1][k] = c[j] * b - sn[j] * a; }
            let a = h[k][k]; let r = (a * a + t * t).sqrt(); if !(r > 0.0) { break; } c[k] = a / r; sn[k] = t / r; h[k][k] = r; g[k + 1] = -sn[k] * g[k]; g[k] *= c[k]; k += 1;
            if !(t > 0.0) || g[k].abs() < 0.03 * enough * (n as f64).sqrt() { break; }
        }
        let mut q = [0.0; ROUND]; for j in (0..k).rev() { let mut s = g[j]; for m in j + 1..k { s -= h[j][m] * q[m]; } q[j] = s / h[j][j]; }
        for j in 0..k { let f = q[j]; for (x, &b) in x.iter_mut().zip(&basis[j]) { *x += f * b; } }
        for i in 0..n { if !(x[i] > -INF && x[i] < INF) { return Ok(Some(false)); } l.v[i] = x[i]; }
    }
    Ok(None)
}
/// What a product loses by rounding (Dekker, Veltkamp). q: the product.
#[inline(always)]
fn lost(x: f64, y: f64, q: f64) -> f64 { let (cx, cy) = (134217729.0 * x, 134217729.0 * y); let (hx, hy) = (cx - (cx - x), cy - (cy - y)); let (lx, ly) = (x - hx, y - hy); ((hx * hy - q) + hx * ly + lx * hy) + lx * ly }
/// solverRefineWork: takes off what is wrong with the values, worked out in twice the digits, until it is shown that none is off by more than enough. The proof stands there.
async fn refined(talk: &Talk, l: &mut Local, enough: f64) -> Result<bool, End> {
    const E: f64 = f64::EPSILON; let n = l.n; let entries = |l: &Local, i: usize| l.from[i] as usize..l.from[i + 1] as usize; let all = (n + l.to.len()) as f64; let mut far = 0.0; let mut size: Vec<f64> = vec![0.0; n]; let total = l.v.len(); let mut low = vec![0.0; total];
    // (The same equations for other prices, from 0 on. The arrays of the group are lent to them.)
    for turn in 0..4 {
        let (mut up, mut down) = (vec![0.0; n], vec![0.0; n]); let mut part = 0.0;
        for i in 0..n {
            let (mut sum, mut rest) = (l.price[i], 0.0); for e in entries(l, i) { let (x, y) = (l.p[e], l.v[l.to[e] as usize]); let q = x * y; let s = sum + q; let t = s - sum; rest += lost(x, y, q) + ((sum - (s - t)) + (q - t)) + x * low[l.to[e] as usize]; sum = s; }
            let (f, v) = (l.over[i], l.v[i]); let q = sum * f; let off = (q - v) + (lost(sum, f, q) + rest * f - low[i]); let long = (8 + entries(l, i).len()) as f64; if !(v > 0.0 && off > -INF && off < INF) { return Ok(false); }
            let one = (if off < 0.0 { -off } else { off }) * (1.0 + 8.0 * E) + 4.0 * long * long * E * E * q; if turn > 0 && one > part * size[i] { part = one / size[i]; } up[i] = if off > 0.0 { off / f } else { 0.0 }; down[i] = if off < 0.0 { -off / f } else { 0.0 };
        }
        talk.spend_and_look(EXACT * all).await?; if turn > 0 && part * far * (1.0 + 8.0 * E) <= 0.9 * enough { return Ok(true); }
        let Some(a) = other(talk, l, up, total).await? else { return Ok(false) }; let Some(b) = other(talk, l, down, total).await? else { return Ok(false) };
        for i in 0..n { let v = l.v[i]; let more = low[i] + (a[i] - b[i]); let s = v + more; low[i] = more - (s - v); l.v[i] = s; if !(s > 0.0) { return Ok(false); } } if turn > 0 { continue; }
        size.copy_from_slice(&l.v[..n]); let Some(w) = other(talk, l, (0..n).map(|i| size[i] / l.over[i]).collect(), total).await? else { return Ok(false) };
        let (mut least, mut most) = (INF, 0.0); for i in 0..n { let sum = l.sum(i, 0.0, &w); let low = (w[i] - sum * l.over[i] * (1.0 + (8 + entries(l, i).len()) as f64 * E)) / size[i]; if !(w[i] > 0.0) { return Ok(false); } if !(low >= least) { least = low; } if w[i] / size[i] > most { most = w[i] / size[i]; } }
        talk.spend(all)?; if !(least > 0.0) { return Ok(false); } far = most / least * (1.0 + 8.0 * E);
    }
    Ok(false)
}
async fn other(talk: &Talk, l: &mut Local, price: Vec<f64>, total: usize) -> Result<Option<Vec<f64>>, End> {
    let (v, own) = (std::mem::replace(&mut l.v, vec![0.0; total]), std::mem::replace(&mut l.price, price)); let fits = settle(talk, l, 1e-3, true).await?; let got = std::mem::replace(&mut l.v, v); l.price = own; Ok(if fits { Some(got) } else { None })
}
