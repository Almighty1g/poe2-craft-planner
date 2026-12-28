//! The finished graph of a craft, as `SolverFlat` in renderer/craft-solver.js has it: the same blocks of steps and of results, with the same numbers (the number of a step is
//! block * 2^14 + place in it, that of a result block * 2^18 + place in it). For a large graph these blocks are the only ones there are: the page's arrays are views on them.

use std::alloc::{Layout, alloc_zeroed};

pub const STEPS: usize = 1 << 14;
pub const RESULTS: usize = 1 << 18;

pub const NONE: u32 = 0xffff_ffff;
pub const AGAIN: u16 = 0x8000;
pub const ENTRY: u16 = 0x7fff;

/// By step: its first result, the first of its chances, how many of them, and its entry of the menu (with AGAIN: the number before its chances says how many times it is taken).
#[repr(C)]
pub struct Steps { pub at: [u32; STEPS], pub row: [u32; STEPS], pub n: [u16; STEPS], pub m: [u16; STEPS] }
#[repr(C)]
pub struct Results { pub to: [i32; RESULTS] }

/// SAFETY: every pattern of bits is a value of it.
pub unsafe trait Plain {}
unsafe impl Plain for Steps {}
unsafe impl Plain for Results {}
/// A block of zeros, or None where there is no more memory.
pub fn block<T: Plain>() -> Option<Box<T>> {
    // SAFETY: T has a size, zeros are a value of it (Plain), and the memory comes from the allocator that Box gives it back to.
    unsafe { let at = alloc_zeroed(Layout::new::<T>()) as *mut T; if at.is_null() { None } else { Some(Box::from_raw(at)) } }
}

#[derive(Default)]
pub struct Graph {
    pub places: usize,
    pub used: usize,
    pub start: usize,
    /// The steps of place i are from[i] to from[i] + count[i].
    pub from: Vec<u32>,
    pub count: Vec<u16>,
    /// Further steps of the places (solverBoundWork). Empty where there are none.
    pub more_from: Vec<u32>,
    pub more_count: Vec<u16>,
    pub blocks: Vec<Option<Box<Steps>>>,
    pub lists: Vec<Option<Box<Results>>>,
    pub p: Vec<f64>,
    pub done: Vec<u8>,
    pub safe: Vec<u8>,
    pub through: Vec<u8>,
    /// For each such place the step that solverSafeWork found. Empty where nobody has them.
    pub first: Vec<u32>,
    /// By entry of the menu: not used (1), the Reveal (2).
    pub kind: Vec<u8>,
    /// Steps that are not to be used, by their numbers, lowest first. Empty where there are none.
    pub skip: Vec<u32>,
    /// G.base: a graph with levels.
    pub leveled: bool,
}

pub const GONE: u8 = 1;
pub const REVEAL: u8 = 2;

impl Graph {
    #[inline(always)]
    pub fn steps(&self, u: u32) -> &Steps { self.blocks[u as usize >> 14].as_deref().expect("a block of steps") }
    /// The results of the step at place x of a block: where they lead, and their chances.
    #[inline(always)]
    pub fn of(&self, b: &Steps, x: usize) -> (&[i32], &[f64]) {
        let n = b.n[x] as usize; if n == 0 { return (&[], &[]); }
        let (a, r) = (b.at[x] as usize, b.row[x] as usize); let q = a & (RESULTS - 1);
        (&self.lists[a >> 18].as_deref().expect("a block of results").to[q..q + n], &self.p[r..r + n])
    }
    #[inline(always)]
    pub fn cost(&self, b: &Steps, x: usize, cost: &[f64]) -> f64 {
        let m = b.m[x]; if m & AGAIN != 0 { cost[(m & ENTRY) as usize] * self.p[b.row[x] as usize - 1] } else { cost[m as usize] }
    }
    #[inline(always)]
    pub fn results(&self, u: u32) -> (&[i32], &[f64]) { self.of(self.steps(u), u as usize & (STEPS - 1)) }
    #[inline(always)]
    pub fn entry(&self, u: u32) -> usize { (self.steps(u).m[u as usize & (STEPS - 1)] & ENTRY) as usize }
    /// What the step costs, for as often as it is taken until something changes.
    #[inline(always)]
    pub fn price(&self, u: u32, cost: &[f64]) -> f64 { self.cost(self.steps(u), u as usize & (STEPS - 1), cost) }
    /// sum, and to it the chances times the values, in the order of the results.
    #[inline(always)]
    pub fn add_mean(&self, u: u32, mut sum: f64, v: &[f64]) -> f64 {
        let (to, p) = self.results(u);
        for (&j, &q) in to.iter().zip(p) { sum += q * v[j as usize]; }
        sum
    }
    /// The results of the step without their chances.
    #[inline(always)]
    pub fn leads(&self, u: u32) -> &[i32] {
        let (b, x) = (self.steps(u), u as usize & (STEPS - 1)); let n = b.n[x] as usize; if n == 0 { return &[]; } let a = b.at[x] as usize; let q = a & (RESULTS - 1);
        &self.lists[a >> 18].as_deref().expect("a block of results").to[q..q + n]
    }
    pub fn all(&self, u: u32, mark: &[u8]) -> bool { self.leads(u).iter().all(|&j| mark[j as usize] != 0) }
    pub fn some(&self, u: u32, mark: &[u8]) -> bool { self.leads(u).iter().any(|&j| mark[j as usize] != 0) }
    /// Do two steps lead to the same with the same chances?
    pub fn same(&self, u: u32, v: u32) -> bool {
        let (a, b, x, y) = (self.steps(u), self.steps(v), u as usize & (STEPS - 1), v as usize & (STEPS - 1));
        a.n[x] == b.n[y] && a.row[x] == b.row[y] && self.leads(u) == self.leads(v)
    }
    /// The steps of place i, and the further ones.
    pub fn own(&self, i: usize) -> std::ops::Range<u32> { self.from[i]..self.from[i] + self.count[i] as u32 }
    pub fn more(&self, i: usize) -> std::ops::Range<u32> {
        if self.more_count.is_empty() || self.more_count[i] == 0 { return 0..0; }
        self.more_from[i]..self.more_from[i] + self.more_count[i] as u32
    }
    pub fn every(&self, i: usize) -> impl Iterator<Item = u32> + use<> { self.own(i).chain(self.more(i)) }
}
