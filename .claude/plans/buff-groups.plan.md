# Buffs section: class / consumables / other, and a search

Status: ready for implementation · Type: feature · Planned: 2026-12-19

## Problem
The Buffs section of the skill picker lists every buff seen on you in one list: class buffs mixed with common effects, debuffs and consumables, and no way to find one by name.

## Analysis
- **Today:** `Update.buffTimers` (abnormal, name, icon, end, length, stacks) → `SkillList.buffs` by name → `SkillPicker.svelte` one sorted list.
- **Kinds the data gives:** a class buff's id = its applying class skill's id × 10 + n (nine digits, 110,000,000-199,999,999: Executor 120900001 = Punishment 1209…); scrolls 221xxxxx, food 211/216xxxxx, potions 201xxxxx (`buffs::kind_of`). Buff vs debuff: not in the game table (`abnormals.json` has only icon and stacks): "Other" holds both.
- **Decisions (the player, 2026-12-19):** three groups Class / Consumables / Other; a search field over the Buffs section only, by name; ticked buffs stay listed whatever the search. Buffs seen before this have no kind: Other until seen again.

## Features to implement
- [ ] **F1. Buff kinds** (S) — the meter sends `kind` ("class" | "scroll" | "food" | "potion" | "buff"); the app keeps it per seen buff.
  - EARS: WHEN a buff is seen THE app SHALL file its kind (class, consumable, other); IF a save has none THEN Other.
  - Where: `meter/src/buffs.rs` (`timer_kind`), `snapshot.rs`, `engine.rs`; `domain/skill-tracker.ts` (`SeenBuff.kind`, `buffGroup`, `takeBuffs`, `cleanSkillTracker`).
  - Tests: `cargo test -p aion2-meter buffs`, `npm test` skill-tracker.
- [ ] **F2. Groups and search in the picker** (S)
  - EARS: THE Buffs section SHALL list Class, Consumables and Other apart (an empty group not shown); WHILE text is typed in its search THE section SHALL list only names containing it (any case) plus the ticked ones.
  - Where: `ui/parts/SkillPicker.svelte`, `domain/skill-tracker.ts` (`filterBuffs`); demo buffs get kinds.
  - Tests: `npm test` (`filterBuffs`, `buffGroup`); browser pane.
