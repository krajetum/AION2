//! Companion code: your own timed buffs as they are now, for the skill overlay's buff squares (how long a
//! buff such as Frenzy still lasts). From the abnormal records (`capture::abnormal`): added / changed on you, removed,
//! and your self record at each map load (every abnormal you have on). Only timed ones up to 3 h (a passive never
//! ends) and not the ones the game hides (`buffs::hidden`).
//!
//! Your id: the self record (`33 36`, at each map load) names you and is trusted at once: `position::me` only moves on
//! the next update, so the self record and the first adds under a new id would be lost. The caller's `me` counts too
//! (a self record lost in the capture). The self record replaces the list (instances already seen keep their exact end).
//!
//! Times on this machine's clock: a fresh add (`2a 38`, or `2b 38` applied again) ends `length` from now; a renewal
//! (`2b 38`, the start kept) moves the kept end by the server end's change; an instance never seen (in the self record,
//! or a renewal of one from before) ends at `end - gap` with the gap as of each snapshot, the gap = the server's start of
//! the latest fresh add minus this machine's time then (0 before one, a gap over 10 min ignored). `length_ms` only from fresh adds: a renewal's
//! length runs from the old start and grows.
//!
//! Stacks: one instance each, a stack past the limit (`abnormal::stack_limits`) pushes out the oldest with no record:
//! the count is capped, the newest kept, the pushed-out ones dropped. The applying skill (it names an unnamed buff) is
//! remembered per buff: the skill flag is optional, and a buff must keep one name (the app keys buffs by name).

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use crate::capture::abnormal::{self, Applied, Record};

/// Longer than this: not a buff worth a timer (a 2 h elixir is kept, a 73-day title is not).
const LONGEST_MS: i64 = 3 * 3_600_000;
/// A server-vs-local gap above this is a bad reading, not a clock.
const MAX_GAP_MS: i64 = 10 * 60_000;

#[derive(Debug, Clone, Copy, PartialEq)]
struct OnYou {
    abnormal: u32,
    /// The server's end (renewals move the local end by its change).
    server_end: i64,
    /// This machine's clock, when known from a fresh add (else `server_end - gap` at snapshot, with the latest gap).
    exact_end: Option<i64>,
    /// From a fresh add only.
    length_ms: Option<i64>,
}

#[derive(Default)]
struct State {
    /// From the self record; 0 = none yet (the caller's `me` then).
    me: i32,
    on: HashMap<i32, OnYou>,
    /// Server start minus local time, from the latest fresh add.
    gap: i64,
    /// The skill that applied each buff, when a record named it (the skill flag is optional): its name stays one.
    skill_of: HashMap<u32, u32>,
}

impl OnYou {
    fn end(&self, gap: i64) -> i64 {
        self.exact_end.unwrap_or(self.server_end - gap)
    }
}

static STATE: Mutex<Option<State>> = Mutex::new(None);

/// A buff on you now (`snapshot`), on this machine's clock.
#[derive(Debug, Clone, PartialEq)]
pub struct Timer {
    pub abnormal: u32,
    /// The skill that applied it (0 = not named).
    pub skill: u32,
    pub end_ms: i64,
    /// Its full length when known (seen added).
    pub length_ms: Option<i64>,
    pub stacks: u32,
}

fn stack_limits() -> &'static HashMap<u32, u32> {
    static L: OnceLock<HashMap<u32, u32>> = OnceLock::new();
    L.get_or_init(|| abnormal::stack_limits(include_str!("../data/abnormals.json")))
}

fn timed(a: &Applied) -> bool {
    matches!((a.end_ms, a.length_ms), (Some(_), Some(l)) if l > 0 && l <= LONGEST_MS) && !crate::buffs::hidden(a.abnormal)
}

fn learn_skill(s: &mut State, a: &Applied) {
    if let Some(k) = a.skill.filter(|&k| k != 0) {
        s.skill_of.insert(a.abnormal, k);
    }
}

fn take(s: &mut State, rec: Record, me: i32, now_ms: i64) {
    // Yours: the self record's id or the caller's (one self record lost in the capture must not hide every later one).
    let mine = |s: &State, e: i32| e != 0 && (e == s.me || e == me);
    match rec {
        Record::Listed { entity, own: true, list } => {
            s.me = entity;
            let mut on = HashMap::new();
            for a in list.iter().filter(|a| timed(a)) {
                learn_skill(s, a);
                let end = a.end_ms.unwrap_or(0);
                // The same instance already seen added: its exact end (moved by the server end's change) and length stay.
                let was = s.on.get(&a.instance).filter(|w| w.abnormal == a.abnormal).copied();
                let item = match was {
                    Some(w) => OnYou { server_end: end, exact_end: w.exact_end.map(|e| e + (end - w.server_end)), ..w },
                    None => OnYou { abnormal: a.abnormal, server_end: end, exact_end: None, length_ms: None },
                };
                on.insert(a.instance, item);
            }
            s.on = on;
        }
        Record::Added(a) if mine(s, a.entity) => put(s, a, true, now_ms),
        Record::Changed(a) if mine(s, a.entity) => put(s, a, false, now_ms),
        Record::Removed { entity, list } if mine(s, entity) => {
            for r in list {
                s.on.remove(&r.instance);
            }
        }
        _ => {}
    }
}

/// An add (`added`) or change on you.
fn put(s: &mut State, a: Applied, added: bool, now_ms: i64) {
    if !timed(&a) {
        s.on.remove(&a.instance);
        return;
    }
    learn_skill(s, &a);
    let (end, length) = (a.end_ms.unwrap_or(0), a.length_ms.unwrap_or(0));
    let was = s.on.get(&a.instance).copied().filter(|w| w.abnormal == a.abnormal);
    let on = if added || a.restarted {
        let gap = end - length - now_ms;
        if gap.abs() <= MAX_GAP_MS {
            s.gap = gap;
        }
        OnYou { abnormal: a.abnormal, server_end: end, exact_end: Some(now_ms + length), length_ms: Some(length) }
    } else if let Some(w) = was {
        OnYou { server_end: end, exact_end: w.exact_end.map(|e| e + (end - w.server_end)), ..w }
    } else {
        OnYou { abnormal: a.abnormal, server_end: end, exact_end: None, length_ms: None }
    };
    s.on.insert(a.instance, on);
}

fn observe_in(s: &mut State, frame: &[u8], me: i32, now_ms: i64) {
    if let Some(rec) = abnormal::parse(frame) {
        take(s, rec, me, now_ms);
    }
}

/// One frame of the game connection; `me` = your entity id as the engine knows it (0 = not known yet).
pub fn observe(frame: &[u8], me: i32, now_ms: i64) {
    let mut g = STATE.lock().unwrap_or_else(|e| e.into_inner());
    observe_in(g.get_or_insert_with(State::default), frame, me, now_ms);
}

fn snapshot_in(s: &mut State, now_ms: i64) -> Vec<Timer> {
    let gap = s.gap;
    s.on.retain(|_, l| l.end(gap) > now_ms);
    let mut by: HashMap<u32, Vec<(i32, OnYou)>> = HashMap::new();
    for (&i, l) in &s.on {
        by.entry(l.abnormal).or_default().push((i, *l));
    }
    let mut out = Vec::new();
    for (abnormal, mut v) in by {
        v.sort_by_key(|(_, l)| std::cmp::Reverse(l.end(gap)));
        // Past the game's limit the oldest stacks were pushed out with no record: dropped here.
        let limit = stack_limits().get(&abnormal).copied().or_else(|| crate::buffs::our_stack_limit(abnormal)).unwrap_or(u32::MAX).max(1) as usize;
        for (i, _) in v.iter().skip(limit) {
            s.on.remove(i);
        }
        v.truncate(limit);
        let top = v[0].1;
        out.push(Timer {
            abnormal,
            skill: s.skill_of.get(&abnormal).copied().unwrap_or(0),
            end_ms: top.end(gap),
            length_ms: v.iter().find_map(|(_, l)| l.length_ms),
            stacks: v.len() as u32,
        });
    }
    out.sort_by_key(|b| b.abnormal);
    out
}

/// Your timed buffs on now (ended ones dropped), one per abnormal.
pub fn snapshot(now_ms: i64) -> Vec<Timer> {
    let mut g = STATE.lock().unwrap_or_else(|e| e.into_inner());
    g.as_mut().map(|s| snapshot_in(s, now_ms)).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(s: &str) -> Vec<u8> {
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    }

    /// Builds an add record on `entity` (one-byte varint ids under 128) the way `capture::abnormal` reads it.
    fn add(op: u8, entity: u8, instance: u8, abnormal: u32, length: i64, end: i64, restarted: bool) -> Vec<u8> {
        let mut b = vec![op, 0x38, entity];
        if op == 0x2a {
            b.push(0x01);
        }
        b.extend([0x10, instance]);
        b.extend(abnormal.to_le_bytes());
        b.extend(length.to_le_bytes());
        b.extend(end.to_le_bytes());
        b.extend([entity, 0x01]); // caster, level
        b.push(if restarted { 2 } else { 0 });
        b.extend([0u8; 12]);
        let mut f = vec![(b.len() + 4) as u8];
        f.extend(b);
        f
    }

    #[test]
    fn a_buff_on_you_counts_down_and_ends() {
        let mut s = State::default();
        let me = 5;
        // Added at local 1,000 with the server 300 ms ahead: 10 s long, ends at server 11,300.
        let f = add(0x2a, me as u8, 1, 12_345_678, 10_000, 11_300, false);
        assert!(matches!(abnormal::parse(&f), Some(Record::Added(_))), "the test frame reads as an add");
        observe_in(&mut s, &f, me, 1_000);
        assert_eq!(s.gap, 300);
        let got = snapshot_in(&mut s, 4_000);
        assert_eq!(got.len(), 1);
        assert_eq!((got[0].abnormal, got[0].length_ms, got[0].end_ms, got[0].stacks), (12_345_678, Some(10_000), 11_000, 1));
        assert!(snapshot_in(&mut s, 11_000).is_empty(), "over at its end");
        // Someone else's buff is not yours.
        observe_in(&mut s, &add(0x2a, 9, 1, 777, 5_000, 6_000, false), me, 11_000);
        assert!(snapshot_in(&mut s, 12_000).is_empty());
    }

    #[test]
    fn removed_and_passives() {
        let mut s = State::default();
        let me = 5;
        observe_in(&mut s, &add(0x2a, 5, 1, 1_000_001, 10_000, 10_000, false), me, 0);
        observe_in(&mut s, &add(0x2a, 5, 2, 1_000_002, -1, 4_102_412_400_000, false), me, 0);
        assert_eq!(snapshot_in(&mut s, 1).len(), 1, "a passive has no timer");
        observe_in(&mut s, &hex("082c380501000101"), me, 2); // instance 1 removed (reason 1)
        assert!(snapshot_in(&mut s, 3).is_empty());
    }

    #[test]
    fn stacks_show_once_with_the_latest_end() {
        let mut s = State::default();
        observe_in(&mut s, &add(0x2a, 5, 1, 42, 8_000, 8_000, false), 5, 0);
        observe_in(&mut s, &add(0x2a, 5, 2, 42, 8_000, 10_000, false), 5, 2_000);
        let got = snapshot_in(&mut s, 3_000);
        assert_eq!((got.len(), got[0].end_ms, got[0].stacks), (1, 10_000, 2));
        // A renewed instance (changed, not restarted) moves its end.
        observe_in(&mut s, &add(0x2b, 5, 1, 42, 12_000, 12_000, false), 5, 4_000);
        assert_eq!(snapshot_in(&mut s, 5_000)[0].end_ms, 12_000);
    }

    /// The self record (a map load) names you: trusted at once, though the caller's `me` is still the old id.
    #[test]
    fn the_self_record_lists_what_is_on() {
        let mut s = State::default();
        observe_in(&mut s, &add(0x2a, 5, 1, 42, 8_000, 8_000, false), 5, 0);
        // New id 6, caller still says 5: the self record's list and later adds on 6 are yours.
        let listed = Record::Listed { entity: 6, own: true, list: vec![applied(6, 3, 77, 9_000, 9_000)] };
        take(&mut s, listed, 5, 1_000);
        observe_in(&mut s, &add(0x2a, 6, 4, 88, 5_000, 6_000, false), 5, 1_000);
        let got: Vec<u32> = snapshot_in(&mut s, 1_500).iter().map(|b| b.abnormal).collect();
        assert_eq!(got, vec![77, 88]);
    }

    /// A renewal of a buff the meter never saw added (it started before) doesn't move the clock gap; a hidden or
    /// over-3 h one is no timer.
    #[test]
    fn renewals_keep_the_gap_and_long_or_hidden_ones_are_left_out() {
        let mut s = State::default();
        observe_in(&mut s, &add(0x2a, 5, 1, 42, 10_000, 10_000, false), 5, 0); // gap 0
        observe_in(&mut s, &add(0x2b, 5, 9, 43, 60_000, 65_000, false), 5, 5_000); // started 55 s before
        assert_eq!(s.gap, 0);
        assert_eq!(snapshot_in(&mut s, 6_000).iter().find(|b| b.abnormal == 43).map(|b| b.end_ms), Some(65_000));
        observe_in(&mut s, &add(0x2a, 5, 2, 44, 4 * 3_600_000, 4 * 3_600_000, false), 5, 0);
        assert!(snapshot_in(&mut s, 6_000).iter().all(|b| b.abnormal != 44));
    }

    /// 2026-12-15 19:5x, you = 175 (`af 01`): Executor (120900001, 20 s) added by Punishment, then applied again.
    #[test]
    fn executor_from_the_recording() {
        let mut s = State::default();
        observe_in(&mut s, &hex("332a38af01011344a1c93407204e000000000000cfd10f7ba2010000af0101bf83b80000fd4099c76a0b04c800ed0d47"), 175, 28_779);
        let got = snapshot_in(&mut s, 30_000);
        assert_eq!((got.len(), got[0].abnormal, got[0].end_ms, got[0].length_ms), (1, 120_900_001, 48_779, Some(20_000)));
        observe_in(&mut s, &hex("322b38af011344a1c93407204e000000000000a8f90f7ba2010000af0101c183b800020fbd98c73d1004c800e60d47"), 175, 38_976);
        assert_eq!(snapshot_in(&mut s, 39_000)[0].end_ms, 58_976, "applied again: 20 s from now");
    }

    /// Abnormal 251 stacks at most 2 (`abnormals.json`): a third instance pushed one out with no record.
    #[test]
    fn stacks_are_capped_by_the_games_limit() {
        let mut s = State::default();
        for i in 1..=3u8 {
            observe_in(&mut s, &add(0x2a, 5, i, 251, 10_000, 10_000 + i as i64, false), 5, i as i64);
        }
        let got = snapshot_in(&mut s, 100);
        assert_eq!((got[0].stacks, got[0].end_ms), (2, 10_003));
    }

    /// Review: a missed self record must not blind the meter: the caller's id still counts.
    #[test]
    fn the_callers_id_still_counts_after_a_self_record() {
        let mut s = State::default();
        take(&mut s, Record::Listed { entity: 6, own: true, list: vec![] }, 6, 0);
        observe_in(&mut s, &add(0x2a, 7, 1, 42, 5_000, 5_000, false), 7, 0); // new id, its self record missed
        assert_eq!(snapshot_in(&mut s, 1).len(), 1);
    }

    /// Review: an end known only from the server's clock follows the gap measured later; an exact one survives a self record.
    #[test]
    fn server_only_ends_follow_the_latest_gap_and_exact_ones_stay() {
        let mut s = State::default();
        take(&mut s, Record::Listed { entity: 5, own: true, list: vec![applied(5, 1, 77, 60_000, 50_000)] }, 5, 0);
        assert_eq!(snapshot_in(&mut s, 0)[0].end_ms, 50_000, "gap 0 before any add");
        observe_in(&mut s, &add(0x2a, 5, 2, 88, 10_000, 12_000, false), 5, 1_000); // gap 1,000
        let ends: Vec<i64> = snapshot_in(&mut s, 1_000).iter().map(|b| b.end_ms).collect();
        assert_eq!(ends, vec![49_000, 11_000]);
        take(&mut s, Record::Listed { entity: 5, own: true, list: vec![applied(5, 2, 88, 10_000, 12_000)] }, 5, 2_000);
        let b = snapshot_in(&mut s, 2_000);
        assert_eq!((b[0].end_ms, b[0].length_ms), (11_000, Some(10_000)), "the exact end and length kept");
    }

    /// Review: stacks pushed out by the limit are dropped, so a cleanse of the newer ones leaves none.
    #[test]
    fn pushed_out_stacks_are_dropped() {
        let mut s = State::default();
        for i in 1..=3u8 {
            observe_in(&mut s, &add(0x2a, 5, i, 251, 10_000, 10_000 + i as i64, false), 5, i as i64);
        }
        snapshot_in(&mut s, 100);
        observe_in(&mut s, &hex("0b2c380502000201000301"), 5, 200); // instances 2 and 3 removed
        assert!(snapshot_in(&mut s, 300).is_empty());
    }

    /// Review: a buff's applying skill is remembered, so a record without it keeps the same name.
    #[test]
    fn the_skill_of_a_buff_is_remembered() {
        let mut s = State::default();
        let mut a = applied(5, 1, 99, 10_000, 10_000);
        a.skill = Some(12_090_000);
        take(&mut s, Record::Added(a), 5, 0);
        take(&mut s, Record::Listed { entity: 5, own: true, list: vec![applied(5, 1, 99, 10_000, 10_000)] }, 5, 1);
        assert_eq!(snapshot_in(&mut s, 2)[0].skill, 12_090_000);
    }

    fn applied(entity: i32, instance: i32, abnormal: u32, length: i64, end: i64) -> Applied {
        Applied { entity, instance, abnormal, length_ms: Some(length), end_ms: Some(end), caster: entity, level: 1, skill: None, restarted: false }
    }

    /// The recording of 2026-12-29 (a Templar's Judgment): each hit adds an instance of abnormal 122400301 (3 s) and renews
    /// the others to 3 s after it; four held at 6.6 s, all ending together. Named by us (not in the game's table), max 4.
    #[test]
    fn judgment_damage_stacks_from_the_recording() {
        const FRAMES: &[(i64, &str)] = &[
            (3490, "342a38a63501138d012dae4b07b80b0000000000003595d0c2a2010000a63501fad1ba00001c1f9ac78cba04c800ed0d47"),
            (4030, "332b38a635138d012dae4b07100e0000000000008d97d0c2a2010000a63501fad1ba00001c1f9ac78cba04c800ed0d47"),
            (4030, "342a38a635011391012dae4b07b80b0000000000008d97d0c2a2010000a63501fad1ba00001c1f9ac78cba04c800ed0d47"),
            (5114, "332b38a635138d012dae4b075c12000000000000d99bd0c2a2010000a63501fad1ba00001c1f9ac78cba04c800ed0d47"),
            (5114, "332b38a6351391012dae4b070410000000000000d99bd0c2a2010000a63501fad1ba00001c1f9ac78cba04c800ed0d47"),
            (5114, "342a38a635011396012dae4b07b80b000000000000d99bd0c2a2010000a63501fad1ba00001c1f9ac78cba04c800ed0d47"),
            (6626, "332b38a635138d012dae4b073818000000000000b5a1d0c2a2010000a63501fad1ba00001c1f9ac78cba04c800ed0d47"),
            (6626, "332b38a6351391012dae4b07e015000000000000b5a1d0c2a2010000a63501fad1ba00001c1f9ac78cba04c800ed0d47"),
            (6627, "332b38a6351396012dae4b079411000000000000b5a1d0c2a2010000a63501fad1ba00001c1f9ac78cba04c800ed0d47"),
            (6627, "342a38a63501139a012dae4b07b80b000000000000b5a1d0c2a2010000a63501fad1ba00001c1f9ac78cba04c800ed0d47"),
        ];
        let mut s = State::default();
        for &(ms, h) in FRAMES {
            observe_in(&mut s, &hex(h), 6822, ms);
        }
        let got = snapshot_in(&mut s, 6_627);
        let j = got.iter().find(|t| t.abnormal == 122_400_301).expect("the stacks");
        assert_eq!(j.stacks, 4);
        assert!((j.end_ms - 6_627 - 3_000).abs() < 100, "3 s after the last hit: {}", j.end_ms);
        assert_eq!(crate::buffs::buff_name(j.abnormal, j.skill), "Judgment Damage Stacks");
        assert_eq!(crate::buffs::our_stack_limit(122_400_301), Some(4));
    }
}
