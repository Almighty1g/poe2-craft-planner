//! The main loop of solverLimitGraphWork (renderer/craft-solver.js): the graph of the lower limit. Like that of levels.rs, but whatever a note does not say the player may choose: a choice is a place of its own,
//! which costs nothing and leads to any one of several mixes of places. No rule of the game is here: what holds for an item (`Ask::Item`) is asked for once.

use crate::levels::{Change, Plain, Went};
use crate::notes::{Ask, Notes, Rules};
use crate::tables::{Build, Counted, Full, Names, Table};
use std::fmt::Write;
use std::rc::Rc;

const NONE: u32 = u32::MAX;
/// Places with their chances.
type Mix = Vec<(u32, f64)>;
/// Why it ends early: no room (SOLVER_FULL), or something is missing or too long for the lists, and then there is no limit (SOLVER_NO_LIMIT).
enum Stop { Full, NoLimit }
impl From<Full> for Stop { fn from(_: Full) -> Stop { Stop::Full } }
type Or<T> = Result<T, Stop>;

/// What holds for every note of an item (itemOf). omen: may it be used there? on: for each wanted modifier that can go the levels that it can have. less: what each removal leaves, as its spot (-1: lost for good, -2: not known), and the
/// kind that goes (NONE: none that the notes follow). more: the steps that the plain graph does not have: entry of the menu; chance, item (-1: none) and change of each result.
struct Item { omen: bool, on: Vec<(f64, f64)>, less: Option<Vec<(i32, u32)>>, more: Vec<(u16, Vec<(f64, i32, u32)>)> }
#[derive(Clone, Copy)]
struct At { list: u32, cut: u32 }
/// Where a note leads: to an item, or to a draw from an item like this.
#[derive(Clone, Copy)]
enum To { Item(usize), Draw(usize, At) }
struct Low { w: i32, k: f64, of: Option<(f64, f64)>, g: u32, rest: Vec<u32> }
pub struct Begin { pub item: usize, pub note: u32, pub dead: u32, pub per: usize, pub again: u32, pub free: u16, pub menu: usize, pub none: u32, pub most: f64, pub top: usize, pub lists: u32, pub cuts: u32 }

pub struct Limit {
    x: Plain, b: Begin, changes: Vec<Change>, items: usize, draws: usize, notes: Notes, pub base: Vec<i32>, pub note: Vec<u32>, pub flat: Build, pub at: Table<1>, pub next: usize, pub start: u32, pub places: Counted, noted: Counted,
    spots: Vec<(u32, u8)>, known: Table<1>, held: Vec<Rc<Item>>, mixes: Names, choices: Names, chosen: Vec<u32>, own: Vec<(u16, usize, usize, f64)>, to: Vec<u32>, p: Vec<f64>,
    /// Lists that are not in use, so that none has to be made again.
    spare: Vec<Mix>, ids: Vec<u64>, key: Vec<u32>, found: Vec<u32>,
}

/// Several mixes, each with a chance, as one (blend): the places in the order in which they come up. (They are few: a look through them is the quickest.)
#[derive(Default)]
struct Sum { out: Mix }
impl Sum {
    fn put(&mut self, j: u32, w: f64) { match self.out.iter_mut().find(|e| e.0 == j) { Some(e) => e.1 += w, None => self.out.push((j, w)) } }
    fn add(&mut self, mix: &Mix, p: f64) { for &(j, q) in mix { self.put(j, p * q); } }
}
/// A number as JavaScript writes it.
pub fn text(x: f64, out: &mut String) {
    if x == 0.0 { out.push('0'); return; } let e = format!("{:e}", x); let (digits, power) = e.split_once('e').expect("an exponent"); let (sign, digits) = match digits.strip_prefix('-') { Some(d) => ("-", d), None => ("", digits) }; let digits: String = digits.chars().filter(|c| *c != '.').collect(); let (k, n) = (digits.len() as i32, power.parse::<i32>().expect("a number") + 1); out.push_str(sign);
    if k <= n && n <= 21 { out.push_str(&digits); for _ in 0..n - k { out.push('0'); } } else if 0 < n && n <= 21 { out.push_str(&digits[..n as usize]); out.push('.'); out.push_str(&digits[n as usize..]); } else if -6 < n && n <= 0 { out.push_str("0."); for _ in 0..-n { out.push('0'); } out.push_str(&digits); }
    else { out.push_str(&digits[..1]); if k > 1 { out.push('.'); out.push_str(&digits[1..]); } let _ = write!(out, "e{}{}", if n > 0 { '+' } else { '-' }, (n - 1).abs()); }
}

impl Limit {
    pub fn new(x: Plain, b: Begin, rules: &dyn Rules) -> Limit {
        let mut notes = Notes::new(b.top, x.lines.clone()); notes.even = true; notes.know(b.lists, b.cuts, rules); let changes = Change::read(&x.changes); let spots = vec![(NONE, 0); x.spot_draw.len() / b.per];
        Limit { items: x.done.len(), draws: x.draw_spot.len(), x, b, changes, notes, base: Vec::new(), note: Vec::new(), flat: Build::default(), at: Table::default(), next: 0, start: NONE, places: Counted::new(4), noted: Counted::new(4), spots, known: Table::default(), held: Vec::new(), mixes: Names::default(), choices: Names::default(), chosen: Vec::new(), own: Vec::new(), to: Vec::new(), p: Vec::new(), spare: Vec::new(), ids: Vec::new(), key: Vec::new(), found: Vec::new() }
    }
    fn of(&self, b: usize) -> At { At { list: self.x.list[b], cut: self.x.cut[b] as u32 } }
    fn finished(&self, b: usize) -> bool { self.x.done[b] != 0 || b == self.b.dead as usize }
    fn spot(&mut self, w: usize, rules: &dyn Rules) -> At { if self.spots[w].0 == NONE { let got = rules.ask(Ask::Spot, &[w as u32]); self.notes.know(got[0] as u32 + 1, got[1] as u32 + 1, rules); self.spots[w] = (got[0] as u32, got[1] as u8); } At { list: self.spots[w].0, cut: self.spots[w].1 as u32 } }
    fn set(&mut self, key: u64, i: u32, rules: &dyn Rules) -> Or<()> { let old = self.at.wide(); if self.at.grows() { rules.take(24.0 * old as f64)?; } self.at.set([key], i); if self.at.wide() > old { rules.take(-12.0 * old as f64)?; } Ok(()) }
    fn place(&mut self, base: i32, n: u32, rules: &dyn Rules) -> Or<u32> { let i = self.base.len(); self.places.push(i, rules)?; self.base.push(base); self.noted.push(i, rules)?; self.note.push(n); Ok(i as u32) }
    fn passes(&self, b: usize) -> Option<usize> { if self.x.through[b] == 0 || self.x.count[b] != 1 { return None; } let u = self.x.from[b] as usize; if self.x.n[u] != 1 { return None; } let to = self.x.to[self.x.of[u] as usize]; if to < 0 { Some((-1 - to) as usize) } else { None } }
    fn item(&mut self, b: usize, n: u32, rules: &dyn Rules) -> Or<u32> {
        let n = if self.notes.size(self.x.list[b]) == 0 { 0 } else { n }; let key = (b as u64) << 32 | n as u64; if let Some(i) = self.at.get(&[key]) { return Ok(i); }
        let i = match self.passes(b) { Some(d) => self.drawn(d, self.of(b), n, rules)?, None => self.place(b as i32, n, rules)? }; self.set(key, i, rules)?; Ok(i)
    }
    fn go_to(&mut self, to: To, n: u32, rules: &dyn Rules) -> Or<u32> { match to { To::Item(b) => self.item(b, n, rules), To::Draw(d, a) => self.drawn(d, a, n, rules) } }

    fn list(&mut self) -> Mix { let mut l = self.spare.pop().unwrap_or_default(); l.clear(); l }
    fn sum(&mut self) -> Sum { Sum { out: self.list() } }

    // ---------- choices ----------
    fn number(&mut self, mix: &Mix) -> u64 {
        if mix.len() == 1 && mix[0].1 == 1.0 { return mix[0].0 as u64; } let mut l = self.list(); l.extend_from_slice(mix); l.sort_by_key(|e| e.0); self.key.clear(); for &(j, p) in &l { let b = p.to_bits(); self.key.extend([j, b as u32, (b >> 32) as u32]); } self.spare.push(l); 1 << 32 | self.mixes.number(&self.key).0 as u64
    }
    /// The place where the player takes any one of these mixes: one place and no other is that place.
    fn choice(&mut self, mixes: &[Mix], rules: &dyn Rules) -> Or<u32> { self.ids.clear(); for m in mixes { let id = self.number(m); self.ids.push(id); } if !mixes.is_empty() && mixes[0].len() == 1 && self.ids.iter().all(|&x| x == self.ids[0]) { return Ok(mixes[0][0].0); } self.chosen_of(Some(mixes), rules) }
    /// (ids: the numbers of the mixes. No mixes: each is one place, and its number is that place.)
    fn chosen_of(&mut self, mixes: Option<&[Mix]>, rules: &dyn Rules) -> Or<u32> {
        let first = if mixes.is_some() { self.ids.clone() } else { Vec::new() }; self.ids.sort_unstable(); self.ids.dedup(); if self.ids.len() >= 1 << 14 { return Err(Stop::NoLimit); }
        self.key.clear(); for &x in &self.ids { self.key.extend([(x >> 32) as u32, x as u32]); } let (k, new) = self.choices.number(&self.key); if !new { return Ok(self.chosen[k]); }
        // (Its steps stand in the order of their texts, and its room is counted by them.)
        let mut named: Vec<(String, Mix)> = Vec::new(); for &id in &self.ids { let mut l = match mixes { Some(m) => m[first.iter().position(|&x| x == id).expect("a mix")].clone(), None => vec![(id as u32, 1.0)] }; l.sort_by_key(|e| e.0); let mut t = String::new(); for (i, &(j, p)) in l.iter().enumerate() { if i > 0 { t.push(';'); } let _ = write!(t, "{j}:"); text(p, &mut t); } named.push((t, l)); }
        named.sort_by(|a, b| a.0.cmp(&b.0)); let long: usize = named.iter().map(|e| e.0.len()).sum::<usize>() + named.len().saturating_sub(1); rules.take((2 * long + 100) as f64)?; let i = self.place(-1 - self.draws as i32, 0, rules)?; self.chosen.push(i); self.flat.open(i as usize, named.len(), rules)?;
        for (_, l) in &named { let (to, p): (Vec<u32>, Vec<f64>) = l.iter().copied().unzip(); self.flat.add(self.b.free, &to, &p, 1.0, rules)?; } Ok(i)
    }
    /// Any of the places of these notes.
    fn any_of(&mut self, notes: &[u32], to: To, rules: &dyn Rules) -> Or<u32> {
        if notes.len() == 1 { return self.go_to(to, notes[0], rules); } let mut l = Vec::with_capacity(notes.len()); for &n in notes { l.push(self.go_to(to, n, rules)? as u64); } if !l.is_empty() && l.iter().all(|&j| j == l[0]) { return Ok(l[0] as u32); } self.ids = l; self.chosen_of(None, rules)
    }

    // ---------- what becomes of a note (each puts it into out, which is empty) ----------
    /// The notes after a change of the cut, each once more in out where it is not there.
    fn moved(&mut self, list: u32, n: u32, a: u32, b: u32, out: &mut Vec<u32>, rules: &dyn Rules) { match self.notes.moves(list, n, a, b, rules) { Ok(r) => for e in &self.notes.rows[r] { if !out.contains(&e.note) { out.push(e.note); } }, Err(n) => if !out.contains(&n) { out.push(n) } } }
    fn found(&mut self) -> Vec<u32> { let mut l = std::mem::take(&mut self.found); l.clear(); l }
    fn comes(&mut self, list: u32, n: u32, c: Change, cut: u32, to: To, rules: &dyn Rules) -> Or<Mix> {
        let mut sum = self.sum(); let (from, z) = (c.from as usize, (c.from + c.froms) as usize); let all = if c.froms == 0 { 1.0 } else { self.x.from_w[from..z].iter().fold(0.0, |a, w| a + w) };
        for k in 0..c.froms.max(1) as usize { let (key, w) = if c.froms == 0 { (c.key, 1.0) } else { (self.x.from_key[from + k], self.x.from_w[from + k]) }; let r = self.notes.adds(list, n, c.i, key, cut, rules); let w = w / all; for k in r { let e = self.notes.rows[k]; let j = self.go_to(to, e.note, rules)?; sum.put(j, w * e.p); } } Ok(sum.out)
    }
    fn drawn(&mut self, d: usize, a: At, n: u32, rules: &dyn Rules) -> Or<u32> {
        let n = if self.notes.size(a.list) == 0 { 0 } else { n }; let key = ((self.items + d) as u64) << 32 | n as u64; if let Some(i) = self.at.get(&[key]) { return Ok(i); } let mut sum = self.sum();
        for x in self.x.draw_of[d] as usize..self.x.draw_of[d + 1] as usize {
            let (c, b, p) = (self.x.draw_c[x], self.x.draw_to[x] as usize, self.x.draw_p[x]);
            if self.finished(b) { let j = self.item(b, 0, rules)?; sum.put(j, p); } else if c != 0 { let mix = self.comes(a.list, n, self.changes[c as usize], a.cut, To::Item(b), rules)?; sum.add(&mix, p); self.spare.push(mix); } else { let mut l = self.found(); self.moved(a.list, n, a.cut, self.x.cut[b] as u32, &mut l, rules); let j = self.any_of(&l, To::Item(b), rules)?; self.found = l; sum.put(j, p); }
        }
        let mix = sum.out; if mix.len() >= 1 << 16 { return Err(Stop::NoLimit); } let i = self.place(-1 - d as i32, n, rules)?; self.set(key, i, rules)?; self.flat.open(i as usize, 1, rules)?; let (to, p): (Vec<u32>, Vec<f64>) = mix.iter().copied().unzip(); self.flat.add(self.b.free, &to, &p, 1.0, rules)?; self.spare.push(mix); Ok(i)
    }
    /// What becomes of the note n where a result has the change c and leads to an item with the list and cut of `b`. To sum, with the chance p.
    #[allow(clippy::too_many_arguments)]
    fn after(&mut self, sum: &mut Sum, p: f64, a: At, n: u32, id: u32, b: At, to: To, rules: &dyn Rules) -> Or<()> {
        let c = if id == 0 { None } else { Some(self.changes[id as usize]) }; if self.notes.size(b.list) == 0 || c.is_some_and(|c| c.z == 1 || c.z > 2 && c.i == NONE) { let j = self.go_to(to, 0, rules)?; sum.put(j, p); return Ok(()); }
        if let Some(c) = c {
            if c.z == 2 { let j = self.go_to(to, self.b.note, rules)?; sum.put(j, p); return Ok(()); } if c.z != 0 { let mix = self.comes(self.b.none, 0, c, b.cut, to, rules)?; sum.add(&mix, p); self.spare.push(mix); return Ok(()); }
            if c.turn != 0 && c.i != NONE { let r = self.notes.turns(a.list, n, id, c.turn.checked_sub(2), c.i, a.cut, b.cut, rules); let l: Vec<u32> = self.notes.rows[r].iter().map(|e| e.note).collect(); let j = self.any_of(&l, to, rules)?; sum.put(j, p); return Ok(()); }
        }
        let gone = c.filter(|c| c.o != NONE); let new = c.filter(|c| c.i != NONE); let Some(c) = gone else { let j = self.left(&[n], a.list, new, a, b, to, rules)?; sum.put(j, p); return Ok(()); };
        let rest = self.notes.less(a.list, c.o, rules); let ways = self.notes.goings(a.list, n, c.o, c.best, rules); let mut own: Vec<Mix> = Vec::new();
        for way in ways.iter() { let mut mix = self.sum(); for (q, set) in way { let j = self.left(set, rest, new, a, b, to, rules)?; mix.put(j, *q); } if ways.len() == 1 { sum.add(&mix.out, p); self.spare.push(mix.out); return Ok(()); } own.push(mix.out); }
        let j = self.choice(&own, rules)?; self.spare.append(&mut own); sum.put(j, p); Ok(())
    }
    /// The place where any of the notes of set can be left, with a new modifier where one comes (new).
    #[allow(clippy::too_many_arguments)]
    fn left(&mut self, set: &[u32], rest: u32, new: Option<Change>, a: At, b: At, to: To, rules: &dyn Rules) -> Or<u32> {
        let mut l = self.found(); for &m in set { self.moved(rest, m, a.cut, b.cut, &mut l, rules); }
        let j = match new { Some(c) => { let mut mixes = Vec::with_capacity(l.len()); for &m in &l { mixes.push(self.comes(rest, m, c, b.cut, to, rules)?); } let j = self.choice(&mixes, rules)?; self.spare.append(&mut mixes); j } None => self.any_of(&l, to, rules)? }; self.found = l; Ok(j)
    }

    // ---------- the omen ----------
    fn known(&mut self, b: usize, rules: &dyn Rules) -> Rc<Item> {
        if let Some(k) = self.known.get(&[b as u64]) { return self.held[k as usize].clone(); } let got = rules.ask(Ask::Item, &[b as u32]); let mut x = 0; let mut next = || { x += 1; got[x - 1] };
        let omen = next() != 0.0; let on = (0..next() as usize).map(|_| (next(), next())).collect(); let n = next(); let less = if n < 0.0 { None } else { Some((0..n as usize).map(|_| (next() as i32, { let o = next(); if o < 0.0 { NONE } else { o as u32 } })).collect()) };
        let more: Vec<(u16, Vec<(f64, i32, u32)>)> = (0..next() as usize).map(|_| { let m = next() as u16; (m, (0..next() as usize).map(|_| (next(), next() as i32, next() as u32)).collect()) }).collect();
        for &(_, _, c) in more.iter().flat_map(|e| &e.1) { while self.changes.len() <= c as usize { let c = rules.ask(Ask::Change, &[self.changes.len() as u32]); let mut own: Vec<u32> = c[..8].iter().map(|&v| if v < 0.0 { NONE } else { v as u32 }).collect(); own[6] = self.x.from_key.len() as u32; for e in c[8..].chunks_exact(2) { self.x.from_key.push(e[0] as u32); self.x.from_w.push(e[1]); } self.changes.extend(Change::read(&own)); } }
        if self.held.len() >= 1000 { self.held.clear(); self.known = Table::default(); } let e = Rc::new(Item { omen, on, less, more }); self.known.set([b as u64], self.held.len() as u32); self.held.push(e.clone()); e
    }
    /// Every modifier that, by all that is known, can be the lowest of those that can be removed, and whether just these have the lowest level for certain.
    fn lowest(&mut self, b: usize, n: u32, rules: &dyn Rules) -> Option<(Vec<Low>, bool)> {
        let item = self.known(b, rules); let less = item.less.as_ref()?; let a = self.of(b); let on = &item.on; let size = self.notes.size(a.list); let c = if size > 0 { self.notes.least(a.list, n) } else { 0 }; let lines = &self.notes.lines;
        let from = if c > 1 { lines[c - 2] } else if c > 0 { 0.0 } else { f64::INFINITY }; let to = if c > 0 && c <= lines.len() { lines[c - 1] - 1.0 } else { f64::INFINITY }; let mut out: Vec<Low> = Vec::new(); let mut unknown = false; let high = on.iter().fold(f64::INFINITY, |a, r| a.min(r.1));
        let mut low: Vec<(u32, Vec<u32>)> = Vec::new(); if size > 0 { for k in self.notes.lowest(a.list, n, a.cut, true, rules) { let e = self.notes.rows[k]; match low.iter_mut().find(|l| l.0 == e.kind) { Some(l) => l.1.push(e.note), None => low.push((e.kind, vec![e.note])) } } }
        for (x, &(w, o)) in less.iter().enumerate() {
            if x < on.len() { if on.iter().enumerate().all(|(j, r)| j == x || on[x].0 <= r.1) && on[x].0 <= to { out.push(Low { w, k: 1.0, of: Some(on[x]), g: NONE, rest: Vec::new() }); } continue; }
            if o != NONE { if from <= high && let Some(l) = low.iter().find(|l| l.0 == o) { out.push(Low { w, k: f64::NAN, of: None, g: o, rest: l.1.clone() }); } continue; } unknown = true; out.push(Low { w, k: 1.0, of: None, g: NONE, rest: Vec::new() });
        }
        let level = on.iter().fold(from, |a, r| a.min(r.0)); let mut sure = !unknown && on.iter().all(|r| r.0 > level || r.1 == level) && (from > level || to == level);
        if sure && from == level { let many = self.notes.alike(a.list, n, c); if many.is_none() { sure = false; } for o in out.iter_mut().filter(|o| o.g != NONE) { o.k = many.as_ref().and_then(|m| m.iter().find(|e| e.0 == o.g)).map_or(0.0, |e| e.1 as f64); if o.k == 0.0 { sure = false; } } }
        for o in &out { debug_assert!(o.of.is_none() || o.g == NONE); } Some((out, sure))
    }
    fn omen(&mut self, b: usize, n: u32, level: u32, got: &(Vec<Low>, bool), rules: &dyn Rules) -> Or<Option<Mix>> {
        let mut whole = got.1; let mut to: Vec<(u32, f64)> = Vec::new(); let a = self.of(b);
        for o in &got.0 {
            if o.w == -1 { if self.b.dead == NONE { whole = false; } else { to.push((self.item(self.b.dead as usize, 0, rules)?, o.k)); } continue; } if o.w < 0 { return Err(Stop::NoLimit); }
            let d = self.x.spot_draw[o.w as usize * self.b.per + level as usize]; if d == -1 { return Err(Stop::NoLimit); } if d < 0 { whole = false; continue; } let a2 = self.spot(o.w as usize, rules);
            let mut left: Vec<u32> = Vec::new(); if o.g != NONE { for &n in &o.rest { if !left.contains(&n) { left.push(n); } } } else if self.notes.size(a.list) > 0 { self.moved(a.list, n, a.cut, a2.cut, &mut left, rules); } else { left.push(0); } to.push((self.any_of(&left, To::Draw(d as usize, a2), rules)?, o.k));
        }
        if to.is_empty() { return Ok(None); } let mut sum = self.sum(); if !whole { let mixes: Vec<Mix> = to.iter().map(|e| vec![(e.0, 1.0)]).collect(); let j = self.choice(&mixes, rules)?; sum.put(j, 1.0); return Ok(Some(sum.out)); } let all = to.iter().fold(0.0, |a, m| a + m.1); for (j, k) in to { sum.put(j, k / all); } Ok(Some(sum.out))
    }

    /// The step (entry m) of place i to these places.
    fn step(&mut self, i: usize, m: u16, mix: &Mix) -> Or<()> {
        let stay = mix.iter().fold(0.0, |v, e| if e.0 as usize == i { v + e.1 } else { v }); if stay >= 1.0 - 1e-12 { return Ok(()); } let f = 1.0 / (1.0 - stay); let a = self.to.len(); for &(j, p) in mix { if j as usize != i { self.to.push(j); self.p.push(p * f); } } self.own.push((m, a, self.to.len(), f)); Ok(())
    }
    /// Works on until the next look (More), the end, or more places than there may be. An error: no room (true), no limit (false).
    pub fn go(&mut self, rules: &dyn Rules) -> Result<Went, bool> { self.run(rules).map_err(|e| matches!(e, Stop::Full)) }
    fn run(&mut self, rules: &dyn Rules) -> Or<Went> {
        if self.start == NONE { self.item(self.b.item, self.b.note, rules)?; let n = if self.notes.size(self.x.list[self.b.item]) > 0 { self.b.note } else { 0 }; self.start = self.at.get(&[(self.b.item as u64) << 32 | n as u64]).expect("the start"); }
        while self.next < self.base.len() {
            let i = self.next; self.next += 1; let (b, n) = (self.base[i], self.note[i]); if b < 0 { continue; } let b = b as usize; if self.x.done[b] == 0 { self.steps_from(i, b, n, rules)?; }
            if self.own.len() >= 1 << 14 || self.own.iter().any(|e| e.2 - e.1 >= 1 << 16) { return Err(Stop::NoLimit); }
            self.flat.open(i, self.own.len(), rules)?; for &(m, a, z, f) in &self.own { self.flat.add(m, &self.to[a..z], &self.p[a..z], f, rules)?; } self.own.clear(); self.to.clear(); self.p.clear();
            if self.base.len() as f64 > self.b.most { return Ok(Went::Many); } if i & 255 == 255 { return Ok(Went::More); }
        }
        Ok(Went::Done)
    }
    fn steps_from(&mut self, i: usize, b: usize, n: u32, rules: &dyn Rules) -> Or<()> {
        let a = self.of(b);
        for u in self.x.from[b] as usize..self.x.from[b] as usize + self.x.count[b] as usize {
            let mut sum = self.sum(); for x in self.x.of[u] as usize..self.x.of[u] as usize + self.x.n[u] as usize {
                let (t, c, p) = (self.x.to[x], self.x.c[x], self.x.p[x]); if t < 0 { let d = (-1 - t) as usize; let a2 = self.spot(self.x.draw_spot[d] as usize, rules); self.after(&mut sum, p, a, n, c, a2, To::Draw(d, a2), rules)?; } else { self.result(&mut sum, p, a, n, c, t as usize, rules)?; } }
            self.step(i, self.x.entry[u], &sum.out)?; self.spare.push(sum.out);
        }
        if self.b.again != NONE && b == self.b.item && n != self.b.note { self.step(i, self.b.again as u16, &vec![(self.start, 1.0)])?; }
        let mut got = None; for q in 0..self.x.whittles.len() { let level = self.x.whittles[q]; if level == NONE || !self.known(b, rules).omen { continue; } if got.is_none() { got = Some(self.lowest(b, n, rules)); } if let Some(Some(l)) = &got && let Some(mix) = self.omen(b, n, level, l, rules)? { self.step(i, (self.b.menu + q) as u16, &mix)?; self.spare.push(mix); } }
        let item = self.known(b, rules); for (m, outs) in &item.more { let mut sum = self.sum(); for &(p, j, c) in outs { if j < 0 { return Err(Stop::NoLimit); } self.result(&mut sum, p, a, n, c, j as usize, rules)?; } self.step(i, *m, &sum.out)?; self.spare.push(sum.out); } Ok(())
    }
    #[allow(clippy::too_many_arguments)]
    fn result(&mut self, sum: &mut Sum, p: f64, a: At, n: u32, c: u32, t: usize, rules: &dyn Rules) -> Or<()> { if self.finished(t) { let j = self.item(t, 0, rules)?; sum.put(j, p); return Ok(()); } self.after(sum, p, a, n, c, self.of(t), To::Item(t), rules) }
    pub fn finish(self) -> (Build, Vec<i32>, Vec<u32>, Notes) { let n = self.base.len(); let mut flat = self.flat; flat.g.from.resize(n, 0); flat.g.count.resize(n, 0); flat.g.places = n; (flat, self.base, self.note, self.notes) }
}
