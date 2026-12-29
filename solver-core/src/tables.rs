//! Look-ups by numbers, and a graph in the making as SolverFlat in renderer/craft-solver.js makes it: the same numbers for steps and results, one row of chances for all steps that share it, and the same
//! room counted at the same places (Room::take), so that a search ends where it would end in JavaScript.

use crate::graph::{AGAIN, Graph, RESULTS, STEPS, block};

/// There is no more room (SOLVER_FULL).
#[derive(Debug)]
pub struct Full;
/// Room for so many bytes more; less, where it is below 0.
pub trait Room { fn take(&self, bytes: f64) -> Result<(), Full>; }

const EMPTY: u32 = u32::MAX;
fn mix(mut h: u64) -> u64 { h ^= h >> 32; h = h.wrapping_mul(0x9E37_79B9_7F4A_7C15); h ^ h >> 29 }

/// Numbers by keys of W numbers.
pub struct Table<const W: usize> { keys: Vec<[u64; W]>, vals: Vec<u32>, n: usize }
impl<const W: usize> Default for Table<W> { fn default() -> Self { Table { keys: vec![[0; W]; 1024], vals: vec![EMPTY; 1024], n: 0 } } }
impl<const W: usize> Table<W> {
    fn at(&self, key: &[u64; W]) -> usize {
        let mask = self.vals.len() - 1; let mut z = key.iter().fold(0u64, |h, &k| mix(h.rotate_left(5) ^ k)) as usize & mask;
        while self.vals[z] != EMPTY && self.keys[z] != *key { z = (z + 1) & mask; } z
    }
    /// How many places it has, taken or not.
    pub fn wide(&self) -> usize { self.vals.len() }
    pub fn get(&self, key: &[u64; W]) -> Option<u32> { let v = self.vals[self.at(key)]; if v == EMPTY { None } else { Some(v) } }
    /// Whether the next `set` makes it twice as wide. (As in SolverPairs, whatever it sets.)
    pub fn grows(&self) -> bool { 2 * (self.n + 1) > self.vals.len() }
    pub fn set(&mut self, key: [u64; W], val: u32) {
        if self.grows() {
            let size = 2 * self.vals.len(); let (keys, vals) = (std::mem::replace(&mut self.keys, vec![[0; W]; size]), std::mem::replace(&mut self.vals, vec![EMPTY; size]));
            for (k, v) in keys.into_iter().zip(vals) { if v != EMPTY { let z = self.at(&k); self.keys[z] = k; self.vals[z] = v; } }
        }
        let z = self.at(&key); if self.vals[z] == EMPTY { self.n += 1; } self.keys[z] = key; self.vals[z] = val;
    }
}

/// Lists of numbers, each kept once and numbered from 0 on.
pub struct Names { from: Vec<u32>, pool: Vec<u32>, slots: Vec<u32> }
impl Default for Names { fn default() -> Self { Names { from: vec![0], pool: Vec::new(), slots: vec![EMPTY; 1024] } } }
impl Names {
    fn hash(list: &[u32]) -> usize { mix(list.iter().fold(list.len() as u64, |h, &k| mix(h.rotate_left(5) ^ k as u64))) as usize }
    fn of(&self, i: usize) -> &[u32] { &self.pool[self.from[i] as usize..self.from[i + 1] as usize] }
    /// The number of this list, and whether it is new.
    pub fn number(&mut self, list: &[u32]) -> (usize, bool) {
        let mask = self.slots.len() - 1; let mut z = Names::hash(list) & mask; while self.slots[z] != EMPTY { let i = self.slots[z] as usize; if self.of(i) == list { return (i, false); } z = (z + 1) & mask; }
        let i = self.from.len() - 1; self.slots[z] = i as u32; self.pool.extend_from_slice(list); self.from.push(self.pool.len() as u32);
        if 2 * self.from.len() > self.slots.len() { let size = 2 * self.slots.len(); self.slots = vec![EMPTY; size]; for k in 0..=i { let mut z = Names::hash(self.of(k)) & (size - 1); while self.slots[z] != EMPTY { z = (z + 1) & (size - 1); } self.slots[z] = k as u32; } }
        (i, true)
    }
}

/// How much room a list has taken that grows as SolverList does, from 1,024 entries on.
pub struct Counted { pub cap: usize, bytes: usize }
impl Counted {
    pub fn new(bytes: usize) -> Counted { Counted { cap: 1024, bytes } }
    /// Before one more is put to the n that are there.
    pub fn push(&mut self, n: usize, room: &dyn Room) -> Result<(), Full> { if n == self.cap { room.take((self.cap * self.bytes) as f64)?; self.cap *= 2; } Ok(()) }
}

/// The rows of chances that are there already.
struct Rows { slots: Vec<u32>, long: Vec<u16>, n: usize }
impl Rows {
    fn hash(row: &[f64]) -> usize { row.iter().fold(row.len() as u64, |h, p| mix(h.rotate_left(7) ^ p.to_bits())) as usize }
    /// Where the row stands that begins at `at` and is the last thing in p: taken off again where it was there before.
    fn put(&mut self, p: &mut Vec<f64>, at: usize, room: &dyn Room) -> Result<usize, Full> {
        let size = p.len() - at; let mask = self.slots.len() - 1; let mut z = Rows::hash(&p[at..]) & mask;
        loop { let had = self.slots[z] as usize; if had == 0 { break; } if self.long[z] as usize == size && p[had - 1..had - 1 + size] == p[at..] { p.truncate(at); return Ok(had - 1); } z = (z + 1) & mask; }
        self.slots[z] = at as u32 + 1; self.long[z] = size as u16; self.n += 1;
        if self.n * 2 > self.slots.len() {
            let size = 2 * self.slots.len(); room.take(6.0 * self.slots.len() as f64)?; let (slots, long) = (std::mem::replace(&mut self.slots, vec![0; size]), std::mem::replace(&mut self.long, vec![0; size]));
            for (s, l) in slots.into_iter().zip(long) { if s != 0 { let a = s as usize - 1; let mut z = Rows::hash(&p[a..a + l as usize]) & (size - 1); while self.slots[z] != 0 { z = (z + 1) & (size - 1); } self.slots[z] = s; self.long[z] = l; } }
        }
        Ok(at)
    }
}

/// SolverFlat: place, open and add.
pub struct Build { pub g: Graph, pub steps: usize, pub results: usize, rows: Rows, /** For how many places and chances SolverFlat has room. */ pub wide: usize, pub long: usize }
impl Default for Build { fn default() -> Self { Build { g: Graph::default(), steps: 0, results: 0, rows: Rows { slots: vec![0; 1024], long: vec![0; 1024], n: 0 }, wide: 256, long: 1024 } } }
impl Build {
    /// The steps of place i come next, n of them.
    pub fn open(&mut self, i: usize, n: usize, room: &dyn Room) -> Result<(), Full> {
        if i + 1 > self.wide { let size = (i + 1).max(2 * self.wide); room.take(6.0 * (size - self.wide) as f64)?; self.wide = size; } if self.g.from.len() <= i { self.g.from.resize(i + 1, 0); self.g.count.resize(i + 1, 0); }
        if (self.steps & (STEPS - 1)) + n >= STEPS { self.steps = (self.steps | (STEPS - 1)) + 1; } self.g.from[i] = self.steps as u32; self.g.count[i] = n as u16; Ok(())
    }
    pub fn add(&mut self, m: u16, to: &[u32], p: &[f64], again: f64, room: &dyn Room) -> Result<(), Full> {
        let (u, n) = (self.steps, to.len()); self.steps += 1; let b = u / STEPS; if b >= self.g.blocks.len() { room.take(12.0 * STEPS as f64)?; while self.g.blocks.len() < b { self.g.blocks.push(None); } self.g.blocks.push(Some(block().expect("memory"))); }
        let mut at = self.results; if (at & (RESULTS - 1)) + n > RESULTS { at = (at | (RESULTS - 1)) + 1; } let c = at / RESULTS;
        if n > 0 { if c >= self.g.lists.len() { room.take(4.0 * RESULTS as f64)?; while self.g.lists.len() < c { self.g.lists.push(None); } self.g.lists.push(Some(block().expect("memory"))); }
            let q = at & (RESULTS - 1); for (x, &j) in self.g.lists[c].as_mut().expect("a block").to[q..q + n].iter_mut().zip(to) { *x = j as i32; } }
        self.results = at + n; let more = again > 1.0; let chances = &mut self.g.p; let begin = chances.len(); let size = n + more as usize;
        if begin + size > self.long { let long = (begin + size).max((1.5 * self.long as f64).ceil() as usize); room.take(8.0 * (long - self.long) as f64)?; self.long = long; chances.reserve_exact(long - begin); }
        if more { chances.push(again); } chances.extend_from_slice(p); let row = self.rows.put(chances, begin, room)? + more as usize;
        let s = self.g.blocks[b].as_mut().expect("a block"); let x = u & (STEPS - 1); s.at[x] = at as u32; s.n[x] = n as u16; s.m[x] = if more { m | AGAIN } else { m }; s.row[x] = row as u32; Ok(())
    }
}
