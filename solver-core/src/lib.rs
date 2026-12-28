//! The solving of a finished graph, outside of JavaScript. renderer/solver-core.js drives it; what it computes, and why, is written in renderer/craft-solver.js, which stays the
//! reference: both have to come to the same bits (tests/solver-core.test.cjs).
//!
//! One module works for one graph. The page fills the arrays (`steps`, `results`, `list`), begins the work, calls `go` until it is done, and reads the answer. A panic ends in a trap, and then
//! the page goes on with the JavaScript.

mod graph;
mod groups;
mod order;
mod rounds;
mod safe;
mod sparse;
mod work;

use graph::{Graph, Results, Steps};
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
