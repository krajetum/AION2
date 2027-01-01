//! Companion code: Training Dummy runs (`training-dummy-and-meter-stats.plan.md`, 2027-01-01). A run counts only your
//! own hits (a summon's as its owner's) on any training dummy, from your first hit on one, and ends exactly at a time
//! limit (hits timed past it dropped, by each hit's own capture time) or at the hit that reaches a damage goal. Fed with
//! every damage packet by `combat::data_storage::append_damage` (one line, NOTICE.md), before A2Tools' dummy DoT hold:
//! a run counts each DoT tick when it lands. Independent of A2Tools' idle reset and the Reset button.
//! The logic is `DummyRun` (tested as a plain struct); the global wrapper below is thin. `hit` runs under the storage
//! write lock, so nothing here calls storage or the calculator.

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};

use parking_lot::Mutex;

use crate::snapshot::HitCounts;

/// Your hits on a target the engine hasn't tagged as a dummy yet wait this long (the first hit lands before the tag).
pub const BUFFER_MS: i64 = 3_000;
/// A Time run ends this long after its limit by the wall clock: hits timed inside it can be parsed ~1 s late.
pub const END_GRACE_MS: i64 = 1_500;
/// A hit more than this after your last hit of the skill is a new cast (as A2Tools' `CAST_GAP_MS`).
pub const CAST_GAP_MS: i64 = 400;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Goal {
    /// Time limit in ms; None = no limit (only Stop ends it).
    Time(Option<i64>),
    /// Damage to reach.
    Damage(i64),
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Arm {
    pub goal: Goal,
    /// The app's run id (its clock at arming), echoed back.
    pub id: i64,
}

/// One damage packet, the actor already resolved to a summon's owner.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Hit {
    pub actor: i32,
    pub target: i32,
    pub skill: i32,
    pub dot: bool,
    pub dmg: i64,
    pub crit: bool,
    pub back: bool,
    pub front: bool,
    pub perfect: bool,
    pub double: bool,
    pub multi_hits: i32,
    /// Capture time, ms (this machine's clock).
    pub ts: i64,
}

/// A skill's totals in the run.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct SkillTotal {
    pub skill: i32,
    pub dot: bool,
    pub damage: i64,
    pub hits: i32,
    pub crit: i32,
    pub casts: i32,
    pub q: HitCounts,
    last_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum State {
    Idle,
    Armed,
    Running,
    Done,
    Stopped,
}

/// What the engine sends each update (names and icons added by the engine).
#[derive(Debug, Clone, PartialEq)]
pub struct RunState {
    pub id: i64,
    /// "armed" | "running" | "done" | "stopped"
    pub state: &'static str,
    pub start_ms: i64,
    pub elapsed_ms: i64,
    pub damage: i64,
    pub hits: i32,
    pub crit: i32,
    pub q: HitCounts,
    /// Biggest first.
    pub skills: Vec<SkillTotal>,
    /// Your damage in each second of the run.
    pub per_second: Vec<i64>,
}

#[derive(Debug)]
pub struct DummyRun {
    state: State,
    id: i64,
    goal: Goal,
    start: i64,
    elapsed: i64,
    last_hit: i64,
    dummies: HashSet<i32>,
    /// Your hits on targets not tagged yet, newest last.
    waiting: VecDeque<Hit>,
    skills: HashMap<(i32, bool), SkillTotal>,
    per_second: Vec<i64>,
    damage: i64,
    hits: i32,
    crit: i32,
    q: HitCounts,
}

impl Default for DummyRun {
    fn default() -> Self {
        Self {
            state: State::Idle, id: 0, goal: Goal::Time(None), start: 0, elapsed: 0, last_hit: 0,
            dummies: HashSet::new(), waiting: VecDeque::new(), skills: HashMap::new(), per_second: Vec::new(),
            damage: 0, hits: 0, crit: 0, q: HitCounts::default(),
        }
    }
}

impl DummyRun {
    /// A new run waits for your first hit on a dummy (the dummies already known stay known).
    pub fn arm(&mut self, a: Arm) {
        let dummies = std::mem::take(&mut self.dummies);
        *self = DummyRun { state: State::Armed, id: a.id, goal: a.goal, dummies, ..DummyRun::default() };
    }

    /// Ends a running run as it is (its length = the last hit); before any hit there is nothing to keep.
    pub fn stop(&mut self) {
        match self.state {
            State::Running => {
                self.state = State::Stopped;
                self.elapsed = (self.last_hit - self.start).max(0);
            }
            State::Armed => self.cancel(),
            _ => {}
        }
    }

    pub fn cancel(&mut self) {
        let dummies = std::mem::take(&mut self.dummies);
        *self = DummyRun { dummies, ..DummyRun::default() };
    }

    /// One damage packet; only yours (`me`, 0 = not known yet: none) with damage count.
    pub fn hit(&mut self, h: Hit, me: i32) {
        if me == 0 || h.actor != me || h.dmg <= 0 || !self.active() {
            return;
        }
        if self.dummies.contains(&h.target) {
            if self.state == State::Armed {
                self.begin(h.ts);
            }
            self.apply(h);
        } else {
            while self.waiting.front().is_some_and(|w| w.ts < h.ts - BUFFER_MS) {
                self.waiting.pop_front();
            }
            self.waiting.push_back(h);
        }
    }

    /// The dummies the engine knows now (kept: an id once a dummy stays one); hits waiting on them count.
    pub fn set_dummies(&mut self, ids: &[i32]) {
        self.dummies.extend(ids.iter().copied());
        if self.waiting.is_empty() || !self.active() {
            return;
        }
        let (mut on, rest): (Vec<Hit>, Vec<Hit>) = self.waiting.drain(..).partition(|w| self.dummies.contains(&w.target));
        self.waiting = rest.into();
        on.sort_by_key(|w| w.ts);
        if self.state == State::Armed {
            if let Some(first) = on.first() {
                self.begin(first.ts);
            }
        }
        for w in on {
            self.apply(w);
        }
    }

    /// The run as the engine sends it; a Time run ends once the clock is `END_GRACE_MS` past its limit.
    pub fn live(&mut self, now: i64) -> Option<RunState> {
        if self.state == State::Running {
            if let Goal::Time(Some(limit)) = self.goal {
                if now >= self.start + limit + END_GRACE_MS {
                    self.finish(limit);
                }
            }
        }
        let (state, elapsed) = match self.state {
            State::Idle => return None,
            State::Armed => ("armed", 0),
            State::Running => {
                let e = (now - self.start).max(0);
                ("running", if let Goal::Time(Some(limit)) = self.goal { e.min(limit) } else { e })
            }
            State::Done => ("done", self.elapsed),
            State::Stopped => ("stopped", self.elapsed),
        };
        let mut skills: Vec<SkillTotal> = self.skills.values().cloned().collect();
        skills.sort_by(|a, b| b.damage.cmp(&a.damage).then(a.skill.cmp(&b.skill)));
        Some(RunState {
            id: self.id, state, start_ms: self.start, elapsed_ms: elapsed, damage: self.damage, hits: self.hits,
            crit: self.crit, q: self.q, skills, per_second: self.per_second.clone(),
        })
    }

    /// Armed or running: hits matter.
    pub fn active(&self) -> bool {
        matches!(self.state, State::Armed | State::Running)
    }

    fn begin(&mut self, ts: i64) {
        self.state = State::Running;
        self.start = ts;
        self.last_hit = ts;
    }

    fn finish(&mut self, elapsed: i64) {
        self.state = State::Done;
        self.elapsed = elapsed;
        self.waiting.clear();
    }

    fn apply(&mut self, h: Hit) {
        if self.state != State::Running {
            return;
        }
        let off = h.ts - self.start;
        if off < 0 {
            return;
        }
        if let Goal::Time(Some(limit)) = self.goal {
            if off > limit {
                self.finish(limit);
                return;
            }
        }
        let sec = (off / 1000) as usize;
        if self.per_second.len() <= sec {
            self.per_second.resize(sec + 1, 0);
        }
        self.per_second[sec] += h.dmg;
        self.damage += h.dmg;
        self.hits += 1;
        self.last_hit = self.last_hit.max(h.ts);
        let s = self.skills.entry((h.skill, h.dot)).or_insert_with(|| SkillTotal { skill: h.skill, dot: h.dot, ..SkillTotal::default() });
        s.damage += h.dmg;
        s.hits += 1;
        if !h.dot {
            if s.last_ms == 0 || h.ts - s.last_ms > CAST_GAP_MS {
                s.casts += 1;
            }
            s.last_ms = h.ts;
            for q in [&mut s.q, &mut self.q] {
                q.direct += 1;
                q.back += h.back as i32;
                q.front += h.front as i32;
                q.perfect += h.perfect as i32;
                q.double += h.double as i32;
                if h.multi_hits > 0 {
                    q.multi += 1;
                    q.multi_hits += h.multi_hits;
                }
            }
            if h.crit {
                s.crit += 1;
                self.crit += 1;
            }
        }
        if let Goal::Damage(goal) = self.goal {
            if self.damage >= goal {
                self.finish(off);
            }
        }
    }
}

static RUN: std::sync::LazyLock<Mutex<DummyRun>> = std::sync::LazyLock::new(|| Mutex::new(DummyRun::default()));
static ACTIVE: AtomicBool = AtomicBool::new(false);

fn with<T>(f: impl FnOnce(&mut DummyRun) -> T) -> T {
    let mut r = RUN.lock();
    let out = f(&mut r);
    ACTIVE.store(r.active(), Ordering::Relaxed);
    out
}

pub fn arm(a: Arm) { with(|r| r.arm(a)) }
pub fn stop() { with(|r| r.stop()) }
pub fn cancel() { with(|r| r.cancel()) }
/// A run armed or running (one atomic load: `append_damage` asks before building a `Hit`).
pub fn is_active() -> bool {
    ACTIVE.load(Ordering::Relaxed)
}
/// One damage packet (`append_damage`): returns at once unless a run is armed or running.
pub fn hit(h: Hit) {
    if ACTIVE.load(Ordering::Relaxed) {
        let me = crate::position::me();
        with(|r| r.hit(h, me));
    }
}
/// The training dummies the engine knows (ids), each update.
pub fn set_dummies(ids: &[i32]) { with(|r| r.set_dummies(ids)) }
pub fn live(now: i64) -> Option<RunState> { with(|r| r.live(now)) }

#[cfg(test)]
mod tests {
    use super::*;

    const ME: i32 = 7;
    const DUMMY: i32 = 500;

    fn h(ts: i64, dmg: i64) -> Hit {
        Hit { actor: ME, target: DUMMY, skill: 11010000, dmg, ts, ..Default::default() }
    }

    fn armed(goal: Goal) -> DummyRun {
        let mut r = DummyRun::default();
        r.set_dummies(&[DUMMY]);
        r.arm(Arm { goal, id: 42 });
        r
    }

    #[test]
    fn starts_on_first_own_hit_on_a_dummy() {
        let mut r = armed(Goal::Time(Some(10_000)));
        assert_eq!(r.live(1_000).map(|s| s.state), Some("armed"));
        r.hit(h(5_000, 100), ME);
        let s = r.live(5_100).unwrap();
        assert_eq!((s.id, s.state, s.start_ms, s.damage, s.elapsed_ms), (42, "running", 5_000, 100, 100));
    }

    #[test]
    fn pre_tag_buffer_starts_at_the_first_hit() {
        let mut r = DummyRun::default();
        r.arm(Arm { goal: Goal::Time(None), id: 1 });
        r.hit(h(1_000, 50), ME); // the engine hasn't tagged the dummy yet
        r.hit(h(1_400, 70), ME);
        assert_eq!(r.live(1_500).unwrap().state, "armed");
        r.set_dummies(&[DUMMY]);
        let s = r.live(1_600).unwrap();
        assert_eq!((s.state, s.start_ms, s.damage, s.hits), ("running", 1_000, 120, 2));
        // A hit older than the buffer when the tag comes is not kept.
        let mut late = DummyRun::default();
        late.arm(Arm { goal: Goal::Time(None), id: 2 });
        late.hit(h(1_000, 50), ME);
        late.hit(h(1_000 + BUFFER_MS + 500, 70), ME);
        late.set_dummies(&[DUMMY]);
        assert_eq!(late.live(5_000).unwrap().start_ms, 1_000 + BUFFER_MS + 500);
    }

    #[test]
    fn ignores_other_players_and_non_dummies() {
        let mut r = armed(Goal::Time(None));
        r.hit(Hit { actor: 8, ..h(1_000, 100) }, ME);
        r.hit(Hit { target: 999, ..h(1_100, 100) }, ME);
        assert_eq!(r.live(1_200).unwrap().state, "armed");
        r.hit(h(2_000, 10), ME);
        r.hit(Hit { actor: 8, ..h(2_100, 100) }, ME);
        assert_eq!(r.live(2_200).unwrap().damage, 10);
        let mut unknown = armed(Goal::Time(None));
        unknown.hit(h(1_000, 100), 0); // you not known yet: nothing counts
        assert_eq!(unknown.live(1_100).unwrap().state, "armed");
    }

    #[test]
    fn counts_every_dummy() {
        let mut r = armed(Goal::Time(None));
        r.set_dummies(&[DUMMY, 501]);
        r.hit(h(1_000, 100), ME);
        r.hit(Hit { target: 501, ..h(1_200, 50) }, ME);
        assert_eq!(r.live(1_300).unwrap().damage, 150);
    }

    #[test]
    fn summon_hits_count_as_the_owners() {
        // The caller resolves a summon to its owner: a hit carrying your id counts, whatever skill.
        let mut r = armed(Goal::Time(None));
        r.hit(Hit { skill: 16_000_000, ..h(1_000, 80) }, ME);
        assert_eq!(r.live(1_100).unwrap().damage, 80);
    }

    #[test]
    fn drops_hits_past_start_plus_limit_at_the_ms() {
        let mut r = armed(Goal::Time(Some(2_000)));
        r.hit(h(10_000, 100), ME);
        r.hit(h(12_000, 30), ME); // exactly at the limit: in
        assert_eq!(r.live(12_001).unwrap().state, "running");
        r.hit(h(12_001, 999), ME); // 1 ms past: out, and the run ends
        let s = r.live(12_050).unwrap();
        assert_eq!((s.state, s.damage, s.elapsed_ms, s.per_second.len()), ("done", 130, 2_000, 3));
        r.hit(h(12_002, 5), ME);
        assert_eq!(r.live(12_100).unwrap().damage, 130, "nothing after done");
    }

    #[test]
    fn late_parsed_hits_inside_the_limit_still_count_grace() {
        let mut r = armed(Goal::Time(Some(2_000)));
        r.hit(h(10_000, 100), ME);
        assert_eq!(r.live(12_000 + END_GRACE_MS - 1).unwrap().state, "running");
        r.hit(h(11_900, 50), ME); // timed inside the limit, parsed late
        let s = r.live(12_000 + END_GRACE_MS).unwrap();
        assert_eq!((s.state, s.damage, s.elapsed_ms), ("done", 150, 2_000));
    }

    #[test]
    fn damage_goal_ends_at_the_reaching_hit() {
        let mut r = armed(Goal::Damage(250));
        r.hit(h(1_000, 100), ME);
        r.hit(h(2_500, 100), ME);
        r.hit(h(3_700, 100), ME);
        r.hit(h(4_000, 100), ME);
        let s = r.live(5_000).unwrap();
        assert_eq!((s.state, s.damage, s.elapsed_ms), ("done", 300, 2_700));
    }

    #[test]
    fn a_gap_longer_than_the_idle_reset_keeps_the_run_going() {
        let mut r = armed(Goal::Time(None));
        r.hit(h(1_000, 100), ME);
        assert_eq!(r.live(120_000).unwrap().state, "running");
        r.hit(h(120_000, 100), ME);
        let s = r.live(120_500).unwrap();
        assert_eq!((s.damage, s.elapsed_ms, s.per_second.len()), (200, 119_500, 120));
    }

    #[test]
    fn casts_hits_crit_and_quality_per_skill() {
        let mut r = armed(Goal::Time(None));
        r.hit(Hit { crit: true, perfect: true, front: true, ..h(1_000, 100) }, ME);
        r.hit(Hit { double: true, back: true, multi_hits: 2, ..h(1_200, 100) }, ME); // same cast (200 ms)
        r.hit(h(1_700, 100), ME); // a new cast
        r.hit(Hit { skill: 2, dot: true, crit: true, ..h(1_800, 10) }, ME); // a DoT: no cast, no quality
        let s = r.live(2_000).unwrap();
        let slash = &s.skills[0];
        assert_eq!((slash.hits, slash.casts, slash.crit, slash.damage), (3, 2, 1, 300));
        assert_eq!(slash.q, HitCounts { direct: 3, back: 1, front: 1, perfect: 1, double: 1, multi: 1, multi_hits: 2 });
        let dot = &s.skills[1];
        assert_eq!((dot.dot, dot.casts, dot.q.direct), (true, 0, 0));
        assert_eq!((s.hits, s.crit, s.q.direct), (4, 1, 3), "crit counts direct hits only");
    }

    #[test]
    fn stop_keeps_cancel_clears() {
        let mut r = armed(Goal::Time(None));
        r.hit(h(1_000, 100), ME);
        r.hit(h(4_000, 100), ME);
        r.stop();
        let s = r.live(9_000).unwrap();
        assert_eq!((s.state, s.elapsed_ms, s.damage), ("stopped", 3_000, 200));
        r.cancel();
        assert_eq!(r.live(9_100), None);
        let mut armed_only = armed(Goal::Time(None));
        armed_only.stop();
        assert_eq!(armed_only.live(1), None, "stop before any hit = nothing to keep");
    }

    #[test]
    fn a_new_arm_starts_clean() {
        let mut r = armed(Goal::Time(Some(1_000)));
        r.hit(h(1_000, 100), ME);
        r.live(5_000);
        r.arm(Arm { goal: Goal::Time(None), id: 43 });
        let s = r.live(5_100).unwrap();
        assert_eq!((s.id, s.state, s.damage, s.skills.len()), (43, "armed", 0, 0));
        r.hit(h(6_000, 5), ME);
        assert_eq!(r.live(6_100).unwrap().damage, 5, "the dummies stay known");
    }
}
