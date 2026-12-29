//! The solving of a finished graph, outside of JavaScript. renderer/solver-core.js drives it; what it computes, and why, is written in renderer/craft-solver.js, which stays the
//! reference: both have to come to the same bits (tests/solver-core.test.cjs).
//!
//! It also lists the items with levels (solverLevelWork: levels.rs, notes.rs) and those of the lower limit (solverLimitGraphWork: limit.rs), and what the rules of the game say there it asks the page for.
//!
//! One module works for one graph. The page fills the arrays (`steps`, `results`, `list`), begins the work, calls `go` until it is done, and reads the answer. A panic ends in a trap, and then
//! the page goes on with the JavaScript.

mod graph;
mod groups;
mod levels;
mod limit;
mod notes;
mod order;
mod rounds;
mod safe;
mod sparse;
mod tables;
mod work;

use graph::{Graph, Results, Steps};
use levels::{Begin, Levels, Plain, Went};
use rounds::{Answer, Ask, Wants};
use std::cell::RefCell;
use std::future::Future;
use std::pin::Pin;
use std::rc::Rc;
use std::task::{Context, Poll, Waker};
use work::{End, Host, Talk};

#[link(wasm_import_module = "page")]
unsafe extern "C" {
    safe fn now() -> f64;
    safe fn take(bytes: f64) -> i32;
    /// A question of notes::Ask, with n numbers in `Listing::talk`. The answer stands there afterwards: how many numbers.
    safe fn ask(what: u32, n: usize) -> usize;
    safe fn pow(x: f64, n: f64) -> f64;
}
struct Page;
impl Host for Page {
    fn now(&self) -> f64 { now() }
    fn take(&self, bytes: f64) -> bool { take(bytes) != 0 }
}

enum Got { Rounds(Answer), Safe(Vec<u8>, Vec<u32>) }
/// Work takes the graph with it, and gives it back at its end.
type Work = Pin<Box<dyn Future<Output = (Graph, Result<Got, End>)>>>;
#[derive(Default)]
struct All { work: Option<Work>, got: Option<Got>, graph: Graph, talk: Rc<Talk>, ask: Rc<Ask>, from: Vec<u32>, upper: Vec<f64>, cost: Vec<f64>, real: Vec<f64>, given: Vec<u8> }

thread_local! { static ALL: RefCell<All> = RefCell::default(); }
fn all<T>(f: impl FnOnce(&mut All) -> T) -> T { ALL.with_borrow_mut(f) }

fn sized<T: Clone + Default>(list: &mut Vec<T>, n: usize) -> *mut u8 { list.clear(); if list.try_reserve_exact(n).is_err() { return std::ptr::null_mut(); } list.resize(n, T::default()); list.as_mut_ptr() as *mut u8 }
fn block<T: graph::Plain>(list: &mut Vec<Option<Box<T>>>, b: usize) -> *mut T {
    while list.len() <= b { list.push(None); } if list[b].is_none() { list[b] = graph::block(); } list[b].as_deref_mut().map_or(std::ptr::null_mut(), |x| x as *mut T)
}

/// Where block b of the steps (of the results) stands; it is made if there is none. 0: there is no more memory.
#[unsafe(no_mangle)]
pub extern "C" fn steps(b: usize) -> *mut Steps { all(|a| block(&mut a.graph.blocks, b)) }
#[unsafe(no_mangle)]
pub extern "C" fn results(c: usize) -> *mut Results { all(|a| block(&mut a.graph.lists, c)) }

/// The memory grows by so many bytes at once, for what comes next. (Each time that it grows the page's collector may run, and that takes long in a large search.)
#[unsafe(no_mangle)]
pub extern "C" fn reserve(bytes: usize) { let mut room: Vec<u8> = Vec::new(); if room.try_reserve_exact(bytes).is_ok() { std::hint::black_box(room.as_mut_ptr()); } }

/// Room for one of the other lists, n long, all zeros. 0: there is no more memory.
#[unsafe(no_mangle)]
pub extern "C" fn list(which: u32, n: usize) -> *mut u8 {
    all(|a| {
        let g = &mut a.graph;
        match which {
            0 => sized(&mut g.from, n), 1 => sized(&mut g.count, n), 2 => sized(&mut g.more_from, n), 3 => sized(&mut g.more_count, n), 4 => sized(&mut g.p, n), 5 => sized(&mut g.done, n), 6 => sized(&mut g.safe, n), 7 => sized(&mut g.through, n),
            8 => sized(&mut g.first, n), 9 => sized(&mut g.kind, n), 10 => sized(&mut g.skip, n), 11 => sized(&mut a.from, n), 12 => sized(&mut a.upper, n), 13 => sized(&mut a.cost, n), 14 => sized(&mut a.real, n), 15 => sized(&mut a.given, n),
            _ => std::ptr::null_mut(),
        }
    })
}

fn some<T>(list: &mut Vec<T>) -> Option<Vec<T>> { if list.is_empty() { None } else { Some(std::mem::take(list)) } }

#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn begin_rounds(places: usize, blocks: usize, start: usize, leveled: u32, floored: u32, reveal: u32, began: f64, max_ms: f64, grace: f64, more: f64, passes: u32, max_rounds: u32, done: f64, most: f64) {
    // (done, most: opts.work. blocks: how many of them belong to the graph as it is now.)
    all(|a| {
        let mut graph = std::mem::take(&mut a.graph); graph.places = places; graph.used = blocks; graph.start = start; graph.leveled = leveled != 0; a.talk = Rc::default(); a.talk.done.set(done); a.talk.most.set(most); a.got = None;
        let wants = Wants { from: some(&mut a.from), upper: some(&mut a.upper), cost: std::mem::take(&mut a.cost), real: std::mem::take(&mut a.real), floored: floored != 0, reveal: reveal != 0, began, max_ms, grace, more, passes, max_rounds };
        let (talk, ask) = (a.talk.clone(), a.ask.clone()); a.work = Some(Box::pin(async move { let got = rounds::rounds(&graph, wants, &talk, &Page, &ask).await.map(Got::Rounds); (graph, got) }));
    })
}
/// How much work was done (solverSpend).
#[unsafe(no_mangle)]
pub extern "C" fn worked() -> f64 { all(|a| a.talk.done.get()) }
#[unsafe(no_mangle)]
pub extern "C" fn begin_safe(places: usize, down: u32) {
    all(|a| {
        let mut graph = std::mem::take(&mut a.graph); graph.places = places; a.talk = Rc::default(); a.talk.most.set(f64::INFINITY); a.got = None; let (given, talk) = (some(&mut a.given), a.talk.clone());
        a.work = Some(Box::pin(async move { let got = safe::safe(&talk, &graph, given, down != 0).await.map(|(s, f)| Got::Safe(s, f)); (graph, got) }));
    })
}

/// Works on for a while. 0: done, 1: there is more to do, 2: the same, and the page has to look at `asked` before, 3: stopped, 4: no room, 5: more work than it may be, all of them before there was an answer.
#[unsafe(no_mangle)]
pub extern "C" fn go() -> u32 {
    all(|a| {
        let Some(work) = a.work.as_mut() else { return 3 };
        let Poll::Ready((graph, end)) = work.as_mut().poll(&mut Context::from_waker(Waker::noop())) else { return if a.talk.asks.replace(false) { 2 } else { 1 } };
        a.work = None; a.graph = graph; match end { Ok(got) => { a.got = Some(got); 0 } Err(End::Stop) => 3, Err(End::Full) => 4, Err(End::Spent) => 5 }
    })
}
/// The next `go` ends the work: with the plan in hand, where there is one.
#[unsafe(no_mangle)]
pub extern "C" fn stop() { all(|a| a.talk.stop.set(true)); }
#[unsafe(no_mangle)]
pub extern "C" fn round() -> u32 { all(|a| a.talk.round.get()) }
/// The pairs (place, step) of rounds::Ask: how many (0), and where they stand (1).
#[unsafe(no_mangle)]
pub extern "C" fn asked(what: u32) -> usize { all(|a| { let ask = a.ask.borrow(); if what == 0 { ask.len() } else { ask.as_ptr() as usize } }) }

/// The answer. Rounds: where the costs stand (0) and the steps (1), how many rounds (2), whether it is the cheapest (3), whether every place has a step (4), how it ended (5; 1: stopped, 2: no room, 3: too much work). Safe: the marks (0), the steps (1).
#[unsafe(no_mangle)]
pub extern "C" fn got(what: u32) -> usize {
    all(|a| match (&a.got, what) {
        (Some(Got::Rounds(r)), 0) => r.v.as_ptr() as usize, (Some(Got::Rounds(r)), 1) => r.taken.as_ptr() as usize, (Some(Got::Rounds(r)), 2) => r.rounds as usize, (Some(Got::Rounds(r)), 3) => r.converged as usize, (Some(Got::Rounds(r)), 4) => r.found as usize,
        (Some(Got::Rounds(r)), 5) => match r.stopped { None => 0, Some(End::Stop) => 1, Some(End::Full) => 2, Some(End::Spent) => 3 }, (Some(Got::Safe(s, _)), 0) => s.as_ptr() as usize, (Some(Got::Safe(_, f)), 1) => f.as_ptr() as usize, _ => 0,
    })
}
/// Everything but the blocks can go: the answer has been read.
#[unsafe(no_mangle)]
pub extern "C" fn clear() {
    all(|a| { let (blocks, lists) = (std::mem::take(&mut a.graph.blocks), std::mem::take(&mut a.graph.lists)); *a = All::default(); a.graph = Graph { blocks, lists, ..Graph::default() }; })
}

// ---------- the listing with levels ----------
const LONGEST: usize = 65536;
#[derive(Default)]
struct Listing { plain: Plain, talk: Vec<f64>, work: Option<Levels>, limit: Option<limit::Limit>, base: Vec<i32>, note: Vec<u32>, had: Vec<u8>, flat: Graph, notes: (Vec<u32>, Vec<u32>, Vec<u8>), numbers: [usize; 9] }
thread_local! { static LISTING: RefCell<Listing> = RefCell::default(); }
struct Asking { at: *mut f64 }
impl tables::Room for Asking { fn take(&self, bytes: f64) -> Result<(), tables::Full> { if take(bytes) != 0 { Ok(()) } else { Err(tables::Full) } } }
impl notes::Rules for Asking {
    fn ask(&self, what: notes::Ask, given: &[u32]) -> Vec<f64> {
        assert!(given.len() <= LONGEST);
        // SAFETY: at is where LONGEST numbers stand for as long as the listing goes on (Listing::talk, which only this and the page touch meanwhile), and every pattern of bits is a number.
        unsafe { for (k, &g) in given.iter().enumerate() { std::ptr::write_volatile(self.at.add(k), g as f64); } let n = ask(what as u32, given.len()); assert!(n <= LONGEST); (0..n).map(|k| std::ptr::read_volatile(self.at.add(k))).collect() }
    }
    fn pow(&self, x: f64, n: f64) -> f64 { pow(x, n) }
}
/// Room for one of the lists of the graph without levels (Plain), n long. 28: where questions and answers stand. 0: there is no more memory.
#[unsafe(no_mangle)]
pub extern "C" fn levels_list(which: u32, n: usize) -> *mut u8 {
    LISTING.with_borrow_mut(|l| { let x = &mut l.plain; match which {
        0 => sized(&mut x.from, n), 1 => sized(&mut x.count, n), 2 => sized(&mut x.entry, n), 3 => sized(&mut x.done, n), 4 => sized(&mut x.through, n), 5 => sized(&mut x.open, n), 6 => sized(&mut x.seen, n), 7 => sized(&mut x.of, n), 8 => sized(&mut x.n, n), 9 => sized(&mut x.to, n), 10 => sized(&mut x.p, n), 11 => sized(&mut x.c, n),
        12 => sized(&mut x.draw_of, n), 13 => sized(&mut x.draw_spot, n), 14 => sized(&mut x.draw_to, n), 15 => sized(&mut x.draw_p, n), 16 => sized(&mut x.draw_c, n), 17 => sized(&mut x.spot_draw, n), 18 => sized(&mut x.list, n), 19 => sized(&mut x.cut, n), 20 => sized(&mut x.changes, n), 21 => sized(&mut x.from_key, n), 22 => sized(&mut x.from_w, n),
        23 => sized(&mut x.pairs, n), 24 => sized(&mut x.gone, n), 25 => sized(&mut x.whittles, n), 26 => sized(&mut x.lines, n), 28 => sized(&mut l.talk, LONGEST), _ => std::ptr::null_mut() } })
}
/// dead, rebuy: 0xffffffff where there is none. most: how many items there may be. lists, cuts: how many the page has.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn levels_begin(item: usize, note: u32, dead: u32, per: usize, rebuy: u32, roll: u32, menu: usize, none: u32, most: f64, top: usize, lists: u32, cuts: u32) {
    LISTING.with_borrow_mut(|l| { let rules = Asking { at: l.talk.as_mut_ptr() }; l.work = Some(Levels::new(std::mem::take(&mut l.plain), Begin { item, note, dead, per, rebuy, roll: roll as u16, menu, none, most, top, lists, cuts }, &rules)); })
}
/// The same for the lower limit's graph. free: the entry of the menu that costs nothing.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn limit_begin(item: usize, note: u32, dead: u32, per: usize, again: u32, free: u32, menu: usize, none: u32, most: f64, top: usize, lists: u32, cuts: u32) {
    LISTING.with_borrow_mut(|l| { let rules = Asking { at: l.talk.as_mut_ptr() }; l.limit = Some(limit::Limit::new(std::mem::take(&mut l.plain), limit::Begin { item, note, dead, per, again, free: free as u16, menu, none, most, top, lists, cuts }, &rules)); })
}
/// Works on until the next look at the clock (1). 0: all is there, 2: more items than there may be, 3: no room, 4: there is no limit.
#[unsafe(no_mangle)]
pub extern "C" fn levels_go() -> u32 { LISTING.with_borrow_mut(|l| { let rules = Asking { at: l.talk.as_mut_ptr() }; if let Some(w) = l.limit.as_mut() { return match w.go(&rules) { Ok(Went::Done) => 0, Ok(Went::More) => 1, Ok(Went::Many) => 2, Ok(Went::Full) | Err(true) => 3, Err(false) => 4 }; } match l.work.as_mut().map(|w| w.go(&rules)) { Some(Went::Done) | None => 0, Some(Went::More) => 1, Some(Went::Many) => 2, Some(Went::Full) => 3 } }) }
/// How it stands: the places (0), how many of them have been looked at (1), the items (2). After levels_end: the same, the start (3), steps (4), results (5), and for how many entries the lists have room in JavaScript: places and chances of the graph (6, 7), places (8);
/// where the lists stand: base (10), note (11), which items have come up (12), from (13), count (14), the chances (15), and the notes, see notes::Notes::all (16, 17, 18); how long are the chances (20) and the lists of the notes (21, 22, 23).
#[unsafe(no_mangle)]
pub extern "C" fn levels_got(what: usize) -> usize {
    LISTING.with_borrow(|l| if let Some(w) = &l.limit { if what == 0 { w.base.len() } else { w.next } } else { match (what, &l.work) { (0, Some(w)) => w.base.len(), (1, Some(w)) => w.next, (2, Some(w)) => w.ordinary, (0..=8, _) => l.numbers[what], (10, _) => l.base.as_ptr() as usize, (11, _) => l.note.as_ptr() as usize, (12, _) => l.had.as_ptr() as usize, (13, _) => l.flat.from.as_ptr() as usize, (14, _) => l.flat.count.as_ptr() as usize, (15, _) => l.flat.p.as_ptr() as usize,
        (16, _) => l.notes.0.as_ptr() as usize, (17, _) => l.notes.1.as_ptr() as usize, (18, _) => l.notes.2.as_ptr() as usize, (20, _) => l.flat.p.len(), (21, _) => l.notes.0.len(), (22, _) => l.notes.1.len(), (23, _) => l.notes.2.len(), _ => 0 } })
}
/// The room that only the listing needed, as solverLevelWork counts it: the sums, the steps that count, the look-up by item and note, in bytes.
#[unsafe(no_mangle)]
pub extern "C" fn levels_over() -> f64 { LISTING.with_borrow(|l| if let Some(w) = &l.limit { 12.0 * w.at.wide() as f64 } else { l.work.as_ref().map_or(0.0, |w| 8.0 * (w.sums as f64 - 4096.0) + 4.0 * w.steps.cap as f64 + 12.0 * w.at.wide() as f64) }) }
/// No more is listed: the blocks of the graph are now those of this module (`steps`, `results`).
#[unsafe(no_mangle)]
pub extern "C" fn levels_end() {
    LISTING.with_borrow_mut(|l| {
        let (flat, notes) = if let Some(w) = l.limit.take() { let (next, start, wide) = (w.next, w.start as usize, w.places.cap); let (flat, base, note, notes) = w.finish(); l.numbers = [base.len(), next, 0, start, flat.steps, flat.results, flat.wide, flat.long, wide]; (l.base, l.note) = (base, note); (flat, notes) }
            else if let Some(w) = l.work.take() { let (next, ordinary, start, wide) = (w.next, w.ordinary, w.start as usize, w.places.cap); let (flat, base, note, had, notes) = w.finish(); l.numbers = [base.len(), next, ordinary, start, flat.steps, flat.results, flat.wide, flat.long, wide]; (l.base, l.note, l.had) = (base, note, had); (flat, notes) } else { return };
        let mut g = flat.g; let (blocks, lists) = (std::mem::take(&mut g.blocks), std::mem::take(&mut g.lists)); l.flat = g; l.notes = notes.all(); all(|a| a.graph = Graph { blocks, lists, ..Graph::default() }); })
}
#[unsafe(no_mangle)]
pub extern "C" fn levels_clear() { LISTING.with_borrow_mut(|l| *l = Listing::default()) }
/// A number as text (limit::text), for the test: how long it is, and where it stands.
#[unsafe(no_mangle)]
pub extern "C" fn number_text(x: f64) -> usize { LISTING.with_borrow_mut(|l| { let mut t = String::new(); limit::text(x, &mut t); l.had = t.into_bytes(); l.had.len() }) }
#[unsafe(no_mangle)]
pub extern "C" fn number_at() -> usize { LISTING.with_borrow(|l| l.had.as_ptr() as usize) }
