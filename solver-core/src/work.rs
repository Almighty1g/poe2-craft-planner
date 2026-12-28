//! Work that takes long, as the generators of craft-solver.js do it: an async fn that hands over now and then (`rest`). Whoever drives it polls it again, or ends it.

use std::cell::Cell;
use std::future::Future;
use std::pin::Pin;
use std::task::{Context, Poll};

/// Why work ends early: SOLVER_STOP, SOLVER_FULL and SOLVER_SPENT.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum End { Stop, Full, Spent }

/// What the core asks of who drives it: the time, and room for so many bytes more (less, where it is below 0).
pub trait Host {
    fn now(&self) -> f64;
    fn take(&self, bytes: f64) -> bool;
}

/// SOLVER_LOOK and SOLVER_WEIGHTS.
const LOOK: f64 = 5e7;
pub const MERGE: f64 = 0.5;
pub const FULL: f64 = 0.125;
pub const EXACT: f64 = 6.0;

/// What the work and its driver tell each other.
#[derive(Default)]
pub struct Talk {
    pub stop: Cell<bool>,
    /// The round that is in work, 0 where the word names none.
    pub round: Cell<u32>,
    /// The driver has to look at the list of `Rounds::ask` before it goes on.
    pub asks: Cell<bool>,
    /// How much work was done (solverSpend), how much it may be, and how much since the last look.
    pub done: Cell<f64>, pub most: Cell<f64>, since: Cell<f64>,
}

pub struct Rest<'a> { talk: &'a Talk, been: bool }
impl Future for Rest<'_> {
    type Output = Result<(), End>;
    fn poll(mut self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<Self::Output> {
        if !self.been { self.been = true; return Poll::Pending; }
        Poll::Ready(if self.talk.stop.replace(false) { Err(End::Stop) } else { Ok(()) })
    }
}
impl Talk {
    /// So much more work. Says whether it is time for a look.
    pub fn spend(&self, n: f64) -> Result<bool, End> {
        self.done.set(self.done.get() + n); if self.done.get() > self.most.get() { return Err(End::Spent); }
        self.since.set(self.since.get() + n); if self.since.get() < LOOK { return Ok(false); } self.since.set(0.0); Ok(true)
    }
    pub async fn spend_and_look(&self, n: f64) -> Result<(), End> { if self.spend(n)? { self.rest(0).await?; } Ok(()) }
    pub fn rest(&self, round: u32) -> Rest<'_> { self.round.set(round); Rest { talk: self, been: false } }
}
