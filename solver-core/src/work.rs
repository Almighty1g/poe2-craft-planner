//! Work that takes long, as the generators of craft-solver.js do it: an async fn that hands over now and then (`rest`). Whoever drives it polls it again, or ends it.

use std::cell::Cell;
use std::future::Future;
use std::pin::Pin;
use std::task::{Context, Poll};

/// Why work ends early: SOLVER_STOP and SOLVER_FULL.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum End { Stop, Full }

/// What the core asks of who drives it: the time, and room for so many bytes more (less, where it is below 0).
pub trait Host {
    fn now(&self) -> f64;
    fn take(&self, bytes: f64) -> bool;
}

/// What the work and its driver tell each other.
#[derive(Default)]
pub struct Talk {
    pub stop: Cell<bool>,
    /// The round that is in work, 0 where the word names none.
    pub round: Cell<u32>,
    /// The driver has to look at the list of `Rounds::ask` before it goes on.
    pub asks: Cell<bool>,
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
    pub fn rest(&self, round: u32) -> Rest<'_> { self.round.set(round); Rest { talk: self, been: false } }
}
