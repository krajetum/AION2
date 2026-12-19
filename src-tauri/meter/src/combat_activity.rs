//! Companion code: when you last dealt or took damage, for the skill squares' "in combat only" (2026-12-17: a Cleric's
//! squares never hid: heals grew the DPS meter's fight and a healer casts out of combat; `squares-combat-own-hits.plan.md`).
//! Fed by `combat::data_storage::append_damage` with every damage packet (heals carry no damage); yours = actor or
//! target is `position::me` (0 = not known yet: nothing counts), never you on yourself.

use std::sync::atomic::{AtomicI64, Ordering};

static LAST_HIT_MS: AtomicI64 = AtomicI64::new(0);

/// Whether a damage packet is a hit of yours or on you.
fn yours(actor: i32, target: i32, damage: i64, me: i32) -> bool {
    me != 0 && damage > 0 && actor != target && (actor == me || target == me)
}

/// One damage packet (`append_damage`).
pub fn hit(actor: i32, target: i32, damage: i64) {
    if yours(actor, target, damage, crate::position::me()) {
        LAST_HIT_MS.store(crate::clock::now_ms(), Ordering::Relaxed);
    }
}

/// When you last dealt or took damage, this machine's clock (0 = never seen).
pub fn last_hit_ms() -> i64 {
    LAST_HIT_MS.load(Ordering::Relaxed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_your_hits_and_hits_on_you() {
        assert!(yours(5, 9, 100, 5), "your hit");
        assert!(yours(9, 5, 100, 5), "a hit on you");
        assert!(!yours(9, 7, 100, 5), "others fighting");
        assert!(!yours(5, 9, 0, 5), "no damage (a heal, a miss)");
        assert!(!yours(5, 5, 100, 5), "you on yourself");
        assert!(!yours(5, 9, 100, 0), "you not known yet");
    }
}
