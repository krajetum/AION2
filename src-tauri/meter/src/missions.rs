//! Duties, commands and the daily mob-Kina counter (companion code), from the player's recordings of 2026-12-02
//! (12:13 five duties accepted, two done and redeemed; 12:30 two non-Abyss commands bought, rerolled, one redeemed;
//! 12:54 the four Abyss commands bought):
//!
//! ```text
//! 1c 8d <accepted u32> <redeemed today u32> <n u8> n x (<slot u32> <id u32> <instance u64> <state u8> <rewards>) <refresh ms u64> x2
//!       the duty board: on opening it, each accept and each redeem; state 1 available, 2 accepted, 3 done, 4 redeemed
//! 11 8d <id u32> <8 bytes> <instance u32> 00 <scroll u32> <rewards>            accepted (scroll 0 = a duty, else the command's scroll)
//! 14 8d 00 00 <id u32> <8 bytes> <instance u32> <rerolls u8> <scroll u32> <rewards>   a command rerolled
//! 0f 8d 00 00 <instance u32> ...                                                redeemed
//! 84 56 01 <counter u32> <value u32> ...                                        the redeem's counter: 400100300 duties, 400100400 commands
//! 03 8c 00 06 <merchant u32> <n u8> n x (<goods u32> <count u32>)              bought at a merchant
//! a6 ff <kina u64> <ms u64>                                                     today's Kina from mobs (toward the daily cap)
//! rewards = <n u8> n x (<item u32> <amount varint> 00 <chance u32: 1e8 = 100%> 00 00 00 00)
//! ```
//!
//! A redeem gave: each currency (codes 930100000-930100999) as the bag's changes (`1b 56`) within REDEEM_BURST_MS of it
//! (12:17: +58,000 bound Kina = the list's 8,000 + a fixed 50,000, and +2,500 Abyss Points, not in any list), and each item
//! of the instance's reward list whose stack changed then, at the listed amount (a listed currency whose amount before is
//! not known too: 930100023 at 12:17). A redeem is handed on once its burst is over.
//! `a6 ff` rose with each field kill's bound Kina (8,473 -> 8,776 like the bag's +303) and never in the Abyss.
//! What is read gets the character played when it is next taken (`latest`); entering the world (`11 56`) drops the board and
//! the counter of the character before.

use std::collections::BTreeMap;

use parking_lot::Mutex;
use serde::Serialize;

use crate::capture::stream_processor::read_varint;

pub const DUTY_COUNTER: u32 = 400_100_300;
pub const COMMAND_COUNTER: u32 = 400_100_400;
/// A redeem's bag changes and counter come within this of its `0f 8d` (before or after it: both seen).
pub const REDEEM_BURST_MS: i64 = 1_000;
const MAX_KEPT: usize = 50;

/// Command scrolls (532330033 … 532360077, recordings of 12:31 and 12:54): a purchase counts once one comes in the bag.
const fn is_scroll(code: u32) -> bool {
    code >= 532_300_000 && code < 532_400_000
}

const fn is_currency(code: u32) -> bool {
    code >= 930_100_000 && code < 930_101_000
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Board {
    pub owner: Option<String>,
    pub accepted: u32,
    pub redeemed: u32,
    pub refresh_ms: i64,
    pub at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Gain {
    pub code: u32,
    pub amount: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Redeem {
    pub owner: Option<String>,
    /// "duty", "command" or "unknown".
    pub kind: &'static str,
    pub instance: u32,
    pub at_ms: i64,
    pub gains: Vec<Gain>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Purchase {
    pub owner: Option<String>,
    pub merchant: u32,
    pub goods: u32,
    pub count: u32,
    pub at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KinaCount {
    pub owner: Option<String>,
    pub amount: u64,
    /// The game's time of the count.
    pub game_ms: i64,
    pub at_ms: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Missions {
    pub board: Option<Board>,
    pub redeems: Vec<Redeem>,
    pub purchases: Vec<Purchase>,
    pub kina: Option<KinaCount>,
}

/// A redeem waiting for the end of its burst.
struct Pending {
    instance: u32,
    at_ms: i64,
}

#[derive(Default)]
struct State {
    out: Missions,
    /// instance -> (scroll code, rewards (item, amount)).
    rewards: BTreeMap<u32, (u32, Vec<(u32, u64)>)>,
    /// Currencies as last seen.
    values: BTreeMap<u32, u64>,
    /// Recent bag changes: (time, code, before if known, after).
    changes: Vec<(i64, u32, Option<u64>, u64)>,
    /// Recent redeem counters: (time, counter).
    counters: Vec<(i64, u32)>,
    pending: Vec<Pending>,
    /// Every redeem's time of the last bursts: a change or counter goes to the nearest one only (redeems a second apart).
    redeem_times: Vec<i64>,
    /// Purchases waiting for the scroll they bought to come in the bag (a refused buy gives none).
    buying: Vec<Purchase>,
    /// Entered the world (`11 56`) and the game hasn't said who you are yet (`33 36`): nothing gets an owner meanwhile,
    /// the profile is still the character before.
    waiting_self: bool,
}

static STATE: Mutex<Option<State>> = Mutex::new(None);

/// Reads one game frame (its length varint, 2-byte type, body), as the parser hands it on (not the embedded copies).
pub fn observe(frame: &[u8], now_ms: i64) {
    let mut guard = STATE.lock();
    read(guard.get_or_insert_with(State::default), frame, now_ms);
}

/// What was read, its owner the character played (`profile`) where none was set; redeems once their burst is over.
pub fn latest(profile: Option<&str>, now_ms: i64) -> Option<Missions> {
    let mut guard = STATE.lock();
    let s = guard.as_mut()?;
    settle(s, now_ms);
    if let Some(name) = profile.map(str::trim).filter(|n| !n.is_empty() && !s.waiting_self) {
        let own = |o: &mut Option<String>| {
            if o.is_none() {
                *o = Some(name.to_string());
            }
        };
        if let Some(b) = s.out.board.as_mut() {
            own(&mut b.owner);
        }
        if let Some(k) = s.out.kina.as_mut() {
            own(&mut k.owner);
        }
        s.out.redeems.iter_mut().for_each(|r| own(&mut r.owner));
        s.out.purchases.iter_mut().for_each(|p| own(&mut p.owner));
    }
    let m = &s.out;
    (m.board.is_some() || m.kina.is_some() || !m.redeems.is_empty() || !m.purchases.is_empty()).then(|| m.clone())
}

fn read(s: &mut State, frame: &[u8], now_ms: i64) {
    settle(s, now_ms); // before the changes it needs are dropped
    let len = read_varint(frame, 0);
    if len.length <= 0 {
        return;
    }
    let start = len.length as usize + 2;
    let (Some(op), Some(body)) = (frame.get(start - 2..start), frame.get(start..)) else { return };
    match op {
        [0x1c, 0x8d] => board(s, body, now_ms),
        [0x11, 0x8d] => accept(s, body, 0),
        [0x14, 0x8d] => accept(s, body, 2),
        [0x0f, 0x8d] => {
            if let Some(instance) = u32_at(body, 2) {
                s.pending.push(Pending { instance, at_ms: now_ms });
                s.redeem_times.push(now_ms);
            }
        }
        [0x84, 0x56] => {
            if let Some(c) = u32_at(body, 1).filter(|c| *c == DUTY_COUNTER || *c == COMMAND_COUNTER) {
                s.counters.push((now_ms, c));
            }
        }
        [0x1b, 0x56] => bag(s, body, now_ms),
        [0x11, 0x56] => {
            // Entering the world: the currencies as they are, and nothing of the character before.
            for (_, code, n, _) in crate::currencies::stacks(body, is_currency) {
                s.values.insert(code, n);
            }
            s.out.board = None;
            s.out.kina = None;
            s.waiting_self = true;
        }
        [0x33, 0x36] => s.waiting_self = false,
        [0x03, 0x8c] => purchase(s, body, now_ms),
        [0xa6, 0xff] => {
            if let (Some(amount), Some(game)) = (u64_at(body, 0), u64_at(body, 8)) {
                s.out.kina = Some(KinaCount { owner: None, amount, game_ms: game as i64, at_ms: now_ms });
            }
        }
        _ => {}
    }
    let old = now_ms - 2 * REDEEM_BURST_MS;
    s.changes.retain(|c| c.0 >= old);
    s.counters.retain(|c| c.0 >= old);
    s.redeem_times.retain(|t| *t >= old);
}

fn u32_at(b: &[u8], i: usize) -> Option<u32> {
    Some(u32::from_le_bytes(b.get(i..i + 4)?.try_into().ok()?))
}

fn u64_at(b: &[u8], i: usize) -> Option<u64> {
    Some(u64::from_le_bytes(b.get(i..i + 8)?.try_into().ok()?))
}

/// A reward list at `i`: the items and amounts, and where it ends.
fn rewards(b: &[u8], mut i: usize) -> Option<(Vec<(u32, u64)>, usize)> {
    let n = *b.get(i)? as usize;
    i += 1;
    let mut out = Vec::with_capacity(n);
    for _ in 0..n {
        let code = u32_at(b, i)?;
        let v = read_varint(b, i + 4);
        if v.length <= 0 {
            return None;
        }
        out.push((code, v.value as u32 as u64));
        i += 4 + v.length as usize + 1 + 4 + 4;
    }
    Some((out, i))
}

fn board(s: &mut State, b: &[u8], now_ms: i64) {
    let (Some(accepted), Some(redeemed), Some(&n)) = (u32_at(b, 0), u32_at(b, 4), b.get(8)) else { return };
    let mut i = 9;
    for _ in 0..n {
        let (Some(instance), Some(_state)) = (u32_at(b, i + 8), b.get(i + 16)) else { return };
        let Some((list, end)) = rewards(b, i + 17) else { return };
        if instance != 0 {
            s.rewards.entry(instance).or_insert((0, Vec::new())).1 = list;
        }
        i = end;
    }
    let Some(refresh) = u64_at(b, i) else { return };
    s.out.board = Some(Board { owner: None, accepted, redeemed, refresh_ms: refresh as i64, at_ms: now_ms });
}

/// `11 8d` (skip 0) or `14 8d` (skip 2, a reroll: one more byte, the rerolls, before the scroll).
fn accept(s: &mut State, b: &[u8], skip: usize) {
    let at = skip + 12;
    let Some(instance) = u32_at(b, at) else { return };
    let Some(scroll) = u32_at(b, at + 5) else { return };
    let Some((list, _)) = rewards(b, at + 9) else { return };
    s.rewards.insert(instance, (scroll, list));
}

fn bag(s: &mut State, b: &[u8], now_ms: i64) {
    let rewarded: Vec<u32> = s.rewards.values().flat_map(|(_, l)| l.iter().map(|r| r.0)).collect();
    for (_, code, n, _) in crate::currencies::stacks(b, |c| is_currency(c) || is_scroll(c) || rewarded.contains(&c)) {
        let before = if is_currency(code) { s.values.insert(code, n) } else { None };
        s.changes.push((now_ms, code, before, n));
    }
}

fn purchase(s: &mut State, b: &[u8], now_ms: i64) {
    let (Some(merchant), Some(&n)) = (u32_at(b, 2), b.get(6)) else { return };
    for k in 0..n as usize {
        let (Some(goods), Some(count)) = (u32_at(b, 7 + 8 * k), u32_at(b, 11 + 8 * k)) else { return };
        s.buying.push(Purchase { owner: None, merchant, goods, count, at_ms: now_ms });
    }
}

fn push<T>(list: &mut Vec<T>, x: T) {
    if list.len() >= MAX_KEPT {
        list.remove(0);
    }
    list.push(x);
}

/// Redeems whose burst is over: what they gave and whose they were.
fn settle(s: &mut State, now_ms: i64) {
    // Purchases: those whose burst brought a scroll in the bag; the rest were not bought.
    let (ready, wait): (Vec<Purchase>, Vec<Purchase>) = std::mem::take(&mut s.buying).into_iter().partition(|p| now_ms - p.at_ms > REDEEM_BURST_MS);
    s.buying = wait;
    for p in ready {
        if s.changes.iter().any(|c| is_scroll(c.1) && (c.0 - p.at_ms).abs() <= REDEEM_BURST_MS) {
            push(&mut s.out.purchases, p);
        }
    }
    let done: Vec<Pending> = {
        let (done, wait) = std::mem::take(&mut s.pending).into_iter().partition(|p| now_ms - p.at_ms > REDEEM_BURST_MS);
        s.pending = wait;
        done
    };
    for p in done {
        // Within the burst, and nearer to this redeem than to any other (a tie goes to the first).
        let times = s.redeem_times.clone();
        let near = |t: i64| {
            let d = (t - p.at_ms).abs();
            d <= REDEEM_BURST_MS && times.iter().all(|&o| o == p.at_ms || (t - o).abs() > d || ((t - o).abs() == d && o > p.at_ms))
        };
        let (scroll, list) = s.rewards.get(&p.instance).cloned().unwrap_or_default();
        let kind = match s.counters.iter().rev().find(|c| near(c.0)).map(|c| c.1) {
            Some(DUTY_COUNTER) => "duty",
            Some(_) => "command",
            None if s.rewards.contains_key(&p.instance) => if scroll == 0 { "duty" } else { "command" },
            None => "unknown",
        };
        let mut gains: Vec<Gain> = Vec::new();
        for &(t, code, before, after) in &s.changes {
            if !near(t) {
                continue;
            }
            if is_currency(code) && before.is_some() {
                if let Some(b) = before.filter(|b| after > *b) {
                    match gains.iter_mut().find(|g| g.code == code) {
                        Some(g) => g.amount += after - b,
                        None => gains.push(Gain { code, amount: after - b }),
                    }
                }
            } else if let Some(&(_, amount)) = list.iter().find(|r| r.0 == code) {
                if after > 0 && !gains.iter().any(|g| g.code == code) {
                    gains.push(Gain { code, amount });
                }
            }
        }
        push(&mut s.out.redeems, Redeem { owner: None, kind, instance: p.instance, at_ms: p.at_ms, gains });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FRAMES: &str = include_str!("missions_frames.hex");

    fn hex(s: &str) -> Vec<u8> {
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    }

    /// Feeds one recording's frames (d, c or a) up to `until` ms.
    fn feed(s: &mut State, rec: &str, until: i64) {
        feed_from(s, rec, i64::MIN, until)
    }

    fn feed_from(s: &mut State, rec: &str, from: i64, until: i64) {
        for l in FRAMES.lines().filter(|l| !l.starts_with('#')) {
            let p: Vec<&str> = l.split(' ').collect();
            let t: i64 = p[1].parse().unwrap();
            if p[0] == rec && t > from && t <= until {
                read(s, &hex(p[2]), t);
            }
        }
    }

    #[test]
    fn the_boards_counts_and_refresh() {
        let mut s = State::default();
        feed(&mut s, "d", 111_700);
        let b = s.out.board.clone().unwrap();
        assert_eq!((b.accepted, b.redeemed), (5, 0));
        assert_eq!(b.refresh_ms, 1_796_281_200_000, "2026-12-03 07:00 UTC (08:00 in Berlin)");
        feed_from(&mut s, "d", 111_700, 286_700);
        assert_eq!(s.out.board.as_ref().unwrap().redeemed, 2);
    }

    #[test]
    fn a_duty_redeem_gives_currencies_and_listed_items() {
        let mut s = State::default();
        feed(&mut s, "d", 285_000);
        settle(&mut s, 284_216 + REDEEM_BURST_MS); // the first one's burst is not over yet
        assert!(s.out.redeems.is_empty());
        feed_from(&mut s, "d", 285_000, 286_700);
        settle(&mut s, 290_000);
        let r: Vec<_> = s.out.redeems.iter().map(|r| (r.kind, r.instance, r.gains.clone())).collect();
        assert_eq!(r[0].0, "duty");
        assert_eq!(r[0].1, 429);
        // 789,382 -> 847,382: the list's 8,000 and a fixed 50,000; its listed item; AP's amount before unknown: left out.
        assert!(r[0].2.contains(&Gain { code: 930_100_001, amount: 58_000 }));
        assert!(r[0].2.contains(&Gain { code: 503_700_033, amount: 1 }));
        assert!(!r[0].2.iter().any(|g| g.code == 930_100_003));
        // The second: AP 3,775 -> 6,275 (a fixed reward), 930100023 +1,000 (listed, never seen before), bound Kina +50,000, its item.
        assert_eq!(r[1].1, 433);
        for g in [(930_100_003, 2_500), (930_100_023, 1_000), (930_100_001, 50_000), (503_700_036, 1)] {
            assert!(r[1].2.contains(&Gain { code: g.0, amount: g.1 }), "{g:?} in {:?}", r[1].2);
        }
    }

    #[test]
    fn a_command_is_told_by_its_counter() {
        let mut s = State::default();
        feed(&mut s, "c", 160_000);
        settle(&mut s, 160_000);
        assert_eq!(s.out.redeems.iter().map(|r| (r.kind, r.instance)).collect::<Vec<_>>(), [("command", 435)]);
        assert_eq!(s.rewards.get(&434).map(|r| r.0), Some(532_360_075), "the scroll the command was accepted with");
    }

    #[test]
    fn merchant_purchases() {
        let mut s = State::default();
        feed(&mut s, "c", 20_000);
        feed(&mut s, "a", 40_000);
        settle(&mut s, 40_000);
        let p: Vec<_> = s.out.purchases.iter().map(|p| (p.merchant, p.goods, p.count)).collect();
        assert_eq!(p, [(26_771, 0x0de3_99fd, 2), (19_321, 0x0e4e_69bd, 1), (19_321, 0x0e4e_69be, 1), (19_321, 0x0e4e_69bf, 1), (19_321, 0x0e4e_69c0, 1)]);
    }

    #[test]
    fn a_purchase_without_its_scroll_in_the_bag_is_not_counted() {
        let mut s = State::default();
        read(&mut s, &hex("15038c00069368000001fd99e30d02000000"), 1_000); // the 12:31 purchase, no bag change after it
        settle(&mut s, 5_000);
        assert!(s.out.purchases.is_empty());
    }

    #[test]
    fn two_redeems_a_moment_apart_keep_their_own_gains() {
        let mut s = State::default();
        // The 12:17 burst twice, 400 ms apart: each redeem gets the bag change nearest to it.
        read(&mut s, &hex("2f1b56010100d1a8030000110000213370378a0b0c000000000000010100000000000000000000000000000b0000"), 0); // bound Kina 789,386: known
        read(&mut s, &hex("150f8d0000ad010000020000000001000000"), 10_000);
        read(&mut s, &hex("2f1b56010100d1a803000011000021337037dace0c000000000000010100000000000000000000000000000b0000"), 10_050); // +50,000
        read(&mut s, &hex("150f8d0000b1010000020000000001000000"), 10_400);
        read(&mut s, &hex("2f1b56010100d1a8030000110000213370372a920d000000000000010100000000000000000000000000000b0000"), 10_450); // +50,000
        settle(&mut s, 20_000);
        let g: Vec<_> = s.out.redeems.iter().map(|r| (r.instance, r.gains.iter().map(|g| g.amount).sum::<u64>())).collect();
        assert_eq!(g, [(429, 50_000), (433, 50_000)]);
    }

    #[test]
    fn the_daily_kina_counter() {
        let mut s = State::default();
        feed(&mut s, "c", 98_000);
        assert_eq!(s.out.kina.as_ref().map(|k| k.amount), Some(8_776));
        read(&mut s, &hex("0c115600"), 99_000); // entering the world: not this character's any more
        assert!(s.out.kina.is_none() && s.out.board.is_none());
    }

    #[test]
    fn owners_are_the_character_played_when_taken() {
        let mut guard = STATE.lock();
        *guard = Some(State::default());
        feed(guard.as_mut().unwrap(), "c", 98_000);
        drop(guard);
        assert_eq!(latest(Some("Main"), 99_000).unwrap().kina.unwrap().owner.as_deref(), Some("Main"));
        assert_eq!(latest(Some("Alt"), 99_100).unwrap().kina.unwrap().owner.as_deref(), Some("Main"), "kept once set");
        // Nothing gets an owner between entering the world and the self record: the profile is still the one before.
        *STATE.lock() = Some(State::default());
        read(STATE.lock().as_mut().unwrap(), &hex("0c115600"), 1);
        feed(STATE.lock().as_mut().unwrap(), "c", 98_000);
        assert_eq!(latest(Some("Before"), 99_000).unwrap().kina.unwrap().owner, None);
        read(STATE.lock().as_mut().unwrap(), &hex("063336000000"), 99_100);
        assert_eq!(latest(Some("After"), 99_200).unwrap().kina.unwrap().owner.as_deref(), Some("After"));
        *STATE.lock() = None;
    }
}
