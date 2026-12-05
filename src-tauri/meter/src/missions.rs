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
//! 8f 56 <goods u32> <bought this week u32> <reset ms u64>                       a Wind Breeze purchase: the week's total
//! 8e 56 00 00 <n u8> n x (<goods u32> <bought this week u32> <reset ms u64>)    the Wind Breeze shop opened
//! 07 8c 00 00 <merchant u32> <n u8> n x (<goods u32> <bought u32>) <ms u64>     a merchant opened: only the goods bought this week
//! 09 8c 00 06 <merchant u32> <n u8> n x (<goods u32> <count u32>)               bought at that merchant (Abyss 990001, Nightmare 990003)
//! 0c 61 00 <mask u8> <content u32> [&1: ms left u64] [&4: base varint] [&8: bonus varint] <u8>   attempts left (sent on a change):
//!       1 Shugo Festival keys, 4 Nightmare, 13 Chaotic Outer Reshanta (time), 101 Daily Dungeon, 80000001 Ascension Trial
//! 8b 8d 00 00 01 <recipe u32> .. <u32 at 33> <u32 at 37>                       a Morph craft's result: the recipe's weekly total
//!       (Morph Odyle 32070001 at 33, per server; 32070002 at 37, per character; recordings of 18:4x, 1 -> 2 each)
//! 2e 92 <event u32> <len u8> <name> ...                                         an instanced run (or its sub-event) started
//! 2d 92 <event u32> <state u8> ...                                              its state: 2 running, 3 ended
//! 84 56 <n u8> n x (<counter u32> <value u32> <ms u64> <steps redeemed u8>)       counters: the redeems' above, season missions
//! 83 56 <n varint> n x (the same 17 bytes) ...                                  every counter, at login (just before `11 56`)
//! 86 56 00 00 <mission u32> 01                                                  a season mission's step redeemed
//! 8a 56 00 00 04 <tab u32> 00 01 <tab u32> 00 <n u8> n x (<mission u32> <steps u8>)  "Collect All Rewards" on a tab
//!       (tab 24020<T+1>11; steps = the card's steps redeemed now, the whole count; recordings of 2026-12-03 21:19 and 21:40)
//! rewards = <n u8> n x (<item u32> <amount varint> 00 <chance u32: 1e8 = 100%> 00 00 00 00)
//! ```
//!
//! A redeem gave: each currency (codes 930100000-930100999) as the bag's changes (`1b 56`) within REDEEM_BURST_MS of it
//! (12:17: +58,000 bound Kina = the list's 8,000 + a fixed 50,000, and +2,500 Abyss Points, not in any list), and each item
//! of the instance's reward list whose stack changed then, at the listed amount (a listed currency whose amount before is
//! not known too: 930100023 at 12:17). A redeem is handed on once its burst is over.
//! `a6 ff` rose with each field kill's bound Kina (8,473 -> 8,776 like the bag's +303) and never in the Abyss.
//! Season missions (recordings 13:55-16:06): the counters of ids `24 T C 1NN 00` (`is_season_id`, the cards) and this week's
//! trophies (220000100), each with its game time; a redeem adds a step after its burst unless the game's counter for it came then.
//! What is read gets the character played when it is next taken (`latest`); entering the world (`11 56`) drops the board, the
//! Kina counter and the season counters of the character before (not a login table read just before it: the new character's).

use std::collections::BTreeMap;

use parking_lot::Mutex;
use serde::Serialize;

use crate::capture::stream_processor::read_varint;

pub const DUTY_COUNTER: u32 = 400_100_300;
pub const COMMAND_COUNTER: u32 = 400_100_400;
/// A redeem's bag changes and counter come within this of its `0f 8d` (before or after it: both seen).
pub const REDEEM_BURST_MS: i64 = 1_000;
const MAX_KEPT: usize = 50;
/// `ShopCount::shop` of the Wind Breeze shop (it names no merchant).
pub const WIND_BREEZE: u32 = 0;
/// `ShopCount::shop` of the Morph crafts (goods = the recipe).
pub const MORPH: u32 = 1;
/// This week's season trophies (the window's bar).
pub const TROPHY_COUNTER: u32 = 220_000_100;
/// A login table this close before `11 56` is the character entering's (113 ms in the 16:00 recordings).
const TABLE_BEFORE_ENTER_MS: i64 = 2_000;

/// A season mission card's counter: `24 T C 1NN 00`, T the tab 0-4, C 1 season / 2 weekly.
pub const fn is_season_id(id: u32) -> bool {
    id >= 240_000_000 && id < 250_000_000 && id % 100 == 0 && (id / 10_000) % 10 == 1 && (id / 1_000_000) % 10 <= 4
        && ((id / 100_000) % 10 == 1 || (id / 100_000) % 10 == 2)
}

const fn is_season_counter(id: u32) -> bool {
    is_season_id(id) || id == TROPHY_COUNTER
}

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

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeasonCounter {
    pub id: u32,
    pub value: u32,
    /// Steps redeemed.
    pub steps: u8,
    /// The game's time of the value.
    pub ms: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeasonCounters {
    pub owner: Option<String>,
    /// When one last changed.
    pub at_ms: i64,
    /// By id.
    pub counters: Vec<SeasonCounter>,
}

/// A shop's goods bought this week, as far as the meter saw (recordings of 15:49 and 15:53).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShopCount {
    pub owner: Option<String>,
    /// `WIND_BREEZE`, else the merchant.
    pub shop: u32,
    pub goods: u32,
    /// The week's total: the game's (Wind Breeze, a merchant's list) plus a merchant's purchases since its list.
    pub bought: u32,
    /// A merchant's purchases since its list was read, (time, count): only the app knows the weekly reset.
    pub buys: Vec<(i64, u32)>,
    /// When the merchant's list was read (0 = none); Wind Breeze: when its total came.
    pub list_ms: i64,
    /// The week's end the game sent (Wind Breeze), else 0.
    pub reset_ms: i64,
    pub at_ms: i64,
}

/// An instanced run that ended (`2d 92` state 3), named by its `2e 92` (recordings of 15:53, 15:59, 16:23).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunDone {
    pub owner: Option<String>,
    pub event: u32,
    pub name: String,
    pub at_ms: i64,
}

/// A content's attempts left as the game said them (`0c 61`; the player's screenshots of 18:03-18:05 agree): the daily base, the
/// bonus on top (items), or the time left; the game leaves out the fields at 0 (none here).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Attempts {
    pub owner: Option<String>,
    pub content: u32,
    pub base: Option<u32>,
    pub bonus: Option<u32>,
    pub ms_left: Option<i64>,
    pub at_ms: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Missions {
    pub board: Option<Board>,
    pub redeems: Vec<Redeem>,
    pub purchases: Vec<Purchase>,
    pub kina: Option<KinaCount>,
    pub season: Option<SeasonCounters>,
    pub shop: Vec<ShopCount>,
    pub runs: Vec<RunDone>,
    pub attempts: Vec<Attempts>,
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
    /// When the last login table came (`83 56`, read just before `11 56`).
    table_ms: Option<i64>,
    /// When each season counter last came live (`84 56`): a redeem with one within its burst is already in it.
    counter_ms: BTreeMap<u32, i64>,
    /// Season steps redeemed (`86 56`), waiting for the end of their burst.
    season_redeems: Vec<(u32, i64)>,
    /// Runs started: event → name, and whether its end was handed on (until its next start).
    events: BTreeMap<u32, (String, bool)>,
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
        s.out.shop.iter_mut().for_each(|c| own(&mut c.owner));
        s.out.runs.iter_mut().for_each(|r| own(&mut r.owner));
        s.out.attempts.iter_mut().for_each(|a| own(&mut a.owner));
        // A login table is the character entering's: no owner until its `11 56` (then the self record), or the moment passed.
        let table_fresh = s.table_ms.is_some_and(|t| now_ms - t <= TABLE_BEFORE_ENTER_MS);
        if let Some(x) = s.out.season.as_mut().filter(|_| !table_fresh) {
            own(&mut x.owner);
        }
    }
    let m = &s.out;
    (m.board.is_some() || m.kina.is_some() || m.season.is_some() || !m.redeems.is_empty() || !m.purchases.is_empty() || !m.shop.is_empty() || !m.runs.is_empty() || !m.attempts.is_empty()).then(|| m.clone())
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
            let n = body.first().copied().unwrap_or(0) as usize;
            for k in 0..n {
                let Some(e) = entry(body, 1 + 17 * k) else { break };
                if e.id == DUTY_COUNTER || e.id == COMMAND_COUNTER {
                    s.counters.push((now_ms, e.id));
                } else {
                    set_season(s, e, now_ms);
                }
            }
        }
        [0x83, 0x56] => {
            // The whole table at login: the season counters start again from it (no owner until the self record).
            let n = read_varint(body, 0);
            if n.length > 0 {
                let mut list = Vec::new();
                for k in 0..n.value as usize {
                    let Some(e) = entry(body, n.length as usize + 17 * k) else { break };
                    if is_season_counter(e.id) {
                        list.push(e);
                    }
                }
                s.out.season = Some(SeasonCounters { owner: None, at_ms: now_ms, counters: list });
                s.table_ms = Some(now_ms);
                s.counter_ms.clear();
            }
        }
        [0x86, 0x56] => {
            if let Some(id) = u32_at(body, 2).filter(|id| is_season_id(*id)) {
                s.season_redeems.push((id, now_ms));
            }
        }
        [0x8a, 0x56] => collect_all(s, body, now_ms),
        [0x1b, 0x56] => bag(s, body, now_ms),
        [0x11, 0x56] => {
            // Entering the world: the currencies as they are, and nothing of the character before.
            for (_, code, n, _) in crate::currencies::stacks(body, is_currency) {
                s.values.insert(code, n);
            }
            s.out.board = None;
            s.out.kina = None;
            s.out.shop.clear();
            s.out.attempts.clear();
            if !s.table_ms.is_some_and(|t| now_ms - t <= TABLE_BEFORE_ENTER_MS) {
                s.out.season = None;
            }
            s.table_ms = None;
            s.waiting_self = true;
        }
        [0x33, 0x36] => s.waiting_self = false,
        [0x03, 0x8c] => purchase(s, body, now_ms),
        [0x0c, 0x61] => attempts(s, body, now_ms),
        [0x8b, 0x8d] => {
            let (Some(recipe), Some(a), Some(b)) = (u32_at(body, 3), u32_at(body, 33), u32_at(body, 37)) else { return };
            shop_set(s, ShopCount { owner: None, shop: MORPH, goods: recipe, bought: a.max(b), buys: Vec::new(), list_ms: now_ms, reset_ms: 0, at_ms: now_ms });
        }
        [0x2e, 0x92] => {
            let (Some(event), Some(&len)) = (u32_at(body, 0), body.get(4)) else { return };
            if let Some(name) = body.get(5..5 + len as usize).and_then(|b| std::str::from_utf8(b).ok()) {
                if s.events.len() >= MAX_KEPT {
                    s.events.pop_first();
                }
                s.events.insert(event, (name.to_string(), false));
            }
        }
        [0x2d, 0x92] => {
            let (Some(event), Some(3)) = (u32_at(body, 0), body.get(4).copied()) else { return };
            if let Some((name, done)) = s.events.get_mut(&event).filter(|e| !e.1) {
                *done = true;
                let name = name.clone();
                push(&mut s.out.runs, RunDone { owner: None, event, name, at_ms: now_ms });
            }
        }
        [0x8f, 0x56] => {
            if let (Some(goods), Some(n), Some(reset)) = (u32_at(body, 0), u32_at(body, 4), u64_at(body, 8)) {
                wind_breeze(s, goods, n, reset as i64, now_ms);
            }
        }
        [0x8e, 0x56] => {
            let n = body.get(2).copied().unwrap_or(0) as usize;
            for k in 0..n {
                let i = 3 + 16 * k;
                let (Some(goods), Some(c), Some(reset)) = (u32_at(body, i), u32_at(body, i + 4), u64_at(body, i + 8)) else { break };
                wind_breeze(s, goods, c, reset as i64, now_ms);
            }
        }
        [0x07, 0x8c] => {
            let (Some(merchant), Some(&n)) = (u32_at(body, 2), body.get(6)) else { return };
            let listed: Vec<(u32, u32)> = (0..n as usize).map_while(|k| Some((u32_at(body, 7 + 8 * k)?, u32_at(body, 11 + 8 * k)?))).collect();
            // Goods kept for this merchant but not listed: none bought this week.
            for c in s.out.shop.iter_mut().filter(|c| c.shop == merchant) {
                *c = ShopCount { bought: 0, buys: Vec::new(), list_ms: now_ms, at_ms: now_ms, ..c.clone() };
            }
            for (goods, bought) in listed {
                shop_set(s, ShopCount { owner: None, shop: merchant, goods, bought, buys: Vec::new(), list_ms: now_ms, reset_ms: 0, at_ms: now_ms });
            }
        }
        [0x09, 0x8c] => {
            let (Some(merchant), Some(&n)) = (u32_at(body, 2), body.get(6)) else { return };
            for k in 0..n as usize {
                let (Some(goods), Some(count)) = (u32_at(body, 7 + 8 * k), u32_at(body, 11 + 8 * k)) else { break };
                let was = s.out.shop.iter().find(|c| c.shop == merchant && c.goods == goods).cloned();
                let (bought, mut buys, list_ms) = was.map(|c| (c.bought, c.buys, c.list_ms)).unwrap_or((0, Vec::new(), 0));
                if buys.len() >= MAX_KEPT {
                    buys.remove(0);
                }
                buys.push((now_ms, count));
                shop_set(s, ShopCount { owner: None, shop: merchant, goods, bought: bought + count, buys, list_ms, reset_ms: 0, at_ms: now_ms });
            }
        }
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

/// A counter entry at `i`: id, value, game time, steps redeemed (17 bytes).
fn entry(b: &[u8], i: usize) -> Option<SeasonCounter> {
    Some(SeasonCounter { id: u32_at(b, i)?, value: u32_at(b, i + 4)?, ms: u64_at(b, i + 8)? as i64, steps: *b.get(i + 16)? })
}

/// A live counter: the game's value and steps replace what was kept (a redeem's step too); a new id is added.
fn set_season(s: &mut State, e: SeasonCounter, now_ms: i64) {
    if !is_season_counter(e.id) {
        return;
    }
    let x = s.out.season.get_or_insert_with(|| SeasonCounters { owner: None, at_ms: now_ms, counters: Vec::new() });
    s.counter_ms.insert(e.id, now_ms);
    match x.counters.iter_mut().find(|c| c.id == e.id) {
        Some(c) => *c = e,
        None => x.counters.push(e),
    }
    x.at_ms = now_ms;
}

fn attempts(s: &mut State, b: &[u8], now_ms: i64) {
    let (Some(&mask), Some(content)) = (b.get(1), u32_at(b, 2)) else { return };
    if mask & !0x0d != 0 {
        return; // a field not known would shift the others
    }
    let mut i = 6;
    let mut ms_left = None;
    if mask & 1 != 0 {
        let Some(ms) = u64_at(b, i) else { return };
        ms_left = Some(ms as i64);
        i += 8;
    }
    let mut field = |on: bool| -> Option<Option<u32>> {
        if !on {
            return Some(None);
        }
        let v = read_varint(b, i);
        if v.length <= 0 {
            return None;
        }
        i += v.length as usize;
        Some(Some(v.value as u32))
    };
    let (Some(base), Some(bonus)) = (field(mask & 4 != 0), field(mask & 8 != 0)) else { return };
    // The game leaves out the fields at 0: a record replaces the content's last one whole.
    let owner = s.out.attempts.iter().position(|a| a.content == content).and_then(|k| s.out.attempts.remove(k).owner);
    s.out.attempts.push(Attempts { owner, content, base, bonus, ms_left, at_ms: now_ms });
}

fn wind_breeze(s: &mut State, goods: u32, bought: u32, reset_ms: i64, now_ms: i64) {
    shop_set(s, ShopCount { owner: None, shop: WIND_BREEZE, goods, bought, buys: Vec::new(), list_ms: now_ms, reset_ms, at_ms: now_ms });
}

/// Replaces a goods' count (a new owner is given when taken).
fn shop_set(s: &mut State, c: ShopCount) {
    s.out.shop.retain(|x| !(x.shop == c.shop && x.goods == c.goods));
    s.out.shop.push(c);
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
/// "Collect All Rewards": each card listed gets the steps sent (the whole count, so a resend changes nothing).
/// A card the meter has no counter for yet waits for the next table or counter.
fn collect_all(s: &mut State, b: &[u8], now_ms: i64) {
    let Some(&n) = b.get(14) else { return };
    if b.len() != 15 + 5 * n as usize {
        return;
    }
    let Some(x) = s.out.season.as_mut() else { return };
    for k in 0..n as usize {
        let i = 15 + 5 * k;
        let (Some(id), Some(&steps)) = (u32_at(b, i), b.get(i + 4)) else { return };
        if !is_season_id(id) {
            continue;
        }
        if let Some(c) = x.counters.iter_mut().find(|c| c.id == id) {
            c.steps = steps;
            x.at_ms = now_ms;
        }
        // A single redeem of it waiting now is in this count already.
        s.counter_ms.insert(id, now_ms);
    }
}

fn settle(s: &mut State, now_ms: i64) {
    // A season step redeemed: +1 unless the game's own counter for it came within its burst (it says the steps itself).
    let (ready, wait): (Vec<(u32, i64)>, Vec<(u32, i64)>) = std::mem::take(&mut s.season_redeems).into_iter().partition(|r| now_ms - r.1 > REDEEM_BURST_MS);
    s.season_redeems = wait;
    for (id, at) in ready {
        if s.counter_ms.get(&id).is_some_and(|t| (t - at).abs() <= REDEEM_BURST_MS) {
            continue;
        }
        if let Some(x) = s.out.season.as_mut() {
            if let Some(c) = x.counters.iter_mut().find(|c| c.id == id) {
                c.steps = c.steps.saturating_add(1);
                x.at_ms = now_ms;
            }
        }
    }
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
        // In time order: a recording's frames were added to the fixture in batches.
        let mut lines: Vec<(i64, &str)> = FRAMES.lines().filter(|l| !l.starts_with('#')).filter_map(|l| {
            let p: Vec<&str> = l.split(' ').collect();
            let t: i64 = p[1].parse().unwrap();
            (p[0] == rec && t > from && t <= until).then_some((t, p[2]))
        }).collect();
        lines.sort_by_key(|x| x.0);
        for (t, h) in lines {
            read(s, &hex(h), t);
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

    fn counter(s: &State, id: u32) -> Option<(u32, u8)> {
        s.out.season.as_ref()?.counters.iter().find(|c| c.id == id).map(|c| (c.value, c.steps))
    }

    #[test]
    fn the_login_tables_season_counters() {
        let mut s = State::default();
        feed(&mut s, "o", 163_672);
        let season = s.out.season.as_ref().unwrap();
        assert_eq!(season.counters.len(), 67, "the 66 cards of the data file and this week's trophies");
        assert_eq!(counter(&s, 240_111_000), Some((3_329, 2)), "Peering: 55 h 29 m, step 2 redeemed");
        assert_eq!(counter(&s, 243_110_800), Some((11, 11)));
        assert_eq!(counter(&s, 244_211_400), Some((1, 0)));
        assert_eq!(counter(&s, TROPHY_COUNTER), Some((0, 0)));
        assert_eq!(counter(&s, 243_103_100), None, "Nightmare ids outside the cards' pattern");
        assert_eq!(counter(&s, 242_200_100), None);
        let peering = season.counters.iter().find(|c| c.id == 240_111_000).unwrap();
        assert_eq!(peering.ms, 1_796_212_752_230, "the counter's game time, 2026-12-02 11:59:12 UTC");
    }

    #[test]
    fn the_table_comes_just_before_entering_the_world() {
        // Login: `83 56`, then `11 56` 113 ms later, then the self record: the table is the new character's.
        let mut s = State::default();
        feed(&mut s, "o", 163_672);
        read(&mut s, &hex("0c115600"), 163_785);
        assert_eq!(counter(&s, 240_111_000), Some((3_329, 2)));
        // A later entering the world (another character, no table yet) drops it.
        read(&mut s, &hex("0c115600"), 200_000);
        assert!(s.out.season.is_none());
    }

    #[test]
    fn a_live_counter() {
        let mut s = State::default();
        feed(&mut s, "o", 163_672);
        assert_eq!(counter(&s, 244_210_800), Some((1, 0)));
        feed(&mut s, "s", 365_851); // another recording's Festival-Loving Daeva: 2 -> 3 at the Shugo run's end
        assert_eq!(counter(&s, 244_211_700), Some((3, 0)));
        feed(&mut s, "n", 162_875); // a Nightmare run: two weekly cards, and ids that are no card
        assert_eq!(counter(&s, 243_210_700), Some((2, 0)));
        assert_eq!(counter(&s, 243_210_800), Some((1_200, 0)));
        assert_eq!(counter(&s, 243_103_100), None);
        assert_eq!(s.out.season.as_ref().unwrap().at_ms, 162_875);
    }

    #[test]
    fn a_redeem_adds_a_step_once_and_a_later_counter_wins() {
        let mut s = State::default();
        feed(&mut s, "o", 163_672);
        // `86 56 00 00 <id> 01` (the 13:55 recording's layout, written by hand): Collecting Dream Shards' first step,
        // counted once its burst is over and no counter for it came then.
        read(&mut s, &hex("0a86560000301a7f0e01"), 170_000);
        assert_eq!(counter(&s, 243_210_800), Some((0, 0)), "not before its burst is over");
        settle(&mut s, 171_100);
        assert_eq!(counter(&s, 243_210_800), Some((0, 1)));
        read(&mut s, &hex("0a865600009999999901"), 170_100); // an id that is no card: nothing
        assert_eq!(counter(&s, 243_210_800), Some((0, 1)));
        // The game's next counter for it says its own steps: it stands.
        read(&mut s, &hex("18845601301a7f0ee8030000000000000000000000"), 171_000);
        assert_eq!(counter(&s, 243_210_800), Some((1_000, 0)));
    }

    #[test]
    fn collect_all_sets_each_cards_steps() {
        let mut s = State::default();
        feed(&mut s, "o", 163_672);
        // Challenge's "Collect All Rewards" (recording of 2026-12-03 21:19): Shooting 10, Baptism 4, Pride 2, Festival 1.
        read(&mut s, &hex("298a560000043f2b510e00013f2b510e0004d45c8e0e0a385d8e0e049c5d8e0e02f45f8e0e01"), 170_000);
        assert_eq!(counter(&s, 244_210_900).map(|c| c.1), Some(10));
        assert_eq!(counter(&s, 244_211_000).map(|c| c.1), Some(4));
        assert_eq!(counter(&s, 244_211_100).map(|c| c.1), Some(2));
        assert_eq!(counter(&s, 244_211_700).map(|c| c.1), Some(1));
        // The next one (21:40) sends the whole count again: Baptism 5 (not +5), Extraordinary Deeds 2 (steps 1 and 2 at once).
        read(&mut s, &hex("1f8a560000043f2b510e00013f2b510e0002385d8e0e052c5f8e0e02"), 171_000);
        assert_eq!(counter(&s, 244_211_000).map(|c| c.1), Some(5));
        assert_eq!(counter(&s, 244_211_500).map(|c| c.1), Some(2));
        assert_eq!(counter(&s, 244_211_700).map(|c| c.1), Some(1));
        assert_eq!(counter(&s, 244_210_900).map(|c| c.1), Some(10));
        // A single redeem of a card a moment before: not counted again on top.
        read(&mut s, &hex("0a865600009c5d8e0e01"), 172_000);
        read(&mut s, &hex("1a8a560000043f2b510e00013f2b510e00019c5d8e0e03"), 172_200);
        settle(&mut s, 174_000);
        assert_eq!(counter(&s, 244_211_100).map(|c| c.1), Some(3));
        // A body of the wrong length: nothing.
        read(&mut s, &hex("1b8a560000043f2b510e00013f2b510e0002d45c8e0e01"), 175_000);
        assert_eq!(counter(&s, 244_210_900).map(|c| c.1), Some(10));
    }

    #[test]
    fn a_redeem_whose_counter_came_with_it_is_not_counted_twice() {
        // The game's counter with the new steps a moment before the redeem: it already says them.
        let mut s = State::default();
        feed(&mut s, "o", 163_672);
        read(&mut s, &hex("18845601301a7f0ee8030000000000000000000001"), 170_000);
        read(&mut s, &hex("0a86560000301a7f0e01"), 170_050);
        settle(&mut s, 172_000);
        assert_eq!(counter(&s, 243_210_800), Some((1_000, 1)));
    }

    #[test]
    fn a_table_mid_session_gets_an_owner_once_the_moment_is_over() {
        let _one = SHARED.lock();
        *STATE.lock() = Some(State::default());
        feed(STATE.lock().as_mut().unwrap(), "o", 163_672);
        assert_eq!(latest(Some("Before"), 163_700).unwrap().season.unwrap().owner, None, "maybe a login: the profile is the one before");
        assert_eq!(latest(Some("Randronirk"), 166_000).unwrap().season.unwrap().owner.as_deref(), Some("Randronirk"), "no world entry came");
        *STATE.lock() = None;
    }

    #[test]
    fn the_duty_counter_in_second_place_still_counts() {
        // One `84 56` with two entries (built from two recorded ones): a season card, then the duty redeem's counter.
        let mut s = State::default();
        read(&mut s, &hex("29845602f45f8e0e030000003ac84a37a201000000cc0bd9178700000011997936a201000005"), 1_000);
        assert_eq!(s.counters.iter().map(|c| c.1).collect::<Vec<_>>(), [DUTY_COUNTER]);
        assert_eq!(counter(&s, 244_211_700), Some((3, 0)));
    }

    /// The tests that use the shared state run one at a time.
    static SHARED: Mutex<()> = Mutex::new(());

    #[test]
    fn season_alone_is_sent() {
        let _one = SHARED.lock();
        let mut guard = STATE.lock();
        *guard = Some(State::default());
        feed(guard.as_mut().unwrap(), "s", 365_851);
        drop(guard);
        let m = latest(Some("Kiizune"), 366_000).unwrap();
        assert!(m.board.is_none() && m.kina.is_none());
        assert_eq!(m.season.unwrap().owner.as_deref(), Some("Kiizune"));
        *STATE.lock() = None;
    }

    fn shop(s: &State, shop: u32, goods: u32) -> Option<(u32, u32, i64)> {
        s.out.shop.iter().find(|c| c.shop == shop && c.goods == goods).map(|c| (c.bought, c.buys.iter().map(|b| b.1).sum::<u32>(), c.reset_ms))
    }

    #[test]
    fn wind_breeze_purchases_and_list() {
        let mut s = State::default();
        feed(&mut s, "w", 200_000);
        let reset = 1_796_799_600_000; // 2026-12-09 07:00 UTC, the next weekly reset
        assert_eq!(shop(&s, WIND_BREEZE, 1210), Some((12, 0, reset)), "Odyle: 1, then 12 after a batch of 11");
        assert_eq!(shop(&s, WIND_BREEZE, 1209), Some((1, 0, reset)));
        assert_eq!(shop(&s, WIND_BREEZE, 1172), Some((5, 0, reset)), "Soul Crystal x5");
    }

    #[test]
    fn a_merchant_list_and_purchases() {
        let (abyss, nightmare) = (990_001, 990_003);
        let mut s = State::default();
        feed(&mut s, "n", 11_709);
        assert_eq!(shop(&s, abyss, 0x1ddc_e259), Some((1, 1, 0)), "Potential Stone bought, not in the list read before: since the list");
        assert_eq!(shop(&s, abyss, 0x1ddc_fbbc).map(|x| x.0), Some(1), "bought earlier this week (the list)");
        feed_from(&mut s, "n", 11_709, 44_300);
        assert_eq!(shop(&s, abyss, 0x1ddc_e259).map(|x| (x.0, x.1)), Some((1, 0)), "the next list says it");
        assert_eq!(shop(&s, abyss, 0x1ddc_e245).map(|x| (x.0, x.1)), Some((1, 1)), "Lesser Abyssal Manastone");
        assert_eq!(shop(&s, abyss, 0x1ddc_e244).map(|x| (x.0, x.1)), Some((1, 1)), "Lesser Abyssal Soulstone");
        feed_from(&mut s, "n", 44_300, 241_000);
        assert_eq!(shop(&s, nightmare, 0x1dec_248f).map(|x| (x.0, x.1)), Some((1, 1)), "Soul Codex");
        read(&mut s, &hex("0c115600"), 242_000); // another character
        assert!(s.out.shop.is_empty());
    }

    fn runs(s: &State) -> Vec<(u32, String)> {
        s.out.runs.iter().map(|r| (r.event, r.name.clone())).collect()
    }

    #[test]
    fn runs_end_once_sub_events_too() {
        let mut s = State::default();
        feed(&mut s, "n", 300_000);
        assert_eq!(runs(&s), [(12_479, "BossChallenge_MapEvent".to_string())], "the Nightmare run, its end sent twice");
        let mut s = State::default();
        feed(&mut s, "a2", 140_000);
        assert_eq!(runs(&s), [(12_727, "Dungeon_Awaken_001_04_MapEvent".to_string()), (12_728, "Dungeon_Awaken_001_04_Sub_MapEvent".to_string())]);
        let mut s = State::default();
        feed(&mut s, "dd", 200_000);
        let names: Vec<String> = runs(&s).into_iter().map(|r| r.1).collect();
        assert_eq!(names, ["DungeonWave_0001_MapEvent", "DungeonWave_0001_Sub_MapEvent", "Dungeon_Daily_0002_MapEvent"], "two Daily Dungeon runs");
    }

    #[test]
    fn a_run_left_before_its_end_counts_nothing_and_an_event_run_again_counts_again() {
        let mut s = State::default();
        let start = hex("1b2e92bf30000016426f73734368616c6c656e67655f4d61704576656e7402"); // BossChallenge_MapEvent, event 12479
        let end = hex("162d92bf3000000301010101080000000000000000000000");
        read(&mut s, &start, 1_000);
        read(&mut s, &hex("162d92bf3000000201010101080000000000000000000000"), 2_000); // still running
        assert!(s.out.runs.is_empty());
        read(&mut s, &end, 3_000);
        read(&mut s, &start, 10_000);
        read(&mut s, &end, 11_000);
        assert_eq!(s.out.runs.len(), 2);
    }

    fn attempt(s: &State, content: u32) -> Option<(Option<u32>, Option<u32>, Option<i64>)> {
        s.out.attempts.iter().find(|a| a.content == content).map(|a| (a.base, a.bonus, a.ms_left))
    }

    #[test]
    fn attempt_counters_from_the_game() {
        let mut s = State::default();
        feed(&mut s, "sh", 400_000);
        assert_eq!(attempt(&s, 1), Some((Some(4), Some(16), None)), "Shugo keys after the 18:06 one: 4 (+16)");
        let mut s = State::default();
        feed(&mut s, "dd", 200_000);
        assert_eq!(attempt(&s, 101), Some((Some(12), Some(24), None)), "Daily Dungeon 13 (+24) -> 12 (+24)");
        let mut s = State::default();
        feed(&mut s, "a2", 20_000);
        assert_eq!(attempt(&s, 80_000_001), Some((Some(2), Some(3), None)), "Ascension Trial 2 (+3)");
        let mut s = State::default();
        feed(&mut s, "ch", 20_000);
        assert_eq!(attempt(&s, 13), Some((None, None, Some(10_800_000))), "Chaotic Outer Reshanta: 3 h left");
        let mut s = State::default();
        feed(&mut s, "n", 200_000);
        assert_eq!(attempt(&s, 4), Some((Some(12), None, None)), "Nightmare: base only");
    }

    #[test]
    fn a_field_left_out_is_none_and_unknown_bits_are_refused() {
        // The game leaves out the fields at 0 (the other player's Shugo keys came as base 8 alone; the Daily Dungeon's bonus 24
        // came again unchanged): a field left out is none, which the app reads as 0.
        let mut s = State::default();
        read(&mut s, &hex("0e0c61000c04000000041403"), 1_000); // Nightmare 4 (+20)
        read(&mut s, &hex("0d0c610004040000000303"), 2_000); // base only: 3, the bonus used up
        assert_eq!(attempt(&s, 4), Some((Some(3), None, None)));
        read(&mut s, &hex("0d0c610014040000000203"), 2_500); // a mask bit not known: the record is left alone
        assert_eq!(attempt(&s, 4), Some((Some(3), None, None)));
        read(&mut s, &hex("0c115600"), 3_000); // another character
        assert!(s.out.attempts.is_empty());
    }

    #[test]
    fn a_morph_crafts_weekly_totals() {
        let mut s = State::default();
        feed(&mut s, "m16", 20_000);
        assert_eq!(shop(&s, MORPH, 32_070_001).map(|x| x.0), Some(2), "Morph Odyle per server: 2 of 16");
        let mut s = State::default();
        feed(&mut s, "m4", 2_073);
        assert!(s.out.shop.is_empty(), "the craft's start says nothing");
        feed_from(&mut s, "m4", 2_073, 20_000);
        assert_eq!(shop(&s, MORPH, 32_070_002).map(|x| x.0), Some(2), "per character: 2 of 4");
    }

    #[test]
    fn owners_are_the_character_played_when_taken() {
        let _one = SHARED.lock();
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
