//! Decides when breaks start and end:
//!
//! ```text
//! Working -> Break -> Working -> ...   (and either one -> Paused -> Working)
//! ```
//!
//! Time left is always worked out from a fixed deadline, so late ticks never
//! add up to drift. Every method is told the time, which must come from a clock
//! that ignores changes to the date and keeps counting during sleep.

use std::time::Duration;

const SECOND: Duration = Duration::from_secs(1);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    Working,
    Break,
    Paused,
}

pub struct BreakTimer {
    interval: Duration,
    rest: Duration,
    phase: Phase,
    deadline: Duration,
    paused_with: Duration,
    last_tick: Duration,
    locked_since: Option<Duration>,
}

impl BreakTimer {
    /// Starts counting towards the first break straight away.
    pub fn new(interval: Duration, rest: Duration, now: Duration) -> Self {
        let mut timer = Self {
            interval,
            rest,
            phase: Phase::Working,
            deadline: now,
            paused_with: interval,
            last_tick: now,
            locked_since: None,
        };
        timer.enter(Phase::Working, interval, now);
        timer
    }

    pub fn phase(&self) -> Phase {
        self.phase
    }

    pub fn remaining(&self, now: Duration) -> Duration {
        match self.phase {
            Phase::Paused => self.paused_with,
            _ => self.deadline.saturating_sub(now),
        }
    }

    /// How long to wait before the next `tick`: until the number of whole
    /// seconds left changes. A paused timer needs no ticks.
    pub fn next_tick(&self, now: Duration) -> Option<Duration> {
        if self.phase == Phase::Paused {
            return None;
        }
        let part = Duration::from_nanos(self.remaining(now).subsec_nanos().into());
        Some(if !part.is_zero() {
            part
        } else if self.remaining(now).is_zero() {
            Duration::ZERO
        } else {
            SECOND
        })
    }

    /// Moves the timer on. `locked` says whether the screen is locked now.
    pub fn tick(&mut self, now: Duration, locked: bool) {
        if self.phase == Phase::Paused {
            return;
        }
        // Ticks are at most a second apart, so a long gap means the computer
        // slept. Time asleep or locked is rest, so a full interval follows it.
        let slept = now.saturating_sub(self.last_tick) >= self.rest;
        self.last_tick = now;

        let was_locked_for = if locked {
            self.locked_since.get_or_insert(now);
            Duration::ZERO
        } else {
            self.locked_since.take().map_or(Duration::ZERO, |since| now.saturating_sub(since))
        };

        if slept || was_locked_for >= self.rest {
            self.enter(Phase::Working, self.interval, now);
        } else if now >= self.deadline {
            if self.phase == Phase::Working && !locked {
                self.start_break(now);
            } else {
                self.enter(Phase::Working, self.interval, now);
            }
        }
    }

    /// Pausing during a break ends it, so resuming starts a full interval.
    pub fn pause(&mut self, now: Duration) {
        if self.phase == Phase::Paused {
            return;
        }
        self.paused_with = match self.phase {
            Phase::Working => self.remaining(now),
            _ => self.interval,
        };
        self.locked_since = None;
        self.phase = Phase::Paused;
    }

    /// Carries on from where it was paused.
    pub fn resume(&mut self, now: Duration) {
        if self.phase == Phase::Paused {
            self.enter(Phase::Working, self.paused_with, now);
        }
    }

    pub fn start_break(&mut self, now: Duration) {
        if self.phase != Phase::Break {
            self.enter(Phase::Break, self.rest, now);
        }
    }

    pub fn skip_break(&mut self, now: Duration) {
        if self.phase == Phase::Break {
            self.enter(Phase::Working, self.interval, now);
        }
    }

    /// Restarts the countdown, except that a break on screen finishes normally.
    pub fn set_interval(&mut self, interval: Duration, now: Duration) {
        if interval == self.interval {
            return;
        }
        self.interval = interval;
        match self.phase {
            Phase::Working => self.enter(Phase::Working, interval, now),
            Phase::Paused => self.paused_with = interval,
            Phase::Break => {}
        }
    }

    fn enter(&mut self, phase: Phase, length: Duration, now: Duration) {
        self.phase = phase;
        self.deadline = now + length;
        self.last_tick = now;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MINUTE: Duration = Duration::from_secs(60);
    const INTERVAL: Duration = Duration::from_secs(20 * 60);
    const REST: Duration = Duration::from_secs(20);

    fn secs(n: u64) -> Duration {
        Duration::from_secs(n)
    }

    fn millis(n: u64) -> Duration {
        Duration::from_millis(n)
    }

    /// Runs a timer against a clock moved by hand.
    struct Run {
        timer: BreakTimer,
        now: Duration,
        locked: bool,
        /// Added to each wait, like a busy computer. Changes from tick to tick.
        max_delay_ms: u64,
        seed: u64,
        changes: Vec<(Phase, Duration)>,
        shown: Vec<u64>,
    }

    impl Run {
        fn new() -> Self {
            let now = secs(5);
            let timer = BreakTimer::new(INTERVAL, REST, now);
            Self { timer, now, locked: false, max_delay_ms: 0, seed: 7, changes: vec![], shown: vec![] }
        }

        fn random(&mut self) -> u64 {
            self.seed = self.seed * 16807 % 2147483647;
            self.seed
        }

        fn advance(&mut self, by: Duration) {
            let end = self.now + by;
            while let Some(wait) = self.timer.next_tick(self.now) {
                let delay = match self.max_delay_ms {
                    0 => Duration::ZERO,
                    max => millis(self.random() % max),
                };
                if self.now + wait + delay > end {
                    break;
                }
                self.now += wait + delay;
                let before = self.timer.phase();
                self.timer.tick(self.now, self.locked);
                if self.timer.phase() != before {
                    self.changes.push((self.timer.phase(), self.now - secs(5)));
                }
                if self.timer.phase() == Phase::Break {
                    self.shown.push(self.left().as_millis().div_ceil(1000) as u64);
                }
            }
            self.now = end;
        }

        fn left(&self) -> Duration {
            self.timer.remaining(self.now)
        }

        fn breaks(&self) -> Vec<Duration> {
            self.changes.iter().filter(|c| c.0 == Phase::Break).map(|c| c.1).collect()
        }
    }

    #[test]
    fn a_break_starts_after_exactly_20_minutes_and_lasts_exactly_20_seconds() {
        let mut run = Run::new();
        run.advance(INTERVAL - millis(1));
        assert_eq!(run.timer.phase(), Phase::Working);
        run.advance(millis(1));
        assert_eq!((run.timer.phase(), run.left()), (Phase::Break, REST));
        run.advance(REST - millis(1));
        assert_eq!(run.timer.phase(), Phase::Break);
        run.advance(millis(1));
        assert_eq!((run.timer.phase(), run.left()), (Phase::Working, INTERVAL));
    }

    #[test]
    fn the_countdown_shows_every_second_from_20_to_1_once_each() {
        let mut run = Run::new();
        run.advance(INTERVAL + REST);
        assert_eq!(run.shown, (1..=20).rev().collect::<Vec<_>>());
    }

    #[test]
    fn two_thousand_cycles_in_a_row_never_miss_a_break_or_drift() {
        let mut run = Run::new();
        run.advance((INTERVAL + REST) * 2000);
        let breaks = run.breaks();
        assert_eq!(breaks.len(), 2000);
        for (i, at) in breaks.iter().enumerate() {
            assert_eq!(*at, (INTERVAL + REST) * i as u32 + INTERVAL);
        }
    }

    #[test]
    fn late_ticks_on_a_busy_computer_do_not_add_up() {
        let mut run = Run::new();
        run.max_delay_ms = 900;
        run.advance((INTERVAL + secs(22)) * 100);
        let mut started = Duration::ZERO;
        for (phase, at) in &run.changes {
            if *phase == Phase::Break {
                let length = *at - started;
                assert!(length >= INTERVAL && length < INTERVAL + SECOND, "{length:?}");
            }
            started = *at;
        }
        assert!(run.breaks().len() >= 99);
    }

    #[test]
    fn pausing_keeps_the_time_left_for_however_long_it_lasts() {
        let mut run = Run::new();
        run.advance(MINUTE * 5);
        run.timer.pause(run.now);
        assert_eq!(run.timer.next_tick(run.now), None);
        run.advance(MINUTE * 300);
        assert_eq!((run.timer.phase(), run.left()), (Phase::Paused, MINUTE * 15));
        run.timer.resume(run.now);
        run.advance(MINUTE * 15);
        assert_eq!(run.timer.phase(), Phase::Break);
    }

    #[test]
    fn pausing_during_a_break_ends_it() {
        let mut run = Run::new();
        run.advance(INTERVAL + secs(5));
        run.timer.pause(run.now);
        assert_eq!(run.timer.phase(), Phase::Paused);
        run.timer.resume(run.now);
        assert_eq!((run.timer.phase(), run.left()), (Phase::Working, INTERVAL));
    }

    #[test]
    fn skipping_a_break_starts_a_full_interval() {
        let mut run = Run::new();
        run.advance(INTERVAL + secs(3));
        run.timer.skip_break(run.now);
        assert_eq!((run.timer.phase(), run.left()), (Phase::Working, INTERVAL));
        run.advance(INTERVAL);
        assert_eq!(run.timer.phase(), Phase::Break);
    }

    #[test]
    fn skipping_with_no_break_on_screen_does_nothing() {
        let mut run = Run::new();
        run.advance(MINUTE);
        run.timer.skip_break(run.now);
        assert_eq!(run.left(), MINUTE * 19);
    }

    #[test]
    fn a_break_can_be_started_early_and_only_once() {
        let mut run = Run::new();
        run.timer.pause(run.now);
        run.timer.start_break(run.now);
        assert_eq!(run.timer.phase(), Phase::Break);
        run.advance(secs(5));
        run.timer.start_break(run.now);
        assert_eq!(run.left(), secs(15), "a second request must not extend the break");
    }

    #[test]
    fn a_long_pause_is_not_mistaken_for_sleep() {
        let mut run = Run::new();
        run.advance(MINUTE * 5);
        run.timer.pause(run.now);
        run.advance(MINUTE * 60);
        run.timer.resume(run.now);
        run.advance(SECOND);
        assert_eq!(run.left(), MINUTE * 15 - SECOND);
    }

    #[test]
    fn changing_the_interval_restarts_the_countdown() {
        let mut run = Run::new();
        run.advance(MINUTE * 10);
        run.timer.set_interval(MINUTE * 45, run.now);
        assert_eq!(run.left(), MINUTE * 45);
        run.advance(MINUTE * 10);
        run.timer.set_interval(MINUTE * 45, run.now);
        assert_eq!(run.left(), MINUTE * 35, "setting the same value must not restart it");
    }

    #[test]
    fn changing_the_interval_during_a_break_leaves_the_break_alone() {
        let mut run = Run::new();
        run.advance(INTERVAL + secs(5));
        run.timer.set_interval(MINUTE * 30, run.now);
        assert_eq!((run.timer.phase(), run.left()), (Phase::Break, secs(15)));
        run.advance(secs(15));
        assert_eq!(run.left(), MINUTE * 30);
    }

    #[test]
    fn changing_the_interval_while_paused_stays_paused() {
        let mut run = Run::new();
        run.timer.pause(run.now);
        run.timer.set_interval(MINUTE * 30, run.now);
        assert_eq!((run.timer.phase(), run.left()), (Phase::Paused, MINUTE * 30));
    }

    #[test]
    fn waking_from_sleep_starts_a_fresh_interval_not_an_instant_break() {
        for asleep in [REST, MINUTE * 480] {
            let mut run = Run::new();
            run.advance(MINUTE * 10);
            run.now += asleep;
            run.timer.tick(run.now, false);
            assert_eq!((run.timer.phase(), run.left()), (Phase::Working, INTERVAL));
        }
    }

    #[test]
    fn sleep_during_a_break_ends_it() {
        let mut run = Run::new();
        run.advance(INTERVAL + secs(5));
        run.now += MINUTE * 5;
        run.timer.tick(run.now, false);
        assert_eq!((run.timer.phase(), run.left()), (Phase::Working, INTERVAL));
    }

    #[test]
    fn a_short_lock_keeps_the_countdown_and_a_long_one_restarts_it() {
        let mut run = Run::new();
        run.advance(MINUTE * 10);
        run.locked = true;
        run.advance(secs(10));
        run.locked = false;
        run.advance(secs(10));
        assert_eq!(run.left(), MINUTE * 10 - secs(20));

        run.locked = true;
        run.advance(MINUTE * 2);
        run.locked = false;
        run.advance(secs(1));
        assert_eq!(run.left(), INTERVAL);
    }

    #[test]
    fn no_break_is_shown_on_a_locked_screen_and_the_timer_carries_on() {
        let mut run = Run::new();
        run.locked = true;
        run.advance(MINUTE * 100);
        assert!(run.breaks().is_empty());
        run.locked = false;
        run.advance(INTERVAL + SECOND);
        assert_eq!(run.timer.phase(), Phase::Break);
    }

    #[test]
    fn it_always_keeps_running_whatever_is_pressed() {
        let mut run = Run::new();
        run.timer.set_interval(MINUTE, run.now);
        for _ in 0..50_000 {
            let now = run.now;
            match run.random() % 6 {
                0 => run.timer.pause(now),
                1 => run.timer.resume(now),
                2 => run.timer.start_break(now),
                3 => run.timer.skip_break(now),
                4 => run.locked = !run.locked,
                _ => {}
            }
            let step = millis(run.random() % 7000);
            run.advance(step);
            assert!(run.left() <= MINUTE);
            let wait = run.timer.next_tick(run.now);
            assert_eq!(wait.is_none(), run.timer.phase() == Phase::Paused);
            assert!(wait.unwrap_or_default() <= SECOND);
        }
    }
}
