//! Your skills' cooldowns (companion code), for the skill tracker overlay. From the packet recording of 2026-12-15 14:14
//! (a Templar, one cast of each skill, the cooldowns read off the tooltips):
//!
//! ```text
//! <len> 02 38 <actor varint> 00 <skill u32> <seq u8> <flags u8> … <cooldown ms varint>   a skill cast, by anyone in view
//! <len> 11 56 …                                                                          entering the world (`currencies.rs`)
//! ```
//!
//! - The cast's last field is the cooldown in ms with the player's reduction: Battlefield Banner 52,250 (tooltip 53 s),
//!   Noble Armor 104,500 ("2 min"), Taunt 21,750 (22 s), Vicious Strike 0 (no cooldown). Other players' casts carry
//!   theirs too (Rushing Smash 14,450); only yours are kept.
//! - Your entity id changes on every map load, so the casts stay across them; entering the world (login, character
//!   select) clears them.
//! - `<len> 47 38 <n u8> n × (<skill u32> <time left ms varint>)`: the game's word on how long your skill still cools down,
//!   sent when something changes it (recording of 2026-12-15 19:4x, Templar: Warding Strike cast with 21,750 ms, then
//!   after each basic attack hit 18,600 → 16,200 → … → 1,900 → 0, ready 4.2 s after the cast instead of 21.75 s).
//!   The skill comes without its specializations (12350000 for a cast of 12350140): it applies to the newest cast of
//!   that skill under any spec, whose cast time is moved so that it is ready `left` ms from now (its full cooldown kept).

use parking_lot::Mutex;
use serde::Serialize;
use std::collections::HashMap;

use crate::capture::stream_processor::read_varint;

/// Longer than any cooldown: a value past it is not one.
const MAX_CD_MS: u32 = 3_600_000;

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Cast {
    pub skill: u32,
    pub cast_ms: i64,
    pub cd_ms: u32,
}

#[derive(Default)]
struct State {
    last: HashMap<u32, Cast>,
    /// Your last cast of anything (a basic attack too), this machine's clock: "in combat" for the skill squares,
    /// whatever target the meter shows (`last_own_cast_ms`).
    last_own_cast_ms: i64,
}

static STATE: Mutex<Option<State>> = Mutex::new(None);

fn with<T>(f: impl FnOnce(&mut State) -> T) -> T {
    f(STATE.lock().get_or_insert_with(State::default))
}

/// Each skill's last cast with a cooldown, by skill id.
pub fn snapshot() -> Vec<Cast> {
    let mut v: Vec<Cast> = with(|s| s.last.values().copied().collect());
    v.sort_by_key(|c| c.skill);
    v
}

/// When you last cast anything (0 = never seen).
pub fn last_own_cast_ms() -> i64 {
    with(|s| s.last_own_cast_ms)
}

pub fn observe(frame: &[u8], me: i32, now_ms: i64) {
    with(|s| read(s, frame, me, now_ms));
}

fn read(s: &mut State, frame: &[u8], me: i32, now_ms: i64) {
    let len = read_varint(frame, 0);
    if len.length <= 0 {
        return;
    }
    let body = len.length as usize + 2;
    match frame.get(body - 2..body) {
        Some([0x11, 0x56]) => s.last.clear(),
        Some([0x47, 0x38]) => {
            for (skill, left) in parse_left(frame).unwrap_or_default() {
                let base = skill_base(skill);
                let newest = s.last.values_mut().filter(|c| skill_base(c.skill) == base).max_by_key(|c| c.cast_ms);
                if let Some(c) = newest {
                    c.cast_ms = now_ms + left as i64 - c.cd_ms as i64;
                }
            }
        }
        Some([0x02, 0x38]) if me != 0 => {
            if let Some((actor, skill, cd_ms)) = parse_cast(frame) {
                if actor == me {
                    s.last_own_cast_ms = now_ms;
                }
                if actor == me && (1..=MAX_CD_MS).contains(&cd_ms) {
                    s.last.insert(skill, Cast { skill, cast_ms: now_ms, cd_ms });
                }
            }
        }
        _ => {}
    }
}

/// A class skill's id without its specializations (`12350140` → 1235), as `skillBase` in `src/domain/skill-tracker.ts`.
pub fn skill_base(id: u32) -> u32 {
    if (11_000_000..20_000_000).contains(&id) {
        id / 10_000
    } else {
        id
    }
}

/// `<len> 47 38 <n> n × (<skill u32> <time left ms varint>)`: each skill's time left; None unless the frame ends there.
fn parse_left(frame: &[u8]) -> Option<Vec<(u32, u32)>> {
    let len = read_varint(frame, 0);
    if len.length <= 0 {
        return None;
    }
    let mut at = len.length as usize + 2;
    let n = *frame.get(at)? as usize;
    at += 1;
    let mut out = Vec::with_capacity(n);
    for _ in 0..n {
        let skill = u32::from_le_bytes(frame.get(at..at + 4)?.try_into().ok()?);
        let left = read_varint(frame, at + 4);
        if left.length <= 0 || left.value < 0 || left.value as u32 > MAX_CD_MS {
            return None;
        }
        at += 4 + left.length as usize;
        out.push((skill, left.value as u32));
    }
    (at == frame.len() && n > 0).then_some(out)
}

/// `<len> 02 38 <actor varint> 00 <skill u32> …` ending with the cooldown as a varint: (actor, skill, cooldown ms).
fn parse_cast(frame: &[u8]) -> Option<(i32, u32, u32)> {
    let len = read_varint(frame, 0);
    if len.length <= 0 {
        return None;
    }
    let body = len.length as usize + 2;
    if frame.get(body - 2..body)? != [0x02, 0x38] {
        return None;
    }
    let actor = read_varint(frame, body);
    if actor.length <= 0 {
        return None;
    }
    let at = body + actor.length as usize + 1;
    let skill = u32::from_le_bytes(frame.get(at..at + 4)?.try_into().ok()?);
    // The trailing varint: the last byte has no continuation bit, the ones before it (at most 4) have it.
    let end = frame.len();
    if end <= at + 6 || *frame.last()? & 0x80 != 0 {
        return None;
    }
    let mut start = end - 1;
    while start > at + 6 && end - start < 5 && frame[start - 1] & 0x80 != 0 {
        start -= 1;
    }
    // Every cast seen ends `… 01 <cooldown>`: anything else could merge another field's last byte into the cooldown.
    if frame[start - 1] != 0x01 {
        return None;
    }
    let cd = read_varint(frame, start);
    if cd.length <= 0 || start + cd.length as usize != end || cd.value < 0 {
        return None;
    }
    Some((actor.value, skill, cd.value as u32))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(s: &str) -> Vec<u8> {
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    }

    // The recording of 2026-12-15 14:14: you = `d3 20` (4179) until the map load, another player = `a7 17` (2983).
    const ME: i32 = 4179;
    const BANNER: &str = "1b0238d32000f8f8bd000f00d3206a760e43bb72019a9803";
    const NOBLE_ARMOR: &str = "1b0238d32000989dba001000d320172e1643bb7201b4b006";
    const TAUNT: &str = "280238d32000e8efb8001102d191020df6f84294a699c7261204c800ed0d47bb7201f6a901";
    const VICIOUS_STRIKE: &str = "260238d320006443b7000b02d191021c330f4394a699c7261204c800ed0d47bb720100";
    const OTHER_RUSHING_SMASH: &str = "270238a71700100814017002d191027ed26b4294a699c7261204c800ed0d47a85a01f270";
    const ENTER_WORLD: &str = "0b11560000000000";

    fn feed(s: &mut State, frame: &str, me: i32, at: i64) {
        read(s, &hex(frame), me, at);
    }

    #[test]
    fn reads_your_casts_cooldown() {
        let mut s = State::default();
        feed(&mut s, BANNER, ME, 10_435);
        feed(&mut s, NOBLE_ARMOR, ME, 42_896);
        feed(&mut s, TAUNT, ME, 91_300);
        let mut got: Vec<Cast> = s.last.values().copied().collect();
        got.sort_by_key(|c| c.skill);
        assert_eq!(
            got,
            vec![
                Cast { skill: 12120040, cast_ms: 91_300, cd_ms: 21_750 },
                Cast { skill: 12230040, cast_ms: 42_896, cd_ms: 104_500 },
                Cast { skill: 12450040, cast_ms: 10_435, cd_ms: 52_250 },
            ]
        );
    }

    #[test]
    fn ignores_others_and_no_cooldown() {
        let mut s = State::default();
        feed(&mut s, VICIOUS_STRIKE, ME, 6_410);
        feed(&mut s, OTHER_RUSHING_SMASH, ME, 124_330);
        feed(&mut s, BANNER, 0, 10_435); // you not known yet
        assert!(s.last.is_empty());
        assert_eq!(parse_cast(&hex(OTHER_RUSHING_SMASH)), Some((2983, 18090000, 14_450)));
        // The field before the cooldown ends in `01`: a frame where it doesn't is not read (a byte ≥ 0x80 there
        // would be taken as part of the cooldown).
        assert_eq!(parse_cast(&hex("1b0238d32000f8f8bd000f00d3206a760e43bb72819a9803")), None);
    }

    // The recording of 2026-12-15 19:4x: you = `b8 3d` (7864). Warding Strike (12350140) cast with 21,750 ms; the game's
    // time left for 12350000 after the basic attack hits that follow.
    const ME2: i32 = 7864;
    const WARDING: &str = "280238b83d00bc72bc00a1028c9401bdb82543095c9ac74baf04c87cef0d47a37a01f6a901";
    const LEFT_18600: &str = "0e4738013072bc00a89101";
    const LEFT_1900: &str = "0d4738013072bc00ec0e";
    const LEFT_0: &str = "0c4738013072bc0000";

    #[test]
    fn the_games_time_left_moves_the_cast() {
        assert_eq!(parse_left(&hex(LEFT_18600)), Some(vec![(12350000, 18_600)]));
        assert_eq!(parse_left(&hex(LEFT_0)), Some(vec![(12350000, 0)]));
        assert_eq!(parse_left(&hex("0e4738013072bc00a891")), None, "cut short");
        let mut s = State::default();
        feed(&mut s, WARDING, ME2, 2_637);
        assert_eq!(s.last[&12350140].cd_ms, 21_750);
        feed(&mut s, LEFT_18600, ME2, 3_721);
        let c = s.last[&12350140];
        assert_eq!((c.cast_ms + c.cd_ms as i64, c.cd_ms), (3_721 + 18_600, 21_750), "ready 18.6 s from now, full cooldown kept");
        feed(&mut s, LEFT_1900, ME2, 6_434);
        assert_eq!(s.last[&12350140].cast_ms + 21_750, 6_434 + 1_900);
        feed(&mut s, LEFT_0, ME2, 6_868);
        assert_eq!(s.last[&12350140].cast_ms + 21_750, 6_868, "ready now");
        // A skill never cast (the meter started during its cooldown) is not made up.
        let mut t = State::default();
        feed(&mut t, LEFT_18600, ME2, 3_721);
        assert!(t.last.is_empty());
    }

    // Recording of 2026-12-15 19:5x (you = `af 01`, 175): Punishment cast as 12092351, cut by each Pummel / Punishing
    // Strike hit, then cast again as 12092353: the last digits change between two casts without a respec.
    const PUNISHMENT_1: &str = "280238af0100bf83b8000102d19102a2722cc394a699c7261204c800ed0d47a37a01f4cb01";
    const PUNISHMENT_LEFT: &str = "0d473801907ab800dc0b";
    const PUNISHMENT_2: &str = "280238af0100c183b8003902d19102111033c394a699c7261204c800ed0d47a37a01f4cb01";

    #[test]
    fn punishment_cut_by_pummel_then_cast_under_another_id() {
        let mut s = State::default();
        feed(&mut s, PUNISHMENT_1, 175, 28_778);
        assert_eq!(s.last[&12092351].cd_ms, 26_100);
        feed(&mut s, PUNISHMENT_LEFT, 175, 36_368);
        assert_eq!(s.last[&12092351].cast_ms + 26_100, 36_368 + 1_500, "ready 37.9 s, not 54.9 s");
        feed(&mut s, PUNISHMENT_2, 175, 38_976);
        assert_eq!(skill_base(12092353), skill_base(12092351));
        assert_eq!(s.last[&12092353].cast_ms, 38_976);
    }

    /// Any cast of yours, cooldown or not, is combat for the skill squares' "in combat only" (2026-12-16 review: the
    /// fight's rows stay empty against trash mobs in boss mode).
    #[test]
    fn any_cast_of_yours_is_the_last_cast() {
        let mut s = State::default();
        assert_eq!(s.last_own_cast_ms, 0);
        feed(&mut s, WARDING, ME2, 2_637);
        assert_eq!(s.last_own_cast_ms, 2_637);
        feed(&mut s, WARDING, 99, 3_000); // someone else
        assert_eq!(s.last_own_cast_ms, 2_637);
    }

    #[test]
    fn kept_across_map_loads_cleared_on_entering_world() {
        let mut s = State::default();
        feed(&mut s, BANNER, ME, 10_435);
        feed(&mut s, NOBLE_ARMOR, 9_999, 42_896); // after a map load you have another id: not yours any more
        assert_eq!(s.last.len(), 1);
        feed(&mut s, ENTER_WORLD, ME, 50_000);
        assert!(s.last.is_empty());
    }
}
