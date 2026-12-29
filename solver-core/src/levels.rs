//! The main loop of solverLevelWork (renderer/craft-solver.js): every item of the graph without levels, once for each note it can have. An item here is a pair of numbers, an item of that graph and a note. No
//! rule of the game is here; what a step makes of a note is worked out in notes.rs.

use crate::graph::Graph;
use crate::notes::{Ask, Notes, Rules};
use crate::tables::{Build, Counted, Full, Table};

/// A change that comes with a result (solverAdd). NONE where it does not have the number. turn: 0 none, 1 of a wanted modifier, 2 + k of kind k.
#[derive(Clone, Copy)]
pub struct Change { pub o: u32, pub i: u32, pub key: u32, pub best: bool, pub z: u32, pub turn: u32, pub from: u32, pub froms: u32 }
impl Change { pub fn read(list: &[u32]) -> Vec<Change> { list.chunks_exact(8).map(|c| Change { o: c[0], i: c[1], key: c[2], best: c[3] != 0, z: c[4], turn: c[5], from: c[6], froms: c[7] }).collect() } }
const NONE: u32 = u32::MAX;

/// The graph without levels and how its steps are put together (parts), and what is known of its items.
#[derive(Default)]
pub struct Plain {
    pub from: Vec<u32>, pub count: Vec<u16>, pub entry: Vec<u16>, pub done: Vec<u8>, pub through: Vec<u8>, pub open: Vec<u8>, pub seen: Vec<u8>,
    pub of: Vec<u32>, pub n: Vec<u16>, pub to: Vec<i32>, pub p: Vec<f64>, pub c: Vec<u32>, pub draw_of: Vec<u32>, pub draw_spot: Vec<u32>, pub draw_to: Vec<i32>, pub draw_p: Vec<f64>, pub draw_c: Vec<u32>, pub spot_draw: Vec<i32>,
    /// By item: its list of unwanted modifiers and its cut.
    pub list: Vec<u32>, pub cut: Vec<u8>,
    /// Eight numbers each (Change), and the pairs (key, weight) of those that have several draws.
    pub changes: Vec<u32>, pub from_key: Vec<u32>, pub from_w: Vec<f64>,
    /// By pairs of entries of the menu: 1, the first needs all that the second needs and more; 2, they are of one kind. gone: entries that are not used.
    pub pairs: Vec<u8>, pub gone: Vec<u8>,
    /// The omen's steps: the place of the lowest level that each needs among the levels (NONE: not on this item level).
    pub whittles: Vec<u32>, pub lines: Vec<f64>,
}
pub struct Begin { pub item: usize, pub note: u32, pub dead: u32, pub per: usize, pub rebuy: u32, pub roll: u16, pub menu: usize, pub none: u32, pub most: f64, pub top: usize, pub lists: u32, pub cuts: u32 }
#[derive(Clone, Copy, PartialEq)]
pub enum Went { Done, More, Many, Full }

type Mix = Vec<(u32, f64)>;
pub struct Levels {
    x: Plain, b: Begin, changes: Vec<Change>, items: usize, notes: Notes,
    pub base: Vec<i32>, pub note: Vec<u32>, pub flat: Build, pub at: Table<1>, had: Vec<u8>, pub ordinary: usize, pub next: usize, pub start: u32,
    spots: Vec<(u32, u8)>, less: Vec<Option<Box<[(u32, u32)]>>>, kept: Vec<(u32, u32)>, kept_steps: Vec<u32>, sum: Vec<f64>, touched: Vec<u32>, to: Vec<u32>, p: Vec<f64>, starts: Vec<(u16, usize, usize, f64)>,
    /// How much room the lists have, as in JavaScript: places, steps that count, sums.
    pub places: Counted, pub noted: Counted, pub steps: Counted, pub sums: usize,
    /// Lists that are not in use, so that none has to be made again.
    spare: Vec<Mix>,
}

impl Levels {
    pub fn new(x: Plain, b: Begin, rules: &dyn Rules) -> Levels {
        let items = x.done.len(); let changes = Change::read(&x.changes); let mut notes = Notes::new(b.top, x.lines.clone()); notes.know(b.lists, b.cuts, rules); let spots = vec![(NONE, 0); x.spot_draw.len() / b.per];
        Levels { x, b, changes, items, notes, base: Vec::new(), note: Vec::new(), flat: Build::default(), at: Table::default(), had: vec![0; items], ordinary: 0, next: 0, start: NONE, spots, less: Vec::new(), kept: vec![(NONE, 0); items], kept_steps: Vec::new(), sum: vec![0.0; 4096], touched: Vec::new(), to: Vec::new(), p: Vec::new(), starts: Vec::new(),
            places: Counted::new(4), noted: Counted::new(4), steps: Counted::new(4), sums: 4096, spare: Vec::new() }
    }
    fn list(&mut self) -> Mix { let mut l = self.spare.pop().unwrap_or_default(); l.clear(); l }
    fn set(&mut self, key: u64, i: u32, rules: &dyn Rules) -> Result<(), Full> { let old = self.at.wide(); if self.at.grows() { rules.take(24.0 * old as f64)?; } self.at.set([key], i); if self.at.wide() > old { rules.take(-12.0 * old as f64)?; } Ok(()) }
    fn place(&mut self, base: i32, n: u32, rules: &dyn Rules) -> Result<u32, Full> { let i = self.base.len(); self.places.push(i, rules)?; self.base.push(base); self.noted.push(i, rules)?; self.note.push(n); Ok(i as u32) }
    fn spot(&mut self, w: usize, rules: &dyn Rules) -> (u32, u32) { if self.spots[w].0 == NONE { let got = rules.ask(Ask::Spot, &[w as u32]); self.notes.know(got[0] as u32 + 1, got[1] as u32 + 1, rules); self.spots[w] = (got[0] as u32, got[1] as u8); } (self.spots[w].0, self.spots[w].1 as u32) }

    /// The draw that an item which owes a modifier passes on to.
    fn passes(&self, b: usize) -> Option<usize> { if self.x.through[b] == 0 || self.x.count[b] != 1 { return None; } let u = self.x.from[b] as usize; if self.x.n[u] != 1 { return None; } let to = self.x.to[self.x.of[u] as usize]; if to < 0 { Some((-1 - to) as usize) } else { None } }
    fn item(&mut self, b: usize, n: u32, rules: &dyn Rules) -> Result<u32, Full> {
        let n = if self.notes.size(self.x.list[b]) == 0 { 0 } else { n }; let key = (b as u64) << 32 | n as u64; if let Some(i) = self.at.get(&[key]) { return Ok(i); }
        let i = match self.passes(b) { Some(d) => self.drawn(d, self.x.list[b], self.x.cut[b] as u32, n, rules)?, None => { let i = self.place(b as i32, n, rules)?; if self.x.through[b] == 0 { self.ordinary += 1; } self.had[b] = 1; i } }; self.set(key, i, rules)?; Ok(i)
    }
    /// The draw d from an item with this list, this cut and this note.
    fn drawn(&mut self, d: usize, list: u32, cut: u32, n: u32, rules: &dyn Rules) -> Result<u32, Full> {
        let key = ((self.items + d) as u64) << 32 | n as u64; if let Some(i) = self.at.get(&[key]) { return Ok(i); }
        let (a, z) = (self.x.draw_of[d] as usize, self.x.draw_of[d + 1] as usize); let chance = self.chances(true, list, n, a, z, rules); let (mut to, mut p): (Vec<u32>, Vec<f64>) = (Vec::with_capacity(z - a), Vec::with_capacity(z - a));
        for x in a..z {
            let (c, b) = (self.x.draw_c[x], self.x.draw_to[x] as usize); let mut mix = self.list(); if c != 0 { self.comes(list, n, c, cut, 1.0, true, &mut mix, rules); } else if self.x.done[b] != 0 { mix.push((0, 1.0)); } else { self.moves(list, n, cut, self.x.cut[b] as u32, 1.0, true, &mut mix, rules); }
            for &(n2, q) in &mix { let j = self.item(b, n2, rules)?; let w = chance[x - a].1 * q; match to.iter().position(|&t| t == j) { Some(k) => p[k] += w, None => { to.push(j); p.push(w); } } } self.spare.push(mix);
        }
        self.spare.push(chance); let i = self.place(-1 - d as i32, n, rules)?; self.set(key, i, rules)?; self.flat.open(i as usize, 1, rules)?; self.flat.add(self.b.roll, &to, &p, 1.0, rules)?; Ok(i)
    }
    /// The chances of the results a to z of a draw or a step, by what the note says of those that can still come.
    fn chances(&mut self, draw: bool, list: u32, n: u32, a: usize, z: usize, rules: &dyn Rules) -> Mix {
        let mut w = self.list(); w.extend((if draw { &self.x.draw_p[a..z] } else { &self.x.p[a..z] }).iter().map(|&p| (0, p))); if self.notes.size(list) == 0 { return w; } let mut sum = 0.0;
        for (k, e) in w.iter_mut().enumerate() { let c = if draw { self.x.draw_c[a + k] } else { self.x.c[a + k] }; if c != 0 { let c = self.changes[c as usize]; if c.i < 2 && c.z == 0 { e.1 *= self.notes.fresh(list, n, c.key, rules).0; } } sum += e.1; }
        for e in &mut w { e.1 /= sum; } w
    }
    // What becomes of a note: each adds (note, front * chance) to out. first: front is 1 and stands for "nothing before it".
    fn give(&self, r: std::ops::Range<usize>, front: f64, first: bool, out: &mut Mix) { out.extend(self.notes.rows[r].iter().map(|e| (e.note, if first { e.p } else { front * e.p }))); }
    #[allow(clippy::too_many_arguments)]
    fn moves(&mut self, list: u32, n: u32, cut: u32, cut2: u32, front: f64, first: bool, out: &mut Mix, rules: &dyn Rules) { match self.notes.moves(list, n, cut, cut2, rules) { Ok(r) => self.give(r, front, first, out), Err(n) => out.push((n, front)) } }
    #[allow(clippy::too_many_arguments)]
    fn comes(&mut self, list: u32, n: u32, c: u32, cut: u32, front: f64, first: bool, out: &mut Mix, rules: &dyn Rules) {
        let c = self.changes[c as usize]; if c.froms == 0 { let r = self.notes.adds(list, n, c.i, c.key, cut, rules); return self.give(r, front, first, out); }
        let from = c.from as usize..(c.from + c.froms) as usize; let all = self.x.from_w[from.clone()].iter().fold(0.0, |a, w| a + w);
        for k in from { let (key, w) = (self.x.from_key[k], self.x.from_w[k]); let r = self.notes.adds(list, n, c.i, key, cut, rules); out.extend(self.notes.rows[r].iter().map(|e| { let q = e.p * w / all; (e.note, if first { q } else { front * q }) })); }
    }
    /// What a result with the change c makes of the note n of an item (list, cut), where it leads to one with list2 and cut2.
    #[allow(clippy::too_many_arguments)]
    fn after(&mut self, list: u32, cut: u32, n: u32, id: u32, list2: u32, cut2: u32, rules: &dyn Rules) -> Mix {
        let mut out = self.list(); if self.notes.size(list2) == 0 { out.push((0, 1.0)); return out; } let c = if id == 0 { None } else { Some(self.changes[id as usize]) }; let mut to = list;
        if let Some(c) = c {
            if c.z != 0 { if c.z == 2 { out.push((self.b.note, 1.0)); } else if c.z == 1 || c.i == NONE { out.push((0, 1.0)); } else { self.comes(self.b.none, 0, id, cut2, 1.0, true, &mut out, rules); } return out; }
            if c.turn != 0 && c.i != NONE { let r = self.notes.turns(list, n, id, c.turn.checked_sub(2), c.i, cut, cut2, rules); self.give(r, 1.0, true, &mut out); return out; }
        }
        // (A new one comes by itself: no step takes one and brings one but for a Chaos Orb, whose new one is a draw, and with a new unwanted one the wanted ones, and so the cut, stay. Should that change the JavaScript does it.)
        if let Some(c) = c && c.i != NONE { assert!(c.o == NONE && (cut == cut2 || self.notes.size(list) < 2)); self.comes(list, n, id, cut2, 1.0, true, &mut out, rules); return out; }
        match c { Some(c) if c.o != NONE => { let r = self.notes.drops(list, n, c.o, c.best, rules); self.give(r, 1.0, true, &mut out); to = self.notes.less(list, c.o, rules); } _ => out.push((n, 1.0)) }
        if cut != cut2 { let mut all = self.list(); let one = out.len() == 1 && out[0].1 == 1.0; for &(m, p) in &out { self.moves(to, m, cut, cut2, p, one, &mut all, rules); } self.spare.push(std::mem::replace(&mut out, all)); }
        out
    }
    fn put(&mut self, j: u32, q: f64, rules: &dyn Rules) -> Result<(), Full> { let j = j as usize; if j >= self.sums { let wide = (j + 1).max(2 * self.sums); rules.take(8.0 * (wide - self.sums) as f64)?; self.sums = wide; self.sum.reserve_exact(wide - self.sum.len()); self.sum.resize(wide, 0.0); } if self.sum[j] == 0.0 { self.touched.push(j as u32); } self.sum[j] += q; Ok(()) }
    fn clear(&mut self) { for &j in &self.touched { self.sum[j as usize] = 0.0; } self.touched.clear(); }
    /// The step (entry m) of place i is whole.
    fn close(&mut self, i: usize, m: u16) {
        let stay = self.sum.get(i).copied().unwrap_or(0.0); if stay >= 1.0 - 1e-12 { return self.clear(); } let f = 1.0 / (1.0 - stay); let a = self.to.len();
        for &j in &self.touched { if j as usize != i { self.to.push(j); self.p.push(self.sum[j as usize] * f); } } self.clear(); self.starts.push((m, a, self.to.len(), f));
    }
    fn alike(&self, u: usize, v: usize) -> bool {
        let x = &self.x; if x.n[u] != x.n[v] { return false; } let (a, b, n) = (x.of[u] as usize, x.of[v] as usize, x.n[u] as usize);
        if n == 1 && x.to[a] < 0 && x.to[b] < 0 && x.c[a] == x.c[b] && self.x.pairs[x.entry[u] as usize * self.b.menu + x.entry[v] as usize] & 2 != 0 {
            let (d, e) = ((-1 - x.to[a]) as usize, (-1 - x.to[b]) as usize); if d == e { return true; } let (a, z, b, y) = (x.draw_of[d] as usize, x.draw_of[d + 1] as usize, x.draw_of[e] as usize, x.draw_of[e + 1] as usize);
            return z - a == y - b && x.draw_to[a..z] == x.draw_to[b..y] && x.draw_p[a..z] == x.draw_p[b..y] && x.draw_c[a..z] == x.draw_c[b..y];
        }
        x.to[a..a + n] == x.to[b..b + n] && x.p[a..a + n] == x.p[b..b + n] && x.c[a..a + n] == x.c[b..b + n]
    }
    /// The steps of item b: of those that do the same the ones that need nothing the others do not.
    fn steps_of(&mut self, b: usize, rules: &dyn Rules) -> Result<std::ops::Range<usize>, Full> {
        if self.kept[b].0 == NONE {
            let x = &self.x; let list: Vec<usize> = if !x.seen.is_empty() && x.seen[b] == 0 { Vec::new() } else { (x.from[b] as usize..x.from[b] as usize + x.count[b] as usize).filter(|&u| x.gone.is_empty() || x.gone[x.entry[u] as usize] == 0).collect() }; let a = self.kept_steps.len(); let mut n = 0;
            for &u in &list { if !list.iter().any(|&v| v != u && self.x.pairs[self.x.entry[u] as usize * self.b.menu + self.x.entry[v] as usize] & 1 != 0 && self.alike(u, v)) { self.steps.push(self.kept_steps.len(), rules)?; self.kept_steps.push(u as u32); n += 1; } } self.kept[b] = (a as u32, n);
        }
        let (a, n) = self.kept[b]; Ok(a as usize..(a + n) as usize)
    }
    /// Works on until the next look at the clock (More), the end, more items than there may be, or no room.
    pub fn go(&mut self, rules: &dyn Rules) -> Went { self.run(rules).unwrap_or(Went::Full) }
    fn run(&mut self, rules: &dyn Rules) -> Result<Went, Full> {
        if self.start == NONE { self.start = self.item(self.b.item, self.b.note, rules)?; }
        while self.next < self.base.len() {
            let i = self.next; self.next += 1; let (b, n) = (self.base[i], self.note[i]); if b < 0 { continue; } let b = b as usize; if self.x.done[b] == 0 { self.steps_from(i, b, n, rules)?; }
            if self.ordinary as f64 > self.b.most { return Ok(Went::Many); } if i & 127 == 127 { return Ok(Went::More); }
        }
        Ok(Went::Done)
    }
    fn steps_from(&mut self, i: usize, b: usize, n: u32, rules: &dyn Rules) -> Result<(), Full> {
        let (list, cut) = (self.x.list[b], self.x.cut[b] as u32);
        for q in self.steps_of(b, rules)? {
            let u = self.kept_steps[q] as usize; let (a, z) = (self.x.of[u] as usize, self.x.of[u] as usize + self.x.n[u] as usize); let chance = if z - a == 1 { None } else { Some(self.chances(false, list, n, a, z, rules)) };
            for x in a..z {
                let (t, c) = (self.x.to[x], self.x.c[x]); let p = chance.as_ref().map_or(self.x.p[x], |w| w[x - a].1);
                if t < 0 { let d = (-1 - t) as usize; let (l2, c2) = self.spot(self.x.draw_spot[d] as usize, rules); let mix = self.after(list, cut, n, c, l2, c2, rules); for &(n2, q) in &mix { let j = self.drawn(d, l2, c2, n2, rules)?; self.put(j, p * q, rules)?; } self.spare.push(mix); }
                else { let t = t as usize; if self.x.done[t] != 0 || t == self.b.dead as usize { let j = self.item(t, 0, rules)?; self.put(j, p, rules)?; continue; } let mix = self.after(list, cut, n, c, self.x.list[t], self.x.cut[t] as u32, rules); for &(n2, q) in &mix { let j = self.item(t, n2, rules)?; self.put(j, p * q, rules)?; } self.spare.push(mix); }
            }
            if let Some(w) = chance { self.spare.push(w); } self.close(i, self.x.entry[u]);
        }
        if self.b.rebuy != NONE && b == self.b.item && n != self.b.note { self.put(self.start, 1.0, rules)?; self.close(i, self.b.rebuy as u16); }
        if self.x.open[b] != 0 { for q in 0..self.x.whittles.len() { let level = self.x.whittles[q]; if level != NONE && self.omen(b, n, list, cut, level, rules)? { self.close(i, (self.b.menu + q) as u16); } else { self.clear(); } } }
        self.flat.open(i, self.starts.len(), rules)?; for &(m, a, z, f) in &self.starts { self.flat.add(m, &self.to[a..z], &self.p[a..z], f, rules)?; } self.starts.clear(); self.to.clear(); self.p.clear(); Ok(())
    }
    fn omen(&mut self, b: usize, n: u32, list: u32, cut: u32, level: u32, rules: &dyn Rules) -> Result<bool, Full> {
        let out = self.notes.lowest(list, n, cut, false, rules); if out.is_empty() { return Ok(false); } if self.less.is_empty() { self.less.resize(self.items, None); } if self.less[b].is_none() { let got = rules.ask(Ask::Removed, &[b as u32]); self.less[b] = Some(got.chunks_exact(2).map(|e| (e[0] as u32, if e[1] < 0.0 { NONE } else { e[1] as u32 })).collect()); }
        for k in out { let e = self.notes.rows[k]; let w = self.less[b].as_ref().and_then(|l| l.iter().find(|x| x.0 == e.kind)).map_or(NONE, |x| x.1); if w == NONE { return Ok(false); } let d = self.x.spot_draw[w as usize * self.b.per + level as usize]; if d < 0 { return Ok(false); } let (l2, c2) = self.spot(w as usize, rules); let j = self.drawn(d as usize, l2, c2, e.note, rules)?; self.put(j, e.p, rules)?; }
        Ok(true)
    }
    /// The graph, its base and notes, which items of the plain graph have come up, and the notes.
    pub fn finish(self) -> (Build, Vec<i32>, Vec<u32>, Vec<u8>, Notes) { let n = self.base.len(); let mut flat = self.flat; let mut g = std::mem::take(&mut flat.g); g.from.resize(n, 0); g.count.resize(n, 0); flat.g = Graph { places: n, ..g }; (flat, self.base, self.note, self.had, self.notes) }
}
