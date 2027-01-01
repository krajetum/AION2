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
/// A run armed right after another (auto-start) starts only after this long without your hits on a dummy: you keep
/// attacking until the time-up sound, and those trailing hits must not start the next run.
pub const QUIET_MS: i64 = 2_000;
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
    /// The game flagged the hit with a Power Shard (bit 0x10 of the record's switch value; recording of 2027-01-01).
    pub shard: bool,
    /// Capture time, ms (this machine's clock).
    pub ts: i64,
}

/// A Power Shard type used in a run, by item code (named by the engine), and how many.
#[derive(Debug, Clone, PartialEq)]
pub struct ShardUse {
    pub code: u32,
    pub used: i64,
}

/// The Power Shards (Bound) by item code: Power Shard, Superior, Abyssal (the player's recording of 2027-01-01, each used
/// in turn on a dummy; 533460004 also on aion2hub). Unbound ones, if any, aren't known.
pub const SHARDS: [(u32, &str); 3] =
    [(533_460_001, "Power Shard"), (533_460_004, "Superior Power Shard"), (533_460_006, "Abyssal Power Shard")];
/// A shard is used at the cast, ~100 ms before its hit: uses this long before a run's first hit are the run's.
pub const SHARD_LEAD_MS: i64 = 1_000;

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
    /// This skill's damage in each second of the run (the run's `per_second` slots; trailing seconds may be missing).
    pub per_second: Vec<i64>,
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
    /// Power Shards used during the run, by type, in the order first used.
    pub shards: Vec<ShardUse>,
    /// Your direct hits the game flagged with a shard.
    pub shard_hits: i32,
    /// Your scrolls, food and potions and how long each was on during the run (`note_buffs`), by name.
    pub consumables: Vec<Consumable>,
}

/// One of your timed buffs on now (`buff_timers`), as the engine hands it over each update.
#[derive(Debug, Clone)]
pub struct OnBuff {
    pub id: u32,
    pub name: String,
    /// `buffs::timer_kind`: only "scroll", "food" and "potion" are counted here.
    pub kind: &'static str,
    pub icon: Option<String>,
    /// When it ends, this machine's clock (as the run's times).
    pub end_ms: i64,
}

/// A consumable's time on within the run.
#[derive(Debug, Clone, PartialEq)]
pub struct Consumable {
    pub id: u32,
    pub name: String,
    pub kind: &'static str,
    pub icon: Option<String>,
    pub up_ms: i64,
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
    /// The map the dummies were seen on: entity ids mean nothing on another one.
    map: Option<i32>,
    /// A re-arm's last own dummy hit: the run starts only after `QUIET_MS` without one (0 = at once).
    quiet_from: i64,
    /// Your hits on targets not tagged yet, newest last.
    waiting: VecDeque<Hit>,
    skills: HashMap<(i32, bool), SkillTotal>,
    per_second: Vec<i64>,
    damage: i64,
    hits: i32,
    crit: i32,
    q: HitCounts,
    /// Scrolls, food and potions on during the run, from your buff timers (the fight's tracks miss one put on long
    /// before the dummy fight: "No scroll or food" with a scroll on, 2027-01-01, `dummy-chart-lines-scrolls.plan.md`).
    consumables: Vec<Consumable>,
    /// Up to when `consumables` counted.
    noted: i64,
    /// Each shard stack's last amount, by stack id (kept across runs: a drop = uses).
    shard_last: HashMap<u32, (u32, i64)>,
    /// Uses while armed (time, code, count): the start takes the ones within `SHARD_LEAD_MS` of it.
    shard_early: Vec<(i64, u32, i64)>,
    shards: Vec<ShardUse>,
    shard_hits: i32,
}

impl Default for DummyRun {
    fn default() -> Self {
        Self {
            state: State::Idle, id: 0, goal: Goal::Time(None), start: 0, elapsed: 0, last_hit: 0,
            dummies: HashSet::new(), map: None, quiet_from: 0, waiting: VecDeque::new(), skills: HashMap::new(), per_second: Vec::new(),
            damage: 0, hits: 0, crit: 0, q: HitCounts::default(), consumables: Vec::new(), noted: 0,
            shard_last: HashMap::new(), shard_early: Vec::new(), shards: Vec::new(), shard_hits: 0,
        }
    }
}

impl DummyRun {
    /// A new run waits for your first hit on a dummy (the dummies already known stay known).
    /// Right after a run (auto-start), the new one waits for a pause in your hits (`QUIET_MS`).
    pub fn arm(&mut self, a: Arm) {
        let quiet_from = if matches!(self.state, State::Idle | State::Armed) { 0 } else { self.last_hit };
        let (dummies, map, shard_last) = (std::mem::take(&mut self.dummies), self.map, std::mem::take(&mut self.shard_last));
        *self = DummyRun { state: State::Armed, id: a.id, goal: a.goal, dummies, map, quiet_from, shard_last, ..DummyRun::default() };
    }

    /// The goal of the armed run `id` changed on the page: nothing else moves (a re-arm would reset the pause guard).
    /// Once running, or for another id, ignored (false): the page keeps this run's goal and its next arm carries the new one.
    pub fn set_goal(&mut self, id: i64, goal: Goal) -> bool {
        let ok = self.state == State::Armed && self.id == id;
        if ok {
            self.goal = goal;
        }
        ok
    }

    /// Ends a running run at `now` (the time the player pressed Stop; at least 1 ms); past a time limit it is simply done.
    /// Before any hit there is nothing to keep.
    pub fn stop(&mut self, now: i64) {
        match self.state {
            State::Running => {
                let e = (now.max(self.last_hit) - self.start).max(1);
                match self.goal {
                    Goal::Time(Some(limit)) if e >= limit => self.finish(limit),
                    _ => {
                        self.state = State::Stopped;
                        self.elapsed = e;
                    }
                }
            }
            State::Armed => self.cancel(),
            _ => {}
        }
    }

    pub fn cancel(&mut self) {
        let (dummies, map, shard_last) = (std::mem::take(&mut self.dummies), self.map, std::mem::take(&mut self.shard_last));
        *self = DummyRun { dummies, map, shard_last, ..DummyRun::default() };
    }

    /// One damage packet; only yours (`me`, 0 = not known yet: none) with damage count.
    pub fn hit(&mut self, h: Hit, me: i32) {
        if me == 0 || h.actor != me || h.dmg <= 0 || !self.active() {
            return;
        }
        if self.dummies.contains(&h.target) {
            self.start_or_apply(h);
        } else {
            while self.waiting.front().is_some_and(|w| w.ts < h.ts - BUFFER_MS) {
                self.waiting.pop_front();
            }
            self.waiting.push_back(h);
        }
    }

    /// The dummies the engine knows now on `map` (kept while on it; another map forgets them); hits waiting on them count.
    pub fn set_dummies(&mut self, ids: &[i32], map: Option<i32>) {
        if let Some(m) = map {
            if self.map.is_some_and(|old| old != m) {
                self.dummies.clear();
                self.waiting.clear();
            }
            self.map = Some(m);
        }
        self.dummies.extend(ids.iter().copied());
        if self.waiting.is_empty() || !self.active() {
            return;
        }
        let (mut on, rest): (Vec<Hit>, Vec<Hit>) = self.waiting.drain(..).partition(|w| self.dummies.contains(&w.target));
        self.waiting = rest.into();
        on.sort_by_key(|w| w.ts);
        for w in on {
            self.start_or_apply(w);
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
            crit: self.crit, q: self.q, skills, per_second: self.per_second.clone(), consumables: self.consumables.clone(),
            shards: self.shards.clone(), shard_hits: self.shard_hits,
        })
    }

    /// Your timed buffs on at `now` (each update): the time since the last call that falls inside the run, up to each
    /// scroll / food / potion's end, is added to it. Armed: nothing yet; after the run's end: nothing more.
    pub fn note_buffs(&mut self, now: i64, on: &[OnBuff]) {
        let end = match (self.state, self.goal) {
            (State::Running, Goal::Time(Some(limit))) => self.start + limit,
            (State::Running, _) => now,
            (State::Done | State::Stopped, _) => self.start + self.elapsed,
            _ => return,
        };
        let from = self.noted.max(self.start);
        let to = now.min(end);
        if to <= from {
            return;
        }
        let mut seen: HashSet<&str> = HashSet::new();
        for b in on.iter().filter(|b| matches!(b.kind, "scroll" | "food" | "potion") && b.end_ms > from) {
            if !seen.insert(b.name.as_str()) {
                continue; // one name = one buff, however many instances (the longest: they overlap)
            }
            let up = on.iter().filter(|o| o.name == b.name).map(|o| o.end_ms).max().unwrap_or(b.end_ms).min(to) - from;
            match self.consumables.iter_mut().find(|c| c.name == b.name) {
                Some(c) => c.up_ms += up,
                None => self.consumables.push(Consumable { id: b.id, name: b.name.clone(), kind: b.kind, icon: b.icon.clone(), up_ms: up }),
            }
        }
        self.noted = to;
    }

    /// A run whose consumables still need a `note_buffs`: running, or done / stopped with its last stretch not counted yet.
    pub fn counting(&self) -> bool {
        match self.state {
            State::Running => true,
            State::Done | State::Stopped => self.noted < self.start + self.elapsed,
            _ => false,
        }
    }

    /// Armed or running: hits matter.
    pub fn active(&self) -> bool {
        matches!(self.state, State::Armed | State::Running)
    }

    /// A hit on a dummy: starts an armed run (a re-arm only after a pause), else counts.
    /// Only a direct hit of yours starts a run: a DoT tick (a DoT still ticking after the last run's limit) is ignored while
    /// armed, and doesn't hold the re-arm's pause either (the pause is you still attacking).
    fn start_or_apply(&mut self, h: Hit) {
        if self.state == State::Armed {
            if h.dot {
                return;
            }
            if self.quiet_from > 0 && h.ts - self.quiet_from <= QUIET_MS {
                self.quiet_from = self.quiet_from.max(h.ts);
                return;
            }
            self.begin(h.ts);
        }
        self.apply(h);
    }

    /// A Power Shard stack's amount (`currencies`): `change` = a bag change (`1b 56`), else the whole inventory (login), which only
    /// sets the amount. A drop = that many used; a rise (bought, looted) counts nothing. The game sends a bag change only when the
    /// stack changes, so a stack first seen in one (no login inventory read: the meter started in game) = one used.
    /// Used while armed: kept for the start; past a Time run's limit: not the run's.
    pub fn shard_stack(&mut self, stack: u32, code: u32, amount: i64, ts: i64, change: bool) {
        let before = self.shard_last.insert(stack, (code, amount));
        if !change {
            return;
        }
        let used = match before.filter(|b| b.0 == code) {
            Some((_, was)) if amount < was => was - amount,
            Some(_) => return,
            None => 1,
        };
        match self.state {
            State::Running => {
                if let Goal::Time(Some(limit)) = self.goal {
                    if ts > self.start + limit {
                        return;
                    }
                }
                self.add_shards(code, used)
            }
            State::Armed => {
                // Trimmed by time only at the start: a first hit can wait for its dummy to be tagged (`BUFFER_MS`).
                self.shard_early.retain(|e| ts - e.0 <= SHARD_LEAD_MS + BUFFER_MS);
                self.shard_early.push((ts, code, used));
            }
            _ => {}
        }
    }

    fn add_shards(&mut self, code: u32, n: i64) {
        match self.shards.iter_mut().find(|s| s.code == code) {
            Some(s) => s.used += n,
            None => self.shards.push(ShardUse { code, used: n }),
        }
    }

    fn begin(&mut self, ts: i64) {
        self.state = State::Running;
        self.start = ts;
        self.last_hit = ts;
        for (t, code, n) in std::mem::take(&mut self.shard_early) {
            if ts - t <= SHARD_LEAD_MS {
                self.add_shards(code, n);
            }
        }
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
                self.last_hit = self.last_hit.max(h.ts); // a re-arm's pause counts from here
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
        if s.per_second.len() <= sec {
            s.per_second.resize(sec + 1, 0);
        }
        s.per_second[sec] += h.dmg;
        if !h.dot {
            self.shard_hits += h.shard as i32;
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
pub fn stop(now: i64) { with(|r| r.stop(now)) }
pub fn set_goal(id: i64, goal: Goal) -> bool { with(|r| r.set_goal(id, goal)) }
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
/// The training dummies the engine knows (ids) and the map they are on, each update.
pub fn set_dummies(ids: &[i32], map: Option<i32>) { with(|r| r.set_dummies(ids, map)) }
pub fn live(now: i64) -> Option<RunState> { with(|r| r.live(now)) }
pub fn note_buffs(now: i64, on: &[OnBuff]) { with(|r| r.note_buffs(now, on)) }
pub fn counting() -> bool { with(|r| r.counting()) }
/// A Power Shard stack's amount (`currencies`): only while a run is armed or going, or to keep the amount for the next.
pub fn shard_stack(stack: u32, code: u32, amount: i64, ts: i64, change: bool) { with(|r| r.shard_stack(stack, code, amount, ts, change)) }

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
        r.set_dummies(&[DUMMY], None);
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
        r.set_dummies(&[DUMMY], None);
        let s = r.live(1_600).unwrap();
        assert_eq!((s.state, s.start_ms, s.damage, s.hits), ("running", 1_000, 120, 2));
        // A hit older than the buffer when the tag comes is not kept.
        let mut late = DummyRun::default();
        late.arm(Arm { goal: Goal::Time(None), id: 2 });
        late.hit(h(1_000, 50), ME);
        late.hit(h(1_000 + BUFFER_MS + 500, 70), ME);
        late.set_dummies(&[DUMMY], None);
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
        r.set_dummies(&[DUMMY, 501], None);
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
        r.stop(4_000);
        let s = r.live(9_000).unwrap();
        assert_eq!((s.state, s.elapsed_ms, s.damage), ("stopped", 3_000, 200));
        r.cancel();
        assert_eq!(r.live(9_100), None);
        let mut armed_only = armed(Goal::Time(None));
        armed_only.stop(1);
        assert_eq!(armed_only.live(1), None, "stop before any hit = nothing to keep");
    }

    #[test]
    fn skill_seconds_add_up_to_the_total() {
        let mut r = armed(Goal::Time(None));
        r.hit(h(1_000, 100), ME);
        r.hit(Hit { skill: 11020000, ..h(1_500, 30) }, ME);
        r.hit(h(3_200, 50), ME);
        let s = r.live(3_300).unwrap();
        let slash = s.skills.iter().find(|k| k.skill == 11010000).unwrap();
        let other = s.skills.iter().find(|k| k.skill == 11020000).unwrap();
        assert_eq!(slash.per_second, vec![100, 0, 50]);
        assert_eq!(other.per_second, vec![30]);
        for (i, total) in s.per_second.iter().enumerate() {
            let sum: i64 = s.skills.iter().map(|k| k.per_second.get(i).copied().unwrap_or(0)).sum();
            assert_eq!(sum, *total, "second {i}");
        }
    }

    fn scroll(end_ms: i64) -> OnBuff {
        OnBuff { id: 22_100_001, name: "Attack Scroll".into(), kind: "scroll", icon: None, end_ms }
    }

    #[test]
    fn a_scroll_on_before_the_run_counts_the_whole_run() {
        let mut r = armed(Goal::Time(Some(3_000)));
        r.note_buffs(500, &[scroll(900_000)]); // armed: nothing yet
        r.hit(h(1_000, 100), ME);
        for now in [1_200, 2_200, 3_200, 4_600] {
            r.note_buffs(now, &[scroll(900_000), OnBuff { kind: "class", name: "Noble Aura".into(), ..scroll(900_000) }]);
        }
        r.hit(h(4_100, 100), ME); // past the limit: done at 3 s
        r.note_buffs(5_000, &[scroll(900_000)]);
        let s = r.live(5_100).unwrap();
        assert_eq!(s.state, "done");
        assert_eq!(s.consumables.iter().map(|c| (c.name.as_str(), c.up_ms)).collect::<Vec<_>>(), [("Attack Scroll", 3_000)], "class buffs stay the fight's");
    }

    #[test]
    fn a_scroll_that_ends_mid_run_counts_until_it_ends() {
        let mut r = armed(Goal::Time(None));
        r.hit(h(1_000, 100), ME);
        r.note_buffs(2_000, &[scroll(2_500)]);
        r.note_buffs(3_000, &[scroll(2_500)]); // still listed a moment after its end
        r.note_buffs(4_000, &[]);
        assert_eq!(r.live(4_100).unwrap().consumables[0].up_ms, 1_500);
    }

    #[test]
    fn the_tail_after_a_damage_goal_counts_once_done() {
        let mut r = armed(Goal::Damage(200));
        r.hit(h(1_000, 100), ME);
        r.note_buffs(1_200, &[scroll(900_000)]);
        r.hit(h(1_350, 100), ME); // reaches the goal between two updates: done at 350 ms
        assert!(r.counting(), "the engine must still hand over the buffs once");
        r.note_buffs(1_400, &[scroll(900_000)]);
        assert!(!r.counting());
        let s = r.live(1_500).unwrap();
        assert_eq!((s.state, s.consumables[0].up_ms), ("done", 350));
    }

    #[test]
    fn one_name_counts_once_in_an_update() {
        let mut r = armed(Goal::Time(None));
        r.hit(h(1_000, 100), ME);
        r.note_buffs(2_000, &[scroll(900_000), OnBuff { id: 22_100_002, ..scroll(1_500) }]);
        assert_eq!(r.live(2_100).unwrap().consumables[0].up_ms, 1_000);
    }

    #[test]
    fn consumables_start_again_with_each_run() {
        let mut r = armed(Goal::Time(Some(1_000)));
        r.hit(h(1_000, 100), ME);
        r.note_buffs(1_500, &[scroll(900_000)]);
        r.arm(Arm { goal: Goal::Time(Some(1_000)), id: 43 });
        assert!(r.live(1_600).unwrap().consumables.is_empty());
    }

    const POWER: u32 = 533_460_001;
    const SUPERIOR: u32 = 533_460_004;

    #[test]
    fn hits_with_a_shard_are_counted() {
        let mut r = armed(Goal::Time(None));
        r.hit(Hit { shard: true, ..h(1_000, 100) }, ME);
        r.hit(h(1_200, 100), ME);
        r.hit(Hit { shard: true, ..tick(1_300, 10) }, ME); // a DoT tick isn't a hit of yours with a shard
        let s = r.live(1_400).unwrap();
        assert_eq!((s.shard_hits, s.q.direct), (1, 2));
    }

    #[test]
    fn shard_uses_are_counted_while_running() {
        let mut r = armed(Goal::Time(None));
        r.shard_stack(7, POWER, 30_241, 500, false); // the login inventory: the amount only
        r.shard_stack(7, POWER, 30_240, 900, true); // used 100 ms before the first hit: counts once it starts
        r.hit(h(1_000, 100), ME);
        r.shard_stack(7, POWER, 30_239, 1_300, true);
        r.shard_stack(7, POWER, 30_238, 1_600, true);
        r.shard_stack(9, SUPERIOR, 12_927, 1_700, true); // first seen in a bag change (no login read): one used
        r.shard_stack(9, SUPERIOR, 12_926, 1_800, true);
        r.shard_stack(7, POWER, 30_338, 1_900, true); // bought 100: nothing
        let s = r.live(2_000).unwrap();
        assert_eq!(s.shards, vec![ShardUse { code: POWER, used: 3 }, ShardUse { code: SUPERIOR, used: 2 }]);
    }

    #[test]
    fn uses_past_a_time_limit_arent_the_runs() {
        let mut r = armed(Goal::Time(Some(1_000)));
        r.shard_stack(7, POWER, 50, 0, false);
        r.hit(h(1_000, 100), ME);
        r.shard_stack(7, POWER, 49, 1_900, true);
        r.shard_stack(7, POWER, 48, 2_300, true); // past the limit, the run still waiting for its end
        assert_eq!(r.live(2_400).unwrap().shards, vec![ShardUse { code: POWER, used: 1 }]);
    }

    #[test]
    fn a_use_long_before_the_start_doesnt_count_and_amounts_survive_a_rearm() {
        let mut r = armed(Goal::Time(Some(1_000)));
        r.shard_stack(7, POWER, 100, 0, true);
        r.shard_stack(7, POWER, 99, 500, true); // 1.5 s before the first hit: not this run's
        r.hit(h(2_000, 100), ME);
        r.shard_stack(7, POWER, 98, 2_100, true);
        r.hit(h(3_100, 100), ME); // done
        assert_eq!(r.live(3_200).unwrap().shards, vec![ShardUse { code: POWER, used: 1 }]);
        r.arm(Arm { goal: Goal::Time(Some(1_000)), id: 43 });
        assert!(r.live(3_300).unwrap().shards.is_empty());
        r.shard_stack(7, POWER, 97, 5_900, true); // the amount was kept across the re-arm
        r.hit(h(6_000, 100), ME);
        assert_eq!(r.live(6_100).unwrap().shards, vec![ShardUse { code: POWER, used: 1 }]);
    }

    #[test]
    fn set_goal_on_an_armed_run_the_run_ends_at_the_new_limit() {
        let mut r = armed(Goal::Time(Some(120_000)));
        assert!(r.set_goal(42, Goal::Time(Some(60_000))));
        assert!(!r.set_goal(41, Goal::Time(Some(5_000))), "another run's id: ignored");
        r.hit(h(1_000, 100), ME);
        r.hit(h(61_500, 100), ME); // past 60 s: done at 60 s
        let s = r.live(61_600).unwrap();
        assert_eq!((s.state, s.elapsed_ms, s.damage), ("done", 60_000, 100));
    }

    #[test]
    fn set_goal_keeps_the_pause_guard() {
        let mut r = armed(Goal::Time(Some(1_000)));
        r.hit(h(1_000, 100), ME);
        r.hit(h(2_500, 100), ME);
        r.arm(Arm { goal: Goal::Time(Some(1_000)), id: 43 });
        r.set_goal(43, Goal::Time(Some(60_000)));
        r.hit(h(2_800, 100), ME); // still hitting: no new run
        assert_eq!(r.live(2_900).unwrap().state, "armed");
    }

    #[test]
    fn set_goal_while_running_is_ignored() {
        let mut r = armed(Goal::Time(Some(2_000)));
        r.hit(h(1_000, 100), ME);
        assert!(!r.set_goal(42, Goal::Time(Some(60_000))), "running: the page must keep the old goal for this run");
        r.hit(h(3_500, 100), ME);
        assert_eq!(r.live(3_600).unwrap().state, "done");
    }

    fn tick(ts: i64, dmg: i64) -> Hit {
        Hit { dot: true, skill: 11090000, ..h(ts, dmg) }
    }

    #[test]
    fn a_dot_tick_after_a_time_run_doesnt_start_the_next() {
        let mut r = armed(Goal::Time(Some(1_000)));
        r.hit(h(1_000, 100), ME);
        r.hit(tick(1_900, 10), ME);
        r.hit(tick(2_100, 10), ME); // past the limit: done
        assert_eq!(r.live(2_200).unwrap().state, "done");
        r.arm(Arm { goal: Goal::Time(Some(1_000)), id: 43 });
        for t in [5_000, 8_000, 11_000] {
            r.hit(tick(t, 10), ME); // the DoT goes on, 3 s apart: no run
        }
        let s = r.live(11_100).unwrap();
        assert_eq!((s.id, s.state, s.damage), (43, "armed", 0));
        r.hit(h(12_000, 100), ME); // your next direct hit starts it
        let s = r.live(12_100).unwrap();
        assert_eq!((s.state, s.start_ms, s.damage), ("running", 12_000, 100));
        r.hit(tick(12_500, 10), ME); // ticks count once it runs
        assert_eq!(r.live(12_600).unwrap().damage, 110);
    }

    #[test]
    fn a_dot_tick_doesnt_start_a_first_armed_run() {
        let mut r = armed(Goal::Time(None));
        r.hit(tick(1_000, 10), ME);
        assert_eq!(r.live(1_100).unwrap().state, "armed");
        r.hit(h(1_200, 100), ME);
        assert_eq!(r.live(1_300).unwrap().start_ms, 1_200);
    }

    #[test]
    fn the_pause_counts_direct_hits_only() {
        let mut r = armed(Goal::Time(Some(1_000)));
        r.hit(h(1_000, 100), ME);
        r.hit(h(2_500, 100), ME); // done
        r.arm(Arm { goal: Goal::Time(Some(1_000)), id: 43 });
        for t in (3_000..6_000).step_by(500) {
            r.hit(tick(t, 10), ME); // ticking all along: not a hit of yours that holds the pause
        }
        r.hit(h(6_000, 100), ME); // 3.5 s after your last direct hit, 0.5 s after a tick
        assert_eq!(r.live(6_100).unwrap().state, "running");
    }

    #[test]
    fn a_damage_run_counts_no_tick_before_its_start() {
        let mut r = armed(Goal::Damage(150));
        r.hit(tick(1_000, 100), ME); // before the start: not counted
        r.hit(h(1_200, 100), ME);
        assert_eq!(r.live(1_300).unwrap().state, "running");
        r.hit(tick(1_500, 60), ME); // a tick once it runs reaches the goal
        let s = r.live(1_600).unwrap();
        assert_eq!((s.state, s.damage), ("done", 160));
    }

    #[test]
    fn stop_with_only_ticks_keeps_nothing() {
        let mut r = armed(Goal::Time(None));
        r.hit(tick(1_000, 10), ME);
        r.stop(2_000);
        assert_eq!(r.live(2_100), None);
    }

    #[test]
    fn a_buffered_dot_tick_doesnt_start_a_run() {
        let mut r = DummyRun::default();
        r.arm(Arm { goal: Goal::Time(None), id: 42 });
        r.hit(tick(1_000, 10), ME); // the dummy not tagged yet: waits
        r.hit(h(1_500, 100), ME);
        r.set_dummies(&[DUMMY], None);
        let s = r.live(1_600).unwrap();
        assert_eq!((s.state, s.start_ms, s.damage), ("running", 1_500, 100));
    }

    #[test]
    fn a_rearm_waits_for_a_pause_in_your_hits() {
        let mut r = armed(Goal::Time(Some(1_000)));
        r.hit(h(1_000, 100), ME);
        r.hit(h(2_500, 100), ME); // past the limit: done
        assert_eq!(r.live(2_600).unwrap().state, "done");
        r.arm(Arm { goal: Goal::Time(Some(1_000)), id: 43 }); // auto-start re-arms at once
        r.hit(h(2_800, 100), ME); // still hitting: no new run
        r.hit(h(3_500, 100), ME);
        assert_eq!(r.live(3_600).unwrap().state, "armed");
        r.hit(h(3_500 + QUIET_MS + 1, 100), ME); // after a pause: the next run
        let s = r.live(6_000).unwrap();
        assert_eq!((s.id, s.state, s.start_ms), (43, "running", 3_500 + QUIET_MS + 1));
        let mut fresh = armed(Goal::Time(None)); // a first arm starts at once
        fresh.hit(h(100, 5), ME);
        assert_eq!(fresh.live(200).unwrap().state, "running");
    }

    #[test]
    fn stop_keeps_the_time_pressed_and_after_the_limit_is_done() {
        let mut r = armed(Goal::Time(None));
        r.hit(h(1_000, 100), ME);
        r.stop(1_000); // one hit, stopped at once: not 0 ms
        assert_eq!(r.live(1_100).unwrap().elapsed_ms, 1);
        let mut t = armed(Goal::Time(Some(2_000)));
        t.hit(h(1_000, 100), ME);
        t.stop(2_500);
        assert_eq!(t.live(2_600).unwrap().elapsed_ms, 1_500, "stopped = the time pressed");
        let mut late = armed(Goal::Time(Some(2_000)));
        late.hit(h(1_000, 100), ME);
        late.stop(3_200); // between the limit and the grace
        let s = late.live(3_300).unwrap();
        assert_eq!((s.state, s.elapsed_ms), ("done", 2_000));
    }

    #[test]
    fn dummies_are_forgotten_on_another_map() {
        let mut r = DummyRun::default();
        r.set_dummies(&[DUMMY], Some(1));
        r.arm(Arm { goal: Goal::Time(None), id: 1 });
        r.set_dummies(&[], Some(2)); // a map change: the old ids may be anything now
        r.hit(h(1_000, 100), ME);
        assert_eq!(r.live(1_100).unwrap().state, "armed");
        r.set_dummies(&[], None); // map not known: kept
        r.set_dummies(&[DUMMY], Some(2));
        assert_eq!(r.live(1_200).unwrap().state, "running", "the waiting hit counts once tagged on this map");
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
