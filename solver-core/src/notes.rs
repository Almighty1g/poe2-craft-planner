//! The arithmetic of the notes: what is known of the levels of an item's unwanted modifiers, and what a step makes of it (solverNotes in renderer/craft-solver.js, function by function, with every sum in its
//! order and every note numbered when it is numbered there). No rule of the game is here. How likely a level is, what a new modifier can be, and what a Flux makes of a level are asked for (`Rules`), once for
//! each case. Where a list or a cut is larger than the room for it here, the module gives up, and the JavaScript does the work.

use crate::tables::{Names, Room, Table};
use std::rc::Rc;

/// What is asked of the page. With the numbers that go with it, and what comes back:
#[derive(Clone, Copy)]
#[repr(u32)]
pub enum Ask {
    /// kind -> the chance of each class, 0 to top; then for each class how many levels, and of each the level and its chance
    Prior,
    /// key -> the chance of each class for a new modifier
    Draw,
    /// key, list, then for each side how many entries and the entries (above, up to, how many) -> the weight that is left, the chance of each class
    Given,
    /// change, 0 or the class before + 1 -> 1 where no class changes, then classes with their chances
    Turn,
    /// list -> a number for the groups that its kinds take out, how many modifiers, their kinds; how many notes there are, and of each cut, lowest class, sorts in it, and how many of each sort in each part
    List,
    /// cut -> the last class of each part
    Cut,
    /// list, kind -> the list without one of that kind
    Without,
    /// list, kind -> the list with one more of it
    With,
    /// spot -> its list and its cut
    Spot,
    /// item -> kind and spot (-1: none), for each kind that a removal can take
    Removed,
    /// item -> for the lower limit what holds for every note of it (limit::Item): may the omen be used; how many wanted ones can go, and of each its lowest and highest level; how many removals (-1: none), and of each spot and kind (-1); how
    /// many further steps, and of each its entry, how many results, and of each chance, item and change
    Item,
    /// change -> its eight numbers (Change; -1: none), and the pairs of its draws
    Change,
}
pub trait Rules: Room {
    fn ask(&self, what: Ask, given: &[u32]) -> Vec<f64>;
    /// x ** n, as JavaScript works it out.
    fn pow(&self, x: f64, n: f64) -> f64;
}

/// (How many different sorts a list can have here, and parts a cut.)
const SORTS: usize = 8;
const PARTS: usize = 24;
type Few = [u8; SORTS];
type Rows = [[u8; PARTS]; SORTS];

struct Kind { cls: Vec<f64>, at: Vec<Vec<(f64, f64)>> }
struct Cut { hi: Vec<usize>, lo: Vec<usize>, of: Vec<usize> }
struct List { gone: u32, kinds: Vec<u32>, sorts: Vec<u32>, many: Vec<u8>, notes: Vec<u32>, less: Vec<(u32, u32)>, plus: Vec<(u32, u32)> }
impl List { fn sort(&self, g: u32) -> Option<usize> { self.sorts.iter().position(|&s| s == g) } }
#[derive(Clone, Copy)]
struct Note { list: u32, id: u32, cut: u32, class: u8, mask: u8, at: u32 }
#[derive(Clone, Copy)]
struct Way { e: Few, r: Few, p: f64 }
/// One entry of a table: a note, its chance, and for the omen the kind that goes.
#[derive(Clone, Copy)]
pub struct Row { pub note: u32, pub kind: u32, pub p: f64 }
type Mix = Vec<(u32, f64)>;
/// One way a modifier can go: chances, and with each the notes that can be left.
pub type Going = Vec<(f64, Vec<u32>)>;
struct Joined { n: usize, note: u32, new: u32, had: u32, list: u32, cut: u32, rows: Rows, mine: usize, class: usize, mask: u32 }

#[derive(Default)]
pub struct Notes {
    /** The levels of what is on the item don't weigh on a new one (M.even: the lower limit). */ pub even: bool, pub top: usize, pub lines: Vec<f64>, goings: Table<2>, gone: Vec<Rc<Vec<Going>>>, kinds: Vec<Option<Rc<Kind>>>, draws: Table<1>, drawn: Vec<Rc<Vec<f64>>>, cuts: Vec<Rc<Cut>>, lists: Vec<List>, all: Vec<Note>, pool: Vec<u8>, slots: Vec<u32>, ways: Vec<Option<Rc<Vec<Way>>>>,
    picks: Names, picked: Vec<Few2>, given: Names, said: Vec<Rc<(f64, Vec<f64>)>>, news: Table<2>, new: Vec<Rc<(f64, Vec<f64>)>>, turns: Table<1>, turned: Vec<Rc<(bool, Vec<(usize, f64)>)>>, memo: Table<2>, spans: Vec<(u32, u32)>, pub rows: Vec<Row>,
}
type Few2 = [f64; SORTS];
const NONE: u32 = u32::MAX;

fn add_up(mix: impl Iterator<Item = (u32, f64)>) -> Mix { let mut out: Mix = Vec::new(); for (n, p) in mix { if p > 0.0 { match out.iter_mut().find(|e| e.0 == n) { Some(e) => e.1 += p, None => out.push((n, p)) } } } out }
fn choose(n: usize, k: usize) -> f64 { let mut v = 1.0; for i in 0..k { v = v * (n - i) as f64 / (i + 1) as f64; } v }
fn power(x: f64, n: usize, rules: &dyn Rules) -> f64 { match n { 0 => 1.0, 1 => x, _ => rules.pow(x, n as f64) } }

impl Notes {
    pub fn new(top: usize, lines: Vec<f64>) -> Notes { Notes { top, lines, slots: vec![NONE; 1024], ..Notes::default() } }

    // ---------- what the page knows ----------
    /// The first so many lists and cuts, as the page has them.
    pub fn know(&mut self, lists: u32, cuts: u32, rules: &dyn Rules) {
        while self.cuts.len() < cuts as usize { let id = self.cuts.len() as u32; assert!(id < 256); let hi: Vec<usize> = rules.ask(Ask::Cut, &[id]).iter().map(|&h| h as usize).collect(); assert!(hi.len() <= PARTS); let mut lo = vec![0]; lo.extend(&hi[..hi.len() - 1]); let of = (0..=self.top).map(|c| hi.iter().position(|&h| c <= h).unwrap_or(0)).collect(); self.cuts.push(Rc::new(Cut { hi, lo, of })); }
        while self.lists.len() < lists as usize {
            let id = self.lists.len() as u32; let got: Vec<u32> = rules.ask(Ask::List, &[id]).iter().map(|&x| x as u32).collect(); let n = got[1] as usize; let kinds = got[2..2 + n].to_vec(); let mut sorts: Vec<u32> = Vec::new(); for &k in &kinds { if !sorts.contains(&k) { sorts.push(k); } }
            assert!(sorts.len() <= SORTS && kinds.iter().all(|&k| k < 65536)); let many = sorts.iter().map(|g| kinds.iter().filter(|&k| k == g).count() as u8).collect(); let long = sorts.len(); self.lists.push(List { gone: got[0], kinds, sorts, many, notes: Vec::new(), less: Vec::new(), plus: Vec::new() }); let mut x = 3 + n;
            for _ in 0..got[2 + n] { let (cut, class, mask) = (got[x], got[x + 1], got[x + 2]); x += 3; self.know(0, cut + 1, rules); let parts = self.cuts[cut as usize].hi.len(); let mut rows = Rows::default(); for row in rows.iter_mut().take(long) { for v in row.iter_mut().take(parts) { *v = got[x] as u8; x += 1; } } self.some(id, cut, &rows, class as usize, mask); }
        }
    }
    pub fn size(&self, list: u32) -> usize { self.lists[list as usize].kinds.len() }
    fn without(&mut self, s: u32, g: u32, rules: &dyn Rules) -> u32 { if let Some(e) = self.lists[s as usize].less.iter().find(|e| e.0 == g) { return e.1; } let t = rules.ask(Ask::Without, &[s, g])[0] as u32; self.know(t + 1, 0, rules); self.lists[s as usize].less.push((g, t)); t }
    fn with_one(&mut self, s: u32, g: u32, rules: &dyn Rules) -> u32 { if let Some(e) = self.lists[s as usize].plus.iter().find(|e| e.0 == g) { return e.1; } let t = rules.ask(Ask::With, &[s, g])[0] as u32; self.know(t + 1, 0, rules); self.lists[s as usize].plus.push((g, t)); t }
    fn prior(&mut self, g: u32, rules: &dyn Rules) -> Rc<Kind> {
        let g = g as usize; if self.kinds.len() <= g { self.kinds.resize(g + 1, None); } if let Some(k) = &self.kinds[g] { return k.clone(); }
        let got = rules.ask(Ask::Prior, &[g as u32]); let mut x = self.top + 1; let at = (0..=self.top).map(|_| { let n = got[x] as usize; x += 1; (0..n).map(|_| { x += 2; (got[x - 2], got[x - 1]) }).collect() }).collect(); let k = Rc::new(Kind { cls: got[..=self.top].to_vec(), at }); self.kinds[g] = Some(k.clone()); k
    }
    fn draw(&mut self, key: u32, rules: &dyn Rules) -> Rc<Vec<f64>> {
        if let Some(k) = self.draws.get(&[key as u64]) { return self.drawn[k as usize].clone(); } let d = Rc::new(rules.ask(Ask::Draw, &[key])); self.draws.set([key as u64], self.drawn.len() as u32); self.drawn.push(d.clone()); d
    }
    fn way_of(&mut self, change: u32, k: usize, rules: &dyn Rules) -> Rc<(bool, Vec<(usize, f64)>)> {
        let key = [(change as u64) << 32 | k as u64]; if let Some(t) = self.turns.get(&key) { return self.turned[t as usize].clone(); } let got = rules.ask(Ask::Turn, &[change, k as u32]);
        let t = Rc::new((got[0] != 0.0, got[1..].chunks_exact(2).map(|e| (e[0] as usize, e[1])).collect())); self.turns.set(key, self.turned.len() as u32); self.turned.push(t.clone()); t
    }

    // ---------- the notes ----------
    fn two(&self, a: u32, b: u32) -> u32 { a + (self.top as u32 + 1) * b }
    fn pair(&self, note: u32) -> [u32; 2] { let b = self.top as u32 + 1; [note % b, note / b] }
    fn note(&self, s: u32, note: u32) -> (Note, usize) { let k = self.lists[s as usize].notes[note as usize] as usize; (self.all[k], k) }
    fn rows_of(&self, n: &Note) -> Rows { let (sorts, parts) = (self.lists[n.list as usize].sorts.len(), self.cuts[n.cut as usize].hi.len()); let mut rows = Rows::default(); for (x, row) in rows.iter_mut().enumerate().take(sorts) { let a = n.at as usize + x * parts; row[..parts].copy_from_slice(&self.pool[a..a + parts]); } rows }
    fn hash(list: u32, cut: u32, class: u8, mask: u8, rows: &[u8]) -> usize { let mut h = (list as u64) << 32 | (cut as u64) << 16 | (class as u64) << 8 | mask as u64; for c in rows.chunks(8) { let mut w = [0u8; 8]; w[..c.len()].copy_from_slice(c); h = (h.rotate_left(5) ^ u64::from_le_bytes(w)).wrapping_mul(0x9E37_79B9_7F4A_7C15); h ^= h >> 29; } (h ^ h >> 32) as usize }
    /// The number of a note of three and more, a new one where there is none yet.
    fn some(&mut self, s: u32, cut: u32, rows: &Rows, class: usize, mask: u32) -> u32 {
        let (sorts, parts) = (self.lists[s as usize].sorts.len(), self.cuts[cut as usize].hi.len()); let mut flat = [0u8; SORTS * PARTS]; for x in 0..sorts { flat[x * parts..(x + 1) * parts].copy_from_slice(&rows[x][..parts]); } let flat = &flat[..sorts * parts]; let (class, mask) = (class as u8, mask as u8);
        let wide = self.slots.len() - 1; let mut z = Notes::hash(s, cut, class, mask, flat) & wide; while self.slots[z] != NONE { let n = &self.all[self.slots[z] as usize]; if n.list == s && n.cut == cut && n.class == class && n.mask == mask && self.pool[n.at as usize..n.at as usize + flat.len()] == *flat { return n.id; } z = (z + 1) & wide; }
        // (From 2^20 notes of one list on, the JavaScript mixes up what it remembers of them: it has to come to that by itself.)
        let id = self.lists[s as usize].notes.len() as u32; assert!(id < (1 << 20) - 1); let k = self.all.len() as u32; self.slots[z] = k; self.lists[s as usize].notes.push(k); self.all.push(Note { list: s, id, cut, class, mask, at: self.pool.len() as u32 }); self.pool.extend_from_slice(flat);
        if 2 * self.all.len() > self.slots.len() { let size = 2 * self.slots.len(); self.slots = vec![NONE; size]; for (k, n) in self.all.iter().enumerate() { let long = self.lists[n.list as usize].sorts.len() * self.cuts[n.cut as usize].hi.len(); let mut z = Notes::hash(n.list, n.cut, n.class, n.mask, &self.pool[n.at as usize..n.at as usize + long]) & (size - 1); while self.slots[z] != NONE { z = (z + 1) & (size - 1); } self.slots[z] = k as u32; } }
        id
    }
    fn over(&self, s: u32, t: u32, mask: u32) -> u32 { if s == t { return mask; } let (a, b) = (&self.lists[s as usize], &self.lists[t as usize]); let mut out = 0; for (x, &g) in a.sorts.iter().enumerate() { if mask >> x & 1 != 0 && let Some(y) = b.sort(g) { out |= 1 << y; } } out }
    /// Rows by sort of list s as those of list t.
    fn as_rows(&self, s: u32, t: u32, at: &Rows) -> Rows { let mut out = Rows::default(); for (y, &g) in self.lists[t as usize].sorts.iter().enumerate() { if let Some(x) = self.lists[s as usize].sort(g) { out[y] = at[x]; } } out }
    fn part(&mut self, g: u32, lo: usize, hi: usize, rules: &dyn Rules) -> f64 { let q = self.prior(g, rules); let mut s = 0.0; for k in lo + 1..=hi { s += q.cls[k]; } s }
    fn classes(&mut self, g: u32, lo: usize, hi: usize, rules: &dyn Rules) -> Vec<(usize, f64)> { let q = self.prior(g, rules); let n = self.part(g, lo, hi, rules); (lo + 1..=hi).filter(|&k| n <= 0.0 || q.cls[k] > 0.0).map(|k| (k, if n > 0.0 { q.cls[k] / n } else { 1.0 / (hi - lo) as f64 })).collect() }

    fn ways_of(&mut self, s: u32, note: u32, rules: &dyn Rules) -> Rc<Vec<Way>> {
        let (n, k) = self.note(s, note); if let Some(Some(w)) = self.ways.get(k) { return w.clone(); }
        let (at, cut, c, mask) = (self.rows_of(&n), self.cuts[n.cut as usize].clone(), n.class as usize, n.mask); let b = cut.of[c]; let hi = cut.hi[b]; let sorts = self.lists[s as usize].sorts.clone(); let mut out = vec![Way { e: Few::default(), r: Few::default(), p: 1.0 }];
        for (x, &g) in sorts.iter().enumerate() {
            let l = at[x][b] as usize; let (a, z) = (self.part(g, c - 1, c, rules), self.part(g, c, hi, rules)); let from = (mask >> x & 1) as usize; let most = if from != 0 { l } else { 0 }; let mut sum = 0.0; let mut each: Vec<(usize, f64)> = Vec::new();
            for n in from..=most { let w = choose(l, n) * if a + z > 0.0 { power(a / (a + z), n, rules) * power(z / (a + z), l - n, rules) } else { 1.0 }; if w > 0.0 || most == from { sum += w; each.push((n, w)); } }
            let each: Vec<(usize, f64)> = if sum > 0.0 { each.iter().map(|&(n, v)| (n, v / sum)).collect() } else { (from..=most).map(|n| (n, 1.0 / (most + 1 - from) as f64)).collect() };
            out = out.iter().flat_map(|w| each.iter().map(move |&(n, v)| { let mut w2 = *w; w2.e[x] = n as u8; w2.p = w.p * v; w2 })).collect();
        }
        out.retain(|w| w.p > 0.0); for w in &mut out { for x in 0..sorts.len() { w.r[x] = at[x][b] - w.e[x]; } } let out = Rc::new(out); if self.ways.len() <= k { self.ways.resize(k + 1, None); } self.ways[k] = Some(out.clone()); out
    }
    /// Of modifiers of the sorts of s (r of each) with classes above lo up to hi: the lowest class and the sorts in it, as (class, sorts, chance).
    #[allow(clippy::too_many_arguments)]
    fn settle(&mut self, s: u32, r: &Few, lo: usize, hi: usize, p: f64, rules: &dyn Rules) -> Vec<(usize, u32, f64)> {
        let sorts = self.lists[s as usize].sorts.clone(); let on: Vec<usize> = (0..sorts.len()).filter(|&x| r[x] > 0).collect(); let mut sum = 0.0; let mut out = Vec::new();
        for c in lo + 1..=hi {
            let share = |n: &mut Notes, from: usize| -> Vec<f64> { on.iter().map(|&x| { let all = n.part(sorts[x], lo, hi, rules); if all > 0.0 { n.part(sorts[x], from, hi, rules) / all } else { (hi - from) as f64 / (hi - lo) as f64 } }).collect() }; let (from, above) = (share(self, c - 1), share(self, c));
            for bits in 1u32..1 << on.len() { let (mut v, mut mask) = (p, 0); for i in 0..on.len() { let n = r[on[i]] as usize; if bits >> i & 1 != 0 { v *= power(from[i], n, rules) - power(above[i], n, rules); mask |= 1 << on[i]; } else { v *= power(above[i], n, rules); } } if v > 1e-300 { sum += v; out.push((c, mask, v)); } }
        }
        for e in &mut out { e.2 = e.2 * p / sum; } out
    }
    fn pick(&mut self, s: u32, e: &Few, c: usize, rules: &dyn Rules) -> Few2 {
        let sorts = self.lists[s as usize].sorts.clone(); let mut key = vec![c as u32]; for (x, &g) in sorts.iter().enumerate() { if e[x] > 0 { key.extend([x as u32, g, e[x] as u32]); } } let (k, new) = self.picks.number(&key); if !new { return self.picked[k]; }
        let at: Vec<Option<Vec<(f64, f64)>>> = sorts.iter().enumerate().map(|(x, &g)| if e[x] > 0 { let q = self.prior(g, rules); Some(if q.at[c].is_empty() { vec![(if c > 1 { self.lines[c - 2] } else { 0.0 }, 1.0)] } else { q.at[c].clone() }) } else { None }).collect(); let mut v = Few2::default();
        for (x, a) in at.iter().enumerate() { let Some(a) = a else { continue }; let mut sum = 0.0;
            for &(l, p) in a { let mut poly = vec![1.0]; for (y, b) in at.iter().enumerate() { let Some(b) = b else { continue }; let n = e[y] - (x == y) as u8; if n == 0 { continue; } let (mut gt, mut eq) = (0.0, 0.0); for &(m, q) in b { if m > l { gt += q; } else if m == l { eq += q; } }
                    for _ in 0..n { let mut next = vec![0.0; poly.len() + 1]; for (j, &w) in poly.iter().enumerate() { next[j] += w * gt; next[j + 1] += w * eq; } poly = next; } } for (j, &w) in poly.iter().enumerate() { sum += p * w / (j + 1) as f64; } }
            v[x] = sum * e[x] as f64; }
        let n = v[..sorts.len()].iter().fold(0.0, |a, b| a + b); for x in &mut v[..sorts.len()] { *x /= n; } self.picked.push(v); v
    }
    /// What is left of a list s of three or more when one of sort x has gone (leaves in solverNotes): notes and chances, as they come.
    #[allow(clippy::too_many_arguments)]
    fn leaves(&mut self, out: &mut Mix, s: u32, x: usize, cut: u32, at: &Rows, e: &Few, r: &Few, c: usize, p: f64, low: Option<usize>, rules: &dyn Rules) {
        let sorts = self.lists[s as usize].sorts.clone(); let t = self.without(s, sorts[x], rules); let q = self.cuts[cut as usize].clone(); let b = q.of[c]; let parts = q.hi.len();
        if self.size(t) == 2 {
            let mut left: Vec<(u32, Vec<(usize, f64)>)> = Vec::new();
            for (y, &g) in sorts.iter().enumerate() {
                let one = |n: &mut Notes, left: &mut Vec<(u32, Vec<(usize, f64)>)>, b2: usize, lo: usize, hi: usize| { let all = n.classes(g, lo, hi, rules);
                    left.push((g, if y == x && low == Some(b2) { (0..all.len()).map(|i| { let up = all[i + 1..].iter().fold(0.0, |a, z| a + z.1); (all[i].0, rules.pow(all[i].1 + up, 2.0) - rules.pow(up, 2.0)) }).collect() } else { all })); };
                for _ in 0..e[y] { left.push((g, vec![(c, 1.0)])); } for _ in 0..r[y] { one(self, &mut left, b, c, q.hi[b]); } for b2 in 0..parts { if b2 != b { for _ in 0..at[y][b2] { one(self, &mut left, b2, q.lo[b2], q.hi[b2]); } } }
            }
            for &(a, pa) in &left[0].1 { for &(z, pz) in &left[1].1 { let (a, z) = (a as u32, z as u32); out.push((if left[0].0 == left[1].0 && a > z { self.two(z, a) } else { self.two(a, z) }, p * pa * pz)); } } return;
        }
        let now = self.as_rows(s, t, at); if e.iter().any(|&v| v > 0) { let mask = (0..SORTS).fold(0, |m, y| if e[y] > 0 { m | 1 << y } else { m }); let mask = self.over(s, t, mask); let n = self.some(t, cut, &now, c, mask); return out.push((n, p)); }
        let mut row = None; if r.iter().any(|&v| v > 0) { row = Some((*r, c, q.hi[b])); } else { for b2 in b + 1..parts { let mut col = Few::default(); for y in 0..sorts.len() { col[y] = at[y][b2]; } if col.iter().any(|&v| v > 0) { row = Some((col, q.lo[b2], q.hi[b2])); break; } } }
        if let Some((r, lo, hi)) = row { for (c2, mask, v) in self.settle(s, &r, lo, hi, p, rules) { let mask = self.over(s, t, mask); let n = self.some(t, cut, &now, c2, mask); out.push((n, v)); } }
    }
    /// n modifiers of a sort with classes above lo up to hi, over the parts of the cut q.
    fn share(&mut self, g: u32, n: usize, lo: usize, hi: usize, q: &Cut, rules: &dyn Rules) -> Vec<([u8; PARTS], f64)> {
        let mut to: Vec<(usize, f64)> = Vec::new(); let all = self.part(g, lo, hi, rules); for k in 0..q.hi.len() { let (l, h) = (lo.max(q.lo[k]), hi.min(q.hi[k])); if h > l { let v = if all > 0.0 { self.part(g, l, h, rules) / all } else { (h - l) as f64 / (hi - lo) as f64 }; if v > 0.0 { to.push((k, v)); } } }
        let mut out = vec![([0u8; PARTS], 1.0, n)];
        for i in 0..to.len() { let k = to[i].0; let rest = to[i..].iter().fold(0.0, |a, z| a + z.1); let v = to[i].1 / rest; let mut next = Vec::new();
            for &(row, p, m) in &out { if i == to.len() - 1 { let mut r2 = row; r2[k] += m as u8; next.push((r2, p, 0)); } else { for j in 0..=m { let mut r2 = row; r2[k] += j as u8; next.push((r2, p * choose(m, j) * power(v, j, rules) * power(1.0 - v, m - j, rules), m - j)); } } } out = next; }
        out.into_iter().map(|(r, p, _)| (r, p)).collect()
    }
    fn moved(&mut self, s: u32, note: u32, to: u32, rules: &dyn Rules) -> Mix {
        let (n, _) = self.note(s, note); let (at, q, q2, c, mask) = (self.rows_of(&n), self.cuts[n.cut as usize].clone(), self.cuts[to as usize].clone(), n.class as usize, n.mask as u32); let b = q.of[c]; let sorts = self.lists[s as usize].sorts.clone(); let mut out = Mix::new();
        for w in self.ways_of(s, note, rules).iter() {
            let mut all = vec![(Rows::default(), w.p)];
            for (x, &g) in sorts.iter().enumerate() {
                let mut own = vec![([0u8; PARTS], 1.0)]; own[0].0[q2.of[c]] += w.e[x];
                let mut more = |me: &mut Notes, n: usize, lo: usize, hi: usize| { if n == 0 { return; } let l = me.share(g, n, lo, hi, &q2, rules); let mut m: Vec<([u8; PARTS], f64)> = Vec::new(); for &(row, p) in &own { for &(r2, v) in &l { let mut sum = row; for k in 0..PARTS { sum[k] += r2[k]; } match m.iter_mut().find(|e| e.0 == sum) { Some(e) => e.1 += p * v, None => m.push((sum, p * v)) } } } own = m; };
                more(self, w.r[x] as usize, c, q.hi[b]); for b2 in 0..q.hi.len() { if b2 != b { more(self, at[x][b2] as usize, q.lo[b2], q.hi[b2]); } }
                all = all.iter().flat_map(|&(at, p)| own.iter().map(move |&(row, v)| { let mut a = at; a[x] = row; (a, p * v) })).collect();
            }
            for (at, p) in &all { let n = self.some(s, to, at, c, mask); out.push((n, *p)); }
        }
        out
    }
    /// Every way one of kind g can go from a list of three or more (goes in solverNotes): f(way the levels lie, chance, notes that can be left).
    fn goes(&mut self, s: u32, note: u32, g: u32, best: bool, rules: &dyn Rules, f: &mut dyn FnMut(usize, &Way, f64, &mut Mix)) {
        let l = &self.lists[s as usize]; let x = l.sort(g).expect("a kind of the list"); let m = l.many[x] as f64; let (n, _) = self.note(s, note); let (at, q, c) = (self.rows_of(&n), self.cuts[n.cut as usize].clone(), n.class as usize); let b = q.of[c]; let parts = q.hi.len();
        let high = if best { (0..parts).rev().find(|&k| at[x][k] > 0) } else { None }; let less = |a: &Few| { let mut a = *a; a[x] -= 1; a }; let less_at = |k: usize| { let mut a = at; a[x][k] -= 1; a }; let mut left = Mix::new();
        for (i, w) in self.ways_of(s, note, rules).iter().enumerate() {
            let from = if best && high == Some(b) { if w.r[x] > 0 { 2 } else { 1 } } else { 0 }; let mut put = |left: &mut Mix, p: f64| { f(i, w, p, left); left.clear(); };
            if if best { from == 1 } else { w.e[x] > 0 } { self.leaves(&mut left, s, x, n.cut, &less_at(b), &less(&w.e), &w.r, c, 1.0, None, rules); put(&mut left, if best { 1.0 } else { w.e[x] as f64 / m }); }
            if if best { from == 2 } else { w.r[x] > 0 } { self.leaves(&mut left, s, x, n.cut, &less_at(b), &w.e, &less(&w.r), c, 1.0, if best { Some(b) } else { None }, rules); put(&mut left, if best { 1.0 } else { w.r[x] as f64 / m }); }
            for k in 0..parts { if k != b && at[x][k] > 0 && (!best || Some(k) == high) { self.leaves(&mut left, s, x, n.cut, &less_at(k), &w.e, &w.r, c, 1.0, if best { Some(k) } else { None }, rules); put(&mut left, if best { 1.0 } else { at[x][k] as f64 / m }); } }
        }
    }
    fn dropped(&mut self, s: u32, note: u32, g: u32, best: bool, rules: &dyn Rules) -> Mix {
        let l = &self.lists[s as usize]; if l.kinds.len() == 1 { return vec![(0, 1.0)]; } if l.kinds.len() == 2 { let c = self.pair(note); return if l.kinds[0] != l.kinds[1] { vec![(c[(l.kinds[0] == g) as usize], 1.0)] } else if best { vec![(c[0], 1.0)] } else { vec![(c[0], 0.5), (c[1], 0.5)] }; }
        let mut out = Mix::new(); self.goes(s, note, g, best, rules, &mut |_, w, p, left| for &(n, v) in left.iter() { out.push((n, w.p * p * v)); }); out
    }
    /// For a lower limit: the ways one of kind g can go, by how the levels can lie behind the note. best: the player picks which one of them goes, so each is a way of its own.
    pub fn goings(&mut self, s: u32, note: u32, g: u32, best: bool, rules: &dyn Rules) -> Rc<Vec<Going>> {
        let key = [(s as u64) << 32 | note as u64, (g as u64) << 1 | best as u64]; if let Some(k) = self.goings.get(&key) { return self.gone[k as usize].clone(); } let kinds = &self.lists[s as usize].kinds;
        let out: Vec<Going> = if kinds.len() == 1 { vec![vec![(1.0, vec![0])]] } else if kinds.len() == 2 { let c = self.pair(note); if kinds[0] != kinds[1] { vec![vec![(1.0, vec![c[(kinds[0] == g) as usize]])]] } else if best { c.iter().map(|&n| vec![(1.0, vec![n])]).collect() } else { vec![vec![(0.5, vec![c[0]]), (0.5, vec![c[1]])]] } } else {
            let mut by: Vec<(usize, Going)> = Vec::new(); self.goes(s, note, g, false, rules, &mut |i, _, p, left| { let mut l: Vec<u32> = left.iter().filter(|e| e.1 > 0.0).map(|e| e.0).collect(); l.sort_unstable(); l.dedup(); if by.last().is_none_or(|e| e.0 != i) { by.push((i, Vec::new())); } by.last_mut().expect("this way").1.push((p, l)); });
            let mut all: Vec<Going> = by.into_iter().map(|e| e.1).collect(); if best { all = all.into_iter().flatten().map(|(_, l)| vec![(1.0, l)]).collect(); } let mut own: Vec<Going> = Vec::new(); for w in all { if !own.contains(&w) { own.push(w); } } own };
        let out = Rc::new(out); self.goings.set(key, self.gone.len() as u32); self.gone.push(out.clone()); out
    }
    /// The lowest class on an item with this note.
    pub fn least(&self, s: u32, note: u32) -> usize { match self.size(s) { 1 => note as usize, 2 => { let [a, b] = self.pair(note); a.min(b) as usize } _ => self.note(s, note).0.class as usize } }
    /// How many of each kind have the lowest class c for certain. None: it is not certain of all those in its part.
    pub fn alike(&self, s: u32, note: u32, c: usize) -> Option<Vec<(u32, u32)>> {
        let l = &self.lists[s as usize]; if l.kinds.len() < 3 { let v = if l.kinds.len() == 1 { vec![note] } else { self.pair(note).to_vec() }; let mut out: Vec<(u32, u32)> = Vec::new(); for (k, &v) in v.iter().enumerate() { if v as usize == c { match out.iter_mut().find(|e| e.0 == l.kinds[k]) { Some(e) => e.1 += 1, None => out.push((l.kinds[k], 1)) } } } return Some(out); }
        let (n, _) = self.note(s, note); let q = &self.cuts[n.cut as usize]; let b = q.of[c]; if q.lo[b] + 1 != c || q.hi[b] != c { return None; } let at = self.rows_of(&n); Some(l.sorts.iter().enumerate().filter(|(y, _)| at[*y][b] > 0).map(|(y, &g)| (g, at[y][b] as u32)).collect())
    }

    /// The classes of a new modifier, drawn as key says, on an item with this note, and before them the weight of all against the average (room).
    pub fn fresh(&mut self, s: u32, note: u32, key: u32, rules: &dyn Rules) -> Rc<(f64, Vec<f64>)> {
        let id = [(s as u64) << 32 | note as u64, key as u64]; if let Some(k) = self.news.get(&id) { return self.new[k as usize].clone(); }
        let l = &self.lists[s as usize]; let n = l.kinds.len();
        let got = if key >= 1_000_000 || n == 0 || self.even { let d = self.draw(key, rules); Rc::new((1.0, d.to_vec())) } else {
            // (knownOf)
            let gone = l.gone; let sorts = l.sorts.clone(); let mut all: Vec<(f64, [Vec<u32>; 2])> = Vec::new();
            if n < 3 { let c = if n == 1 { [note, 0] } else { self.pair(note) }; let mut known: [Vec<u32>; 2] = Default::default(); for i in 0..n { let g = l.kinds[i]; if g < 2 { known[g as usize].extend([c[i] - 1, c[i], 1]); } } if n == 2 && l.kinds[1] < 2 && l.kinds[0] == l.kinds[1] && c[0] == c[1] { known[l.kinds[0] as usize] = vec![c[0] - 1, c[0], 2]; } all.push((1.0, known)); }
            else { let (n, _) = self.note(s, note); let (at, q, c) = (self.rows_of(&n), self.cuts[n.cut as usize].clone(), n.class as usize); let b = q.of[c];
                for w in self.ways_of(s, note, rules).iter() { let mut known: [Vec<u32>; 2] = Default::default(); for (x, &g) in sorts.iter().enumerate() { if g > 1 { continue; } let k = &mut known[g as usize]; if w.e[x] > 0 { k.extend([c as u32 - 1, c as u32, w.e[x] as u32]); } if w.r[x] > 0 { k.extend([c as u32, q.hi[b] as u32, w.r[x] as u32]); } for b2 in 0..q.hi.len() { if at[x][b2] > 0 && b2 != b { k.extend([q.lo[b2] as u32, q.hi[b2] as u32, at[x][b2] as u32]); } } } all.push((w.p, known)); } }
            let mut cls = vec![0.0; self.top + 1]; let mut room = 0.0;
            for (p, known) in &all { let mut name = vec![key, gone, known[0].len() as u32 / 3]; name.extend(&known[0]); name.push(known[1].len() as u32 / 3); name.extend(&known[1]); let (k, new) = self.given.number(&name); if new { name[1] = s; let got = rules.ask(Ask::Given, &name); self.said.push(Rc::new((got[0], got[1..].to_vec()))); }
                let one = &self.said[k]; let p = p * one.0; room += p; for c in 1..=self.top { cls[c] += p * one.1[c]; } }
            for v in &mut cls[1..] { *v /= room; } Rc::new((room, cls)) };
        self.news.set(id, self.new.len() as u32); self.new.push(got.clone()); got
    }
    /// One of kind g comes to an item with this note and this cut: `then` gives the note by the class of the new one.
    fn joined(&mut self, s: u32, note: u32, g: u32, cut: u32, rules: &dyn Rules) -> Joined {
        let n = self.size(s); let mut j = Joined { n, note, new: g, had: if n == 1 { self.lists[s as usize].kinds[0] } else { 0 }, list: s, cut, rows: Rows::default(), mine: 0, class: 0, mask: 0 }; if n < 2 { return j; }
        let t = self.with_one(s, g, rules); j.list = t; j.mine = self.lists[t as usize].sort(g).expect("the new kind");
        if n == 2 { let l = self.pair(note); let q = self.cuts[cut as usize].clone(); let c = l[0].min(l[1]); j.class = c as usize; for i in 0..2 { let x = self.lists[t as usize].sort(self.lists[s as usize].kinds[i]).expect("a kind of both"); j.rows[x][q.of[l[i] as usize]] += 1; if l[i] == c { j.mask |= 1 << x; } } }
        else { let (n, _) = self.note(s, note); let at = self.rows_of(&n); j.rows = self.as_rows(s, t, &at); j.class = n.class as usize; j.mask = self.over(s, t, n.mask as u32); } j
    }
    fn then(&mut self, j: &Joined, k: usize) -> u32 {
        let c = k as u32; if j.n == 0 { return c; } if j.n == 1 { return if j.new == j.had { self.two(c.min(j.note), c.max(j.note)) } else if j.new < j.had { self.two(c, j.note) } else { self.two(j.note, c) }; }
        let mut rows = j.rows; rows[j.mine][self.cuts[j.cut as usize].of[k]] += 1; let own = 1 << j.mine; self.some(j.list, j.cut, &rows, k.min(j.class), if k < j.class { own } else if k == j.class { j.mask | own } else { j.mask })
    }
    fn added(&mut self, s: u32, note: u32, g: u32, key: u32, cut: u32, rules: &dyn Rules) -> Mix {
        let d = self.draw(key, rules); let f = self.fresh(s, note, key, rules); let j = self.joined(s, note, g, cut, rules); let mut out = Mix::new(); for c in 1..=self.top { if d[c] > 0.0 { let n = self.then(&j, c); out.push((n, f.1[c])); } } out
    }
    /// What a Flux makes of a note: change by its number, k the kind that is turned (none: a wanted one), h the new kind.
    #[allow(clippy::too_many_arguments)]
    fn turn(&mut self, s: u32, note: u32, change: u32, k: Option<u32>, h: u32, cut: u32, cut2: u32, rules: &dyn Rules) -> Mix {
        let way = self.way_of(change, 0, rules); let mut out = Mix::new();
        let Some(k) = k else { let r = self.moves(s, note, cut, cut2, rules); let r = self.list_of(r); for (n, p) in r { for &(k, w) in &way.1 { let j = self.joined(s, n, h, cut2, rules); let m = self.then(&j, k); out.push((m, p * w)); } } return out; };
        let g = k + 2; let rest = self.without(s, g, rules); let to = self.with_one(rest, h, rules); let n = self.size(s); let kinds = self.lists[s as usize].kinds.clone();
        if way.0 {
            if n == 1 { return vec![(note, 1.0)]; } if n == 2 { let at = self.pair(note); let (other, own) = (at[(kinds[0] == g) as usize], at[(kinds[0] != g) as usize]); return vec![(if self.lists[to as usize].kinds[0] == h { self.two(own, other) } else { self.two(other, own) }, 1.0)]; }
            let (e, _) = self.note(s, note); let at = self.rows_of(&e); let mut rows = Rows::default(); let mut bits = 0; for (y, &x) in self.lists[to as usize].sorts.iter().enumerate() { let from = self.lists[s as usize].sort(if x == h { g } else { x }).expect("a kind of both"); rows[y] = at[from]; if e.mask >> from & 1 != 0 { bits |= 1 << y; } } return vec![(self.some(to, e.cut, &rows, e.class as usize, bits), 1.0)];
        }
        if n < 3 { let (n, k) = if n == 1 { (0, note) } else { let at = self.pair(note); let i = (kinds[0] != g) as usize; (at[1 - i], at[i]) }; self.then_turned(&mut out, rest, change, h, cut, vec![(n, 1.0)], k as usize, rules); return out; }
        let (e, _) = self.note(s, note); let (at, q, low) = (self.rows_of(&e), self.cuts[e.cut as usize].clone(), e.class as usize); let x = self.lists[s as usize].sort(g).expect("a kind of the list"); let b = q.of[low]; let less = |a: &Few| { let mut a = *a; a[x] -= 1; a }; let less_at = |k: usize| { let mut a = at; a[x][k] -= 1; a };
        for w in self.ways_of(s, note, rules).iter() {
            let mut go = |me: &mut Notes, at: Rows, e2: &Few, r: &Few, k: usize, p: f64| { let mut left = Mix::new(); me.leaves(&mut left, s, x, e.cut, &at, e2, r, low, p, None, rules); me.then_turned(&mut out, rest, change, h, cut, left, k, rules); };
            if w.e[x] > 0 { go(self, less_at(b), &less(&w.e), &w.r, low, w.p); } else if w.r[x] > 0 { for (k, p) in self.classes(g, low, q.hi[b], rules) { go(self, less_at(b), &w.e, &less(&w.r), k, w.p * p); } }
            else { for k2 in 0..q.hi.len() { if k2 != b && at[x][k2] > 0 { for (k, p) in self.classes(g, q.lo[k2], q.hi[k2], rules) { go(self, less_at(k2), &w.e, &w.r, k, w.p * p); } } } }
        }
        out
    }
    #[allow(clippy::too_many_arguments)]
    fn then_turned(&mut self, out: &mut Mix, rest: u32, change: u32, h: u32, cut: u32, left: Mix, k: usize, rules: &dyn Rules) { let way = self.way_of(change, k + 1, rules); for (n, p) in left { for &(d, w) in &way.1 { let j = self.joined(rest, n, h, cut, rules); let m = self.then(&j, d); out.push((m, p * w)); } } }
    /// What the omen takes where it is an unwanted modifier for certain. Nothing: it may be another. any: which of the unwanted ones is the lowest, whatever is wanted.
    fn omen(&mut self, s: u32, note: u32, cut: u32, any: bool, rules: &dyn Rules) -> Vec<Row> {
        const N: u64 = 1 << 20; let limit = if any { self.top } else { self.cuts[cut as usize].hi[0] }; let kinds = self.lists[s as usize].kinds.clone(); let mut m: Vec<(u64, f64)> = Vec::new(); let mut put = |g: u32, rest: u32, p: f64| if p > 0.0 { let k = rest as u64 + N * g as u64; match m.iter_mut().find(|e| e.0 == k) { Some(e) => e.1 += p, None => m.push((k, p)) } };
        match kinds.len() {
            0 => {} 1 => if note as usize <= limit { put(kinds[0], 0, 1.0); },
            2 => { let [a, b] = self.pair(note); if a.min(b) as usize <= limit { if a < b { put(kinds[0], b, 1.0); } else if a > b { put(kinds[1], a, 1.0); } else if kinds[0] == kinds[1] { put(kinds[0], a, 1.0); } else { let v = self.pick(s, &[1, 1, 0, 0, 0, 0, 0, 0], a as usize, rules); put(kinds[0], a, v[0]); put(kinds[1], a, v[1]); } } }
            _ => { let (n, _) = self.note(s, note); let (at, c) = (self.rows_of(&n), n.class as usize); let b = self.cuts[cut as usize].of[c]; let sorts = self.lists[s as usize].sorts.clone();
                if c <= limit { for w in self.ways_of(s, note, rules).iter() { let v = self.pick(s, &w.e, c, rules); for (x, &g) in sorts.iter().enumerate() { if v[x] > 0.0 { let (mut rows, mut e) = (at, w.e); rows[x][b] -= 1; e[x] -= 1; let mut left = Mix::new(); self.leaves(&mut left, s, x, cut, &rows, &e, &w.r, c, w.p * v[x], None, rules); for (rest, p) in left { put(g, rest, p); } } } } } }
        }
        let sum = m.iter().fold(0.0, |a, e| a + e.1); m.iter().map(|&(k, p)| Row { note: (k % N) as u32, kind: (k / N) as u32, p: p / sum }).collect()
    }

    // ---------- each case once: rows of a table ----------
    fn list_of(&self, r: Result<std::ops::Range<usize>, u32>) -> Mix { match r { Ok(r) => self.rows[r].iter().map(|e| (e.note, e.p)).collect(), Err(n) => vec![(n, 1.0)] } }
    fn row(&mut self, what: u64, s: u32, note: u32, a: u32, b: u32, make: impl FnOnce(&mut Notes) -> Vec<Row>) -> std::ops::Range<usize> {
        let key = [(s as u64) << 32 | note as u64, what << 60 | (a as u64) << 30 | b as u64]; let k = match self.memo.get(&key) { Some(k) => k, None => { let got = make(self); let k = self.spans.len() as u32; self.spans.push((self.rows.len() as u32, got.len() as u32)); self.rows.extend(got); self.memo.set(key, k); k } };
        let (from, n) = self.spans[k as usize]; from as usize..(from + n) as usize
    }
    /// The same notes together, and all chances 1 in all (kept in solverNotes).
    fn whole(mix: Mix) -> Vec<Row> { let m = add_up(mix.into_iter()); let sum = m.iter().fold(0.0, |a, e| a + e.1); m.iter().map(|&(note, p)| Row { note, kind: 0, p: p / sum }).collect() }
    /// From cut q to q2: rows, or the one note that it is for certain.
    pub fn moves(&mut self, s: u32, note: u32, q: u32, q2: u32, rules: &dyn Rules) -> Result<std::ops::Range<usize>, u32> { let n = self.size(s); if n == 0 { return Err(0); } if q == q2 || n < 3 { return Err(note); } Ok(self.row(0, s, note, q2, 0, |me| Notes::whole(me.moved(s, note, q2, rules)))) }
    pub fn drops(&mut self, s: u32, note: u32, g: u32, best: bool, rules: &dyn Rules) -> std::ops::Range<usize> { self.row(1, s, note, g, best as u32, |me| Notes::whole(me.dropped(s, note, g, best, rules))) }
    pub fn adds(&mut self, s: u32, note: u32, g: u32, key: u32, cut: u32, rules: &dyn Rules) -> std::ops::Range<usize> { self.row(2, s, note, cut << 16 | g, key, |me| Notes::whole(me.added(s, note, g, key, cut, rules))) }
    pub fn lowest(&mut self, s: u32, note: u32, cut: u32, any: bool, rules: &dyn Rules) -> std::ops::Range<usize> { self.row(3, s, note, cut, any as u32, |me| me.omen(s, note, cut, any, rules)) }
    #[allow(clippy::too_many_arguments)]
    pub fn turns(&mut self, s: u32, note: u32, change: u32, k: Option<u32>, h: u32, cut: u32, cut2: u32, rules: &dyn Rules) -> std::ops::Range<usize> { self.row(4, s, note, change, cut << 8 | cut2, |me| add_up(me.turn(s, note, change, k, h, cut, cut2, rules).into_iter()).into_iter().map(|(note, p)| Row { note, kind: 0, p }).collect()) }
    pub fn less(&mut self, s: u32, g: u32, rules: &dyn Rules) -> u32 { self.without(s, g, rules) }

    /// All notes, for the page: where the notes of each list begin; of each its cut, its lowest class and the sorts in it, and where its rows begin; the rows.
    pub fn all(self) -> (Vec<u32>, Vec<u32>, Vec<u8>) { let mut from = vec![0]; let mut out = Vec::with_capacity(3 * self.all.len()); for l in &self.lists { for &k in &l.notes { let n = &self.all[k as usize]; out.extend([n.cut, n.class as u32 | (n.mask as u32) << 8, n.at]); } from.push(out.len() as u32 / 3); } (from, out, self.pool) }
}
