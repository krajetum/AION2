//! Companion code: your own timed buffs as they are now, for the skill overlay's buff squares (how long a
//! buff such as Frenzy still lasts). From the abnormal records (`capture::abnormal`): added / changed on you, removed,
//! and your self record at each map load (every abnormal you have on). Only timed ones up to 3 h (a passive never
//! ends) and not the ones the game hides (`buffs::hidden`).
//!
//! Your id: the self record (`33 36`, at each map load) names you and is trusted at once: `position::me` only moves on
//! the next update, so the self record and the first adds under a new id would be lost. Before any self record, the
//! caller's `me`. The self record replaces the list.
//!
//! Times on this machine's clock: a fresh add (`2a 38`, or `2b 38` applied again) ends `length` from now; a renewal
//! (`2b 38`, the start kept) moves the kept end by the server end's change; an instance never seen (in the self record,
//! or a renewal of one from before) ends at `end - gap`, the gap = the server's start of the latest fresh add minus
//! this machine's time then (0 before one, a gap over 10 min ignored). `length_ms` only from fresh adds: a renewal's
//! length runs from the old start and grows.
//!
//! Stacks: one instance each, a stack past the limit (`abnormal::stack_limits`) pushes out the oldest with no record:
//! the count is capped, the newest kept.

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
    skill: u32,
    /// The server's end (renewals move the local end by its change).
    server_end: i64,
    /// This machine's clock.
    end_ms: i64,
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

fn take(s: &mut State, rec: Record, me: i32, now_ms: i64) {
    let me = if s.me != 0 { s.me } else { me };
    match rec {
        Record::Listed { entity, own: true, list } => {
            s.me = entity;
            s.on = list
                .iter()
                .filter(|a| timed(a))
                .map(|a| {
                    let end = a.end_ms.unwrap_or(0);
                    (a.instance, OnYou { abnormal: a.abnormal, skill: a.skill.unwrap_or(0), server_end: end, end_ms: end - s.gap, length_ms: None })
                })
                .collect();
        }
        Record::Added(a) if me != 0 && a.entity == me => put(s, a, true, now_ms),
        Record::Changed(a) if me != 0 && a.entity == me => put(s, a, false, now_ms),
        Record::Removed { entity, list } if me != 0 && entity == me => {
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
    let (end, length) = (a.end_ms.unwrap_or(0), a.length_ms.unwrap_or(0));
    let was = s.on.get(&a.instance).copied().filter(|w| w.abnormal == a.abnormal);
    let skill = a.skill.unwrap_or(0);
    let on = if added || a.restarted {
        let gap = end - length - now_ms;
        if gap.abs() <= MAX_GAP_MS {
            s.gap = gap;
        }
        OnYou { abnormal: a.abnormal, skill, server_end: end, end_ms: now_ms + length, length_ms: Some(length) }
    } else if let Some(w) = was {
        OnYou { server_end: end, end_ms: w.end_ms + (end - w.server_end), skill: if skill != 0 { skill } else { w.skill }, ..w }
    } else {
        OnYou { abnormal: a.abnormal, skill, server_end: end, end_ms: end - s.gap, length_ms: None }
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
    s.on.retain(|_, l| l.end_ms > now_ms);
    let mut by: HashMap<u32, Vec<OnYou>> = HashMap::new();
    for l in s.on.values() {
        by.entry(l.abnormal).or_default().push(*l);
    }
    let mut out: Vec<Timer> = by
        .into_iter()
        .map(|(abnormal, mut v)| {
            v.sort_by_key(|l| std::cmp::Reverse(l.end_ms));
            let limit = stack_limits().get(&abnormal).copied().unwrap_or(u32::MAX).max(1) as usize;
            let stacks = v.len().min(limit) as u32;
            let top = v[0];
            Timer { abnormal, skill: top.skill, end_ms: top.end_ms, length_ms: v.iter().find_map(|l| l.length_ms), stacks }
        })
        .collect();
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

    fn applied(entity: i32, instance: i32, abnormal: u32, length: i64, end: i64) -> Applied {
        Applied { entity, instance, abnormal, length_ms: Some(length), end_ms: Some(end), caster: entity, level: 1, skill: None, restarted: false }
    }
}
