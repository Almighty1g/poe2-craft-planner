//! solverRoundsWork of renderer/craft-solver.js: the cheapest expected cost among the plans that finish for certain, by policy iteration. The reasons for each part stand there; here is
//! the same arithmetic in the same order, so that both come to the same bits.

use crate::graph::{GONE, Graph, NONE, REVEAL, STEPS};
use crate::groups::{self, Groups, Rows};
use crate::order::sorted;
use crate::work::{End, Host, Talk};
use std::cell::RefCell;

const INF: f64 = f64::INFINITY;
const MOST: f64 = 1e12;

/// What the caller asks for (opts). NaN: not given.
#[derive(Default)]
pub struct Wants { pub from: Option<Vec<u32>>, pub upper: Option<Vec<f64>>, pub cost: Vec<f64>, pub real: Vec<f64>, pub floored: bool, pub reveal: bool, pub began: f64, pub max_ms: f64, pub grace: f64, pub more: f64, pub passes: u32, pub max_rounds: u32 }

#[derive(Default)]
pub struct Answer { pub v: Vec<f64>, pub taken: Vec<u32>, pub rounds: u32, pub converged: bool, pub found: bool, pub stopped: Option<End> }

/// The places where a Reveal costs no more than the step in hand, and that Reveal. The page says which of them have an unrevealed modifier, and leaves only those in the list.
pub type Ask = RefCell<Vec<(u32, u32)>>;

struct Solve<'a> {
    g: &'a Graph, talk: &'a Talk, host: &'a dyn Host, cost: Vec<f64>,
    /// The places that count, and those of them that do not only pass on.
    live: Vec<u32>, own: Vec<u32>, passed: Vec<u32>,
    /// A mark for every step that can be used.
    usable: Vec<u8>, cu: Vec<u32>, v: Vec<f64>, order: Vec<u32>, rows: Rows, long: usize, gone: usize, acc: Vec<f64>, touched: Vec<u32>, groups: Option<Groups>, unsure: bool,
}

fn ok(usable: &[u8], u: u32) -> bool { usable[u as usize] == 1 }

/// solverFirstWork: a first plan that finishes for certain and already looks at the prices.
async fn first(s: &Solve<'_>) -> Result<Vec<u32>, End> {
    let (g, n) = (s.g, s.g.places); let (mut est, mut cu, mut near) = (vec![INF; n], vec![NONE; n], vec![-1i32; n]); for i in 0..n { if g.done[i] != 0 { est[i] = 0.0; near[i] = 0; } }
    loop {
        let mut grew = false; s.talk.rest(0).await?; let mut looked = s.live.len();
        for &i in &s.live {
            let i = i as usize; if near[i] >= 0 { continue; } let mut best = -1;
            for u in g.own(i) { if ok(&s.usable, u) { looked += g.leads(u).len(); for &j in g.leads(u) { let d = near[j as usize]; if d >= 0 && (best < 0 || d < best) { best = d; } } } }
            if best >= 0 { near[i] = best + 1; grew = true; }
        }
        s.talk.spend(looked as f64)?; if !grew { break; }
    }
    let mut order = s.live.clone(); order.sort_by_key(|&i| near[i as usize]);
    for _ in 0..4 {
        let mut changed = false; s.talk.rest(0).await?; let mut looked = s.live.len();
        for &i in &order {
            let i = i as usize; let (mut be, mut bu) = (est[i], NONE);
            for u in g.own(i) {
                if !ok(&s.usable, u) { continue; } let (mut p, mut sum) = (0.0, 0.0); let (to, chance) = g.results(u); looked += to.len();
                for (&j, &q) in to.iter().zip(chance) { let j = j as usize; if j != i && est[j] < INF { p += q; sum += q * est[j]; } }
                if !(p > 0.0) { continue; } let e = (g.price(u, &s.cost) + sum) / p; if e < be * (1.0 - 1e-9) { be = e; bu = u; }
            }
            if bu != NONE { est[i] = be; cu[i] = bu; changed = true; }
        }
        s.talk.spend(looked as f64)?;
        if !changed { break; }
    }
    if !g.first.is_empty() { for &i in &s.live { if cu[i as usize] == NONE { cu[i as usize] = g.first[i as usize]; } } }
    Ok(cu)
}

impl Solve<'_> {
    /// The row of place own[x] for step u: a place in it that only passes on is replaced by its own results.
    fn row(&mut self, x: usize, u: u32) -> Result<(), End> {
        fn spread(g: &Graph, cu: &[u32], acc: &mut [f64], touched: &mut Vec<u32>, u: u32, q: f64) {
            let (to, chance) = g.results(u);
            for (&j, &p) in to.iter().zip(chance) { let (j, w) = (j as usize, q * p); if g.through[j] != 0 && cu[j] != NONE { spread(g, cu, acc, touched, cu[j], w); } else { if acc[j] == 0.0 { touched.push(j as u32); } acc[j] += w; } }
        }
        let i = self.own[x]; if self.rows.of[x] != NONE { self.gone += (self.rows.end[x] - self.rows.from[x]) as usize; } spread(self.g, &self.cu, &mut self.acc, &mut self.touched, u, 1.0);
        let rows = &mut self.rows; let had = rows.to.len();
        if had + self.touched.len() > self.long { let long = (had + self.touched.len()).max((1.5 * self.long as f64).ceil() as usize); if !self.host.take(12.0 * (long - self.long) as f64) { return Err(End::Full); } self.long = long; rows.to.reserve_exact(long - had); rows.p.reserve_exact(long - had); }
        let mut stay = 0.0; rows.from[x] = had as u32; for &j in &self.touched { let q = self.acc[j as usize]; if j == i { stay += q; } else { rows.to.push(j); rows.p.push(q); } self.acc[j as usize] = 0.0; } self.touched.clear();
        rows.end[x] = rows.to.len() as u32; rows.of[x] = u; rows.over[x] = 1.0 / (1.0 - stay); rows.price[x] = self.g.price(u, &self.cost); Ok(())
    }
    /// (When more than half of what is in the rows is of no use any more, it goes.)
    fn tidy(&mut self) -> Result<(), End> {
        let had = self.rows.to.len(); if self.gone < 100000 || 2 * self.gone < had { return Ok(()); } let long = had - self.gone; if !self.host.take(12.0 * (long as f64 - self.long as f64)) { return Err(End::Full); }
        let rows = &mut self.rows; let (mut to, mut p) = (Vec::with_capacity(long), Vec::with_capacity(long));
        for x in 0..rows.of.len() { if rows.of[x] != NONE { let e = rows.from[x] as usize..rows.end[x] as usize; rows.from[x] = to.len() as u32; to.extend_from_slice(&rows.to[e.clone()]); p.extend_from_slice(&rows.p[e]); rows.end[x] = to.len() as u32; } }
        rows.to = to; rows.p = p; self.gone = 0; self.long = long; Ok(())
    }
    /// The exact costs of the plan in hand, from every place.
    async fn exact(&mut self) -> Result<(), End> {
        self.tidy()?; if self.rows.to.is_empty() { let most: usize = self.own.iter().map(|&i| self.g.leads(self.cu[i as usize]).len()).sum(); if most > self.long { self.rows.to.reserve_exact(most); self.rows.p.reserve_exact(most); } }
        let mut looked = self.own.len();
        for x in 0..self.own.len() { if x & 65535 == 65535 { self.talk.rest(0).await?; } let u = self.cu[self.own[x] as usize]; if self.rows.of[x] != u { self.row(x, u)?; looked += (self.rows.end[x] - self.rows.from[x]) as usize; } }
        self.talk.spend(looked as f64)?;
        let places = self.g.places; let groups = self.groups.get_or_insert_with(|| Groups::new(&self.own, places));
        self.unsure = !groups::solve(self.talk, groups, &mut self.v, &self.own, &self.rows).await?;
        for &i in &self.passed { let u = self.cu[i as usize]; self.v[i as usize] = self.g.price(u, &self.cost) + self.g.add_mean(u, 0.0, &self.v); }
        for &i in &self.live { let v = &mut self.v[i as usize]; if !(*v >= 0.0 && *v <= MOST) { *v = INF; } }
        Ok(())
    }
    /// Places whose cost is Infinity take a step that can lead to one from which the plan ends. Returns whether there were any.
    fn mend(&mut self) -> bool {
        let mut left: Vec<u32> = self.live.iter().copied().filter(|&i| self.v[i as usize] == INF).collect(); if left.is_empty() { return false; }
        let mut good: Vec<u8> = self.v.iter().map(|&v| (v < INF) as u8).collect(); let mut before = usize::MAX;
        while !left.is_empty() && left.len() != before {
            before = left.len(); let (g, usable, cu) = (self.g, &self.usable, &mut self.cu);
            left.retain(|&i| match g.every(i as usize).find(|&u| ok(usable, u) && g.some(u, &good)) { Some(u) => { cu[i as usize] = u; good[i as usize] = 1; false } None => true });
        }
        true
    }
    /// One pass over the places order[a..b]: each takes its cheapest step given the costs so far. Returns how many take another one than before.
    fn some(&mut self, a: usize, b: usize) -> (usize, usize) {
        let (g, cost, usable, v, cu) = (self.g, &self.cost[..], &self.usable[..], &mut self.v[..], &mut self.cu[..]); let mut switched = 0; let mut looked = b - a;
        for &i in &self.order[a..b] {
            let i = i as usize; let now = cu[i]; looked += g.leads(now).len(); let mut bu = now; let mut bv = g.add_mean(now, g.price(now, cost), v);
            for range in [g.own(i), g.more(i)] {
                if range.is_empty() { continue; } let block = g.steps(range.start); let x0 = range.start as usize & (STEPS - 1); let marks = &usable[range.start as usize..range.end as usize];
                for (k, &mark) in marks.iter().enumerate() {
                    let u = range.start + k as u32; if u == now || mark == 0 { continue; } let x = x0 + k & (STEPS - 1); let mut sum = g.cost(block, x, cost); let (to, p) = g.of(block, x); looked += to.len();
                    for (&j, &q) in to.iter().zip(p) { sum += q * v[j as usize]; }
                    if sum < bv * (1.0 - 1e-9) - 1e-12 { bv = sum; bu = u; }
                }
            }
            if bu != now { cu[i] = bu; switched += 1; }
            if bv < v[i] { v[i] = bv; }
        }
        (switched, looked)
    }
    async fn pass(&mut self, round: u32) -> Result<usize, End> {
        sorted(&mut self.order, &self.v); let (mut switched, mut a) = (0, 0);
        while a < self.order.len() { if a > 0 { self.talk.rest(round).await?; } let (n, looked) = self.some(a, self.order.len().min(a + 65536)); self.talk.spend(looked as f64)?; switched += n; a += 65536; }
        Ok(switched)
    }
}

/// Err: ended before there was a plan with its costs, or behind the rounds.
pub async fn rounds(g: &Graph, w: Wants, talk: &Talk, host: &dyn Host, ask: &Ask) -> Result<Answer, End> {
    let n = g.places; let mut until = if w.max_ms > 0.0 { w.began + w.max_ms } else { INF }; let live: Vec<u32> = (0..n).filter(|&i| g.safe[i] != 0 && g.done[i] == 0).map(|i| i as u32).collect();
    if !host.take((29 * n + 44 * live.len() + g.used * STEPS) as f64) { return Err(End::Full); }
    let own: Vec<u32> = live.iter().copied().filter(|&i| g.through[i as usize] == 0).collect(); let m = own.len();
    let mut s = Solve { g, talk, host, cost: w.cost, own, passed: Vec::with_capacity(live.len() - m), usable: Vec::new(), cu: Vec::new(), v: Vec::new(), order: Vec::new(), rows: Rows::default(), long: 8192, gone: 0, acc: Vec::new(), touched: Vec::new(), groups: None, unsure: false, live };
    // Which steps can be used: only those that stay among the places with a certain finish; of two of a place that do exactly the same, the cheaper.
    let any_gone = g.kind.iter().any(|k| k & GONE != 0); let skip = !g.skip.is_empty(); let free = !any_gone && !skip && g.leveled && g.safe.iter().all(|&x| x != 0); s.usable = vec![free as u8; g.used * STEPS];
    if !free {
        let mut looks = 0u32; let usable = &mut s.usable;
        for &i in &s.live {
            looks = looks.wrapping_add(1); if looks & 65535 == 0 { talk.rest(0).await?; } let i = i as usize; let mut any = 0;
            for u in g.every(i) { if any_gone && g.kind[g.entry(u)] & GONE != 0 || skip && g.skip.binary_search(&u).is_ok() || !g.all(u, &g.safe) { continue; } usable[u as usize] = 1; any += 1; }
            if any == 0 && skip { for u in g.every(i) { if g.all(u, &g.safe) { usable[u as usize] = 1; } } }
            if any > 1 && !g.leveled { let end = g.own(i).end; for u in g.own(i) { if !ok(usable, u) { continue; } for v in u + 1..end { if ok(usable, v) && g.same(u, v) { if g.price(v, &s.cost) < g.price(u, &s.cost) { usable[u as usize] = 0; break; } usable[v as usize] = 0; } } } }
        }
    }
    // The plan to start from.
    let had = w.from.is_some(); let upper = w.upper.is_some(); s.cu = match w.from { Some(from) => from, None if upper => vec![NONE; n], None => first(&s).await? };
    if had && s.live.iter().any(|&i| s.cu[i as usize] == NONE) { let plan = first(&s).await?; for &i in &s.live { if s.cu[i as usize] == NONE { s.cu[i as usize] = plan[i as usize]; } } }
    for &i in &s.live {
        let i = i as usize; let u = s.cu[i]; if u != NONE && ok(&s.usable, u) { continue; } let mut v = None;
        if u != NONE && !skip { v = g.own(i).find(|&x| ok(&s.usable, x) && g.same(x, u)); }
        if v.is_none() && !g.first.is_empty() && g.first[i] != NONE && ok(&s.usable, g.first[i]) { v = Some(g.first[i]); }
        if v.is_none() { v = g.every(i).find(|&x| ok(&s.usable, x)); } s.cu[i] = v.unwrap_or(NONE);
    }
    if s.live.iter().any(|&i| s.cu[i as usize] == NONE) { return Ok(Answer { v: vec![INF; n], taken: s.cu, ..Answer::default() }); }
    s.v = w.upper.unwrap_or_else(|| vec![0.0; n]); for i in 0..n { if g.safe[i] == 0 { s.v[i] = INF; } }
    s.rows = Rows { of: vec![NONE; m], from: vec![0; m], end: vec![0; m], over: vec![0.0; m], price: vec![0.0; m], to: Vec::with_capacity(8192), p: Vec::with_capacity(8192) }; s.acc = vec![0.0; n]; s.order = s.live.clone();
    {   // The places that only pass on, each after those that it leads to.
        fn next(g: &Graph, cu: &[u32], known: &mut [bool], out: &mut Vec<u32>, i: usize) { known[i] = true; for &j in g.leads(cu[i]) { let j = j as usize; if g.through[j] != 0 && g.safe[j] != 0 && g.done[j] == 0 && !known[j] { next(g, cu, known, out, j); } } out.push(i as u32); }
        let mut known = vec![false; n]; for &i in &s.live { if g.through[i as usize] != 0 && !known[i as usize] { next(g, &s.cu, &mut known, &mut s.passed, i as usize); } }
    }
    let mut a = Answer::default(); let mut held: Option<(f64, Vec<u32>, Vec<f64>)> = None;
    match turns(&mut s, &mut a, &mut held, &mut until, upper, &w.began, w.grace, w.more, w.passes, w.max_rounds).await { Ok(()) => {} Err(end) => { let Some((_, cu, v)) = held.take() else { return Err(end); }; a.converged = false; a.stopped = Some(end); s.cu = cu; s.v = v; } }
    drop(held);
    // An unrevealed modifier is revealed at once where that costs no more.
    if a.converged && w.reveal {
        let mut list = Vec::new(); let reveals = |u: u32| g.kind[g.entry(u)] & REVEAL != 0;
        for &i in &s.live { let i = i as usize; if g.through[i] != 0 || reveals(s.cu[i]) { continue; } if let Some(u) = g.own(i).find(|&u| ok(&s.usable, u) && reveals(u) && g.price(u, &s.cost) + g.add_mean(u, 0.0, &s.v) <= s.v[i] * (1.0 + 1e-9)) { list.push((i as u32, u)); } }
        if !list.is_empty() { *ask.borrow_mut() = list; talk.asks.set(true); talk.rest(0).await?; for (i, u) in ask.borrow_mut().drain(..) { if u != NONE { s.cu[i as usize] = u; } } }
    }
    // The cost reported is that of the plan at the real prices.
    if w.floored && a.stopped.is_none() { talk.most.set(INF); s.cost = w.real; for x in 0..m { let u = s.rows.of[x]; if u != NONE { s.rows.price[x] = g.price(u, &s.cost); } } s.exact().await?; }
    a.found = true; a.v = s.v; a.taken = s.cu; Ok(a)
}

/// Round after round, until the exact costs offer no place a cheaper step. held: the last plan with its exact costs, and what it costs from the start.
#[allow(clippy::too_many_arguments)]
async fn turns(s: &mut Solve<'_>, a: &mut Answer, held: &mut Option<(f64, Vec<u32>, Vec<f64>)>, until: &mut f64, upper: bool, began: &f64, grace: f64, more: f64, passes: u32, max_rounds: u32) -> Result<(), End> {
    let (g, talk, host) = (s.g, s.talk, s.host); let (mut before, mut unknown, mut stalled, mut last) = (INF, usize::MAX, 0, INF); if upper && passes > 0 { s.pass(0).await?; }
    loop {
        a.rounds += 1; talk.rest(a.rounds).await?; s.exact().await?; if a.rounds == 1 && s.mend() { s.exact().await?; } let value = s.v[g.start];
        // (No round is dearer than the one before, but for what the arithmetic cannot hold. Then the plan before it is the answer, and nothing is claimed.)
        if let Some((cost, cu, v)) = held { if !(value <= *cost * (1.0 + 1e-6)) { s.cu.copy_from_slice(cu); s.v.copy_from_slice(v); return Ok(()); } }
        if value < INF { let (cost, cu, v) = held.get_or_insert_with(|| (0.0, vec![0; g.places], vec![0.0; g.places])); *cost = value; cu.copy_from_slice(&s.cu); v.copy_from_slice(&s.v); }
        let (mut total, mut open) = (0.0, 0usize); for &i in &s.live { let v = s.v[i as usize]; if v < INF { total += v; } else { open += 1; } }
        stalled = if open < unknown || before - total > 1e-9 * total { 0 } else { stalled + 1 }; before = if open < unknown || total < before { total } else { before }; unknown = unknown.min(open);
        if stalled >= 2 { a.converged = !s.unsure && value < INF; return Ok(()); }
        if a.rounds == 1 && grace > 0.0 { let now = host.now(); *until = until.max(now + grace * (now - began)); }
        if a.rounds >= max_rounds { return Ok(()); } let now = host.now(); if now >= *until && !(now < began + more && value < 0.99 * last) { return Ok(()); }
        let mut switched = if passes > 0 { s.pass(a.rounds).await? } else { 0 };
        if switched == 0 { a.converged = !s.unsure && passes > 0 && value < INF; if let Some((_, _, v)) = held { s.v.copy_from_slice(v); } return Ok(()); }
        let mut k = 1; while k < passes && switched > 0 { switched = s.pass(a.rounds).await?; k += 1; } last = value;
    }
}
