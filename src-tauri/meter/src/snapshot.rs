//! The companion's view of a meter update: A2Tools' `DpsData` flattened into what the
//! DPS tab draws, with each player's top skills (which `DpsData` does not serialize).
//! Written for the AION 2 Companion; GPL-3.0 like the rest of this crate.

use serde::Serialize;

use std::collections::HashMap;

use crate::entity::details_context::DetailSkillEntry;
use crate::entity::dps_data::DpsData;
use crate::entity::job_class::JobClass;

const CLASSES: [JobClass; 9] = [
    JobClass::Gladiator, JobClass::Templar, JobClass::Ranger, JobClass::Assassin, JobClass::Sorcerer,
    JobClass::Cleric, JobClass::Elementalist, JobClass::Chanter, JobClass::Fighter,
];

/// The calculator names classes in Korean (`JobClass::class_name`); the global client's English names,
/// as A2Tools' English UI table (`src/data/i18n/ui/en.json`, "classes") has them.
pub fn english_job(job: &str) -> String {
    let name = |c: JobClass| match c {
        JobClass::Gladiator => "Gladiator",
        JobClass::Templar => "Templar",
        JobClass::Ranger => "Ranger",
        JobClass::Assassin => "Assassin",
        JobClass::Sorcerer => "Sorcerer",
        JobClass::Cleric => "Cleric",
        JobClass::Elementalist => "Spiritmaster",
        JobClass::Chanter => "Chanter",
        JobClass::Fighter => "Brawler",
    };
    CLASSES.iter().find(|c| c.class_name() == job).map_or_else(|| job.to_string(), |&c| name(c).to_string())
}

/// How many skills each row carries for the breakdown.
pub const TOP_SKILLS: usize = 12;

/// How a player's or skill's direct hits landed (A2Tools' per-skill counters, DoT ticks left out like the crit rate):
/// on bosses and training dummies only.
#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HitCounts {
    pub direct: i32,
    pub back: i32,
    pub front: i32,
    pub perfect: i32,
    pub double: i32,
    /// Hits that were multi-hits, and the extra hits they made.
    pub multi: i32,
    pub multi_hits: i32,
}

impl HitCounts {
    pub fn add(&mut self, e: &DetailSkillEntry) {
        if e.is_dot {
            return;
        }
        self.direct += e.time;
        self.back += e.back;
        self.front += e.frontal;
        self.perfect += e.perfect;
        self.double += e.double;
        self.multi += e.multi_hit_count;
        self.multi_hits += e.multi_hit_hits;
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SkillRow {
    pub name: String,
    pub damage: i64,
    pub hits: i32,
    /// Times used (`DetailSkillEntry::casts`); 0 for DoTs and heals.
    pub casts: i32,
    pub crit_rate: f64,
    /// Share of this player's damage, 0..1.
    pub share: f64,
    pub dot: bool,
    /// The skill's icon file on NCSOFT's game-data CDN (`skill_icon`), none for basic attacks and unknown skills.
    pub icon: Option<String>,
    /// How its direct hits landed; none on DoTs.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub q: Option<HitCounts>,
}

/// The skill → icon table A2Tools ships (first 4 digits of the 8-digit skill code → icon file name).
fn icon_table() -> &'static HashMap<String, String> {
    static TABLE: std::sync::OnceLock<HashMap<String, String>> = std::sync::OnceLock::new();
    TABLE.get_or_init(|| serde_json::from_str(include_str!("../data/skill_icons.json")).unwrap_or_default())
}

/// A skill's last cast with its cooldown, for the skill tracker overlay (`cooldowns.rs` + the skill's name and icon).
#[derive(Debug, Clone, serde::Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Cooldown {
    pub skill: u32,
    pub name: String,
    pub icon: Option<String>,
    pub cast_ms: i64,
    pub cd_ms: u32,
}

/// A timed buff on you now, for the skill overlay's buff squares (`buff_timers.rs` + its name and icon as the DPS Log's).
#[derive(Debug, Clone, serde::Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BuffTimer {
    pub abnormal: u32,
    pub name: String,
    pub icon: Option<String>,
    /// When it ends, this machine's clock.
    pub end_ms: i64,
    /// Its full length when the meter saw it added.
    pub length_ms: Option<i64>,
    pub stacks: u32,
    /// `buffs::timer_kind`: "class" / "scroll" / "food" / "potion" / "buff" (the picker's groups).
    pub kind: &'static str,
}

/// The icon file of a skill, the way A2Tools' `skillIcons.js` resolves it: theostones by quality and
/// number, basic attacks none, then the game-data table, then the class's `ICON_<class>_SKILL_<nn>` pattern.
/// The page loads `https://assets.playnccdn.com/static-aion2-gamedata/resources/<icon>.png`.
pub fn skill_icon(code: i32) -> Option<String> {
    let digits = code.max(0).to_string();
    let code8: String = if digits.len() >= 8 { digits[..8].to_string() } else { format!("{digits:0<8}") };
    if let Some(rest) = code8.strip_prefix("30") {
        let icon: u32 = rest.get(3..5)?.parse().ok()?;
        return (icon > 0).then(|| format!("Icon_Item_Usable_Godstone_WP_r_{icon:03x}"));
    }
    let (p2, mid4) = (&code8[..2], &code8[2..6]);
    if ("11"..="18").contains(&p2) && mid4 == "0000" && &code8[6..] != "00" || code8.starts_with("1000") || code8.starts_with("1699") {
        return None; // basic attacks
    }
    if let Some(name) = icon_table().get(&code8[..4]) {
        return Some(name.clone());
    }
    let class = match p2 {
        "11" => "GL", "12" => "TE", "13" => "AS", "14" => "RA", "15" => "SO",
        "16" => "EL", "17" => "CL", "18" => "CH", "19" => "GT", _ => return None,
    };
    let sub: u32 = code8[2..4].parse().ok()?;
    Some(format!("ICON_{class}_SKILL_{sub:03}"))
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlayerRow {
    pub id: i32,
    /// Empty until the game sends the name (it does on loading screens).
    pub name: String,
    pub job: String,
    pub dps: f64,
    pub damage: f64,
    /// Share of the shown damage, 0..100 (A2Tools' `damage_contribution`).
    pub share: f64,
    pub hps: f64,
    pub heal: f64,
    pub combat_power: i64,
    pub gear_score: i32,
    pub is_you: bool,
    /// You, or a member of your party (the game's party roster).
    pub in_party: bool,
    /// Everyone outside your party on an open-world boss, from the HP it lost.
    pub is_others: bool,
    /// Damage this player took from the fight's monsters, and in how many hits.
    pub damage_taken: i64,
    pub hits_taken: i32,
    /// Times this player died during the boss fight (A2Tools' death marks: party members and named players), 0 elsewhere.
    pub deaths: i32,
    /// When each of those deaths came, ms from the fight's first hit.
    pub death_times: Vec<i64>,
    /// When each of them was revived, same clock; None = not before the fight ended.
    pub revive_times: Vec<Option<i64>>,
    /// Hits dealt over all skills and the share of critical ones (DoT ticks left out of the rate), on boss fights; 0 elsewhere.
    pub hits: i32,
    pub crit_rate: f64,
    /// Time spent hitting the boss (ms): each direct hit counts ACTIVE_WINDOW_MS after it, overlaps once,
    /// within the fight; 0 elsewhere. Active time = this over the fight's length.
    pub active_ms: i64,
    /// Buffs on the player with their uptime, on boss fights (`crate::buffs`); none elsewhere.
    pub buffs: Vec<crate::buffs::BuffUp>,
    pub skills: Vec<SkillRow>,
    /// How this player's direct hits landed, on bosses and training dummies (`add_totals`); none elsewhere.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub q: Option<HitCounts>,
    /// Healing per skill (`damage` = amount healed, `hits` = ticks), for rows opened in the healing view.
    pub heal_skills: Vec<SkillRow>,
}

/// A Training Dummy run as the app gets it (`dummy_run.rs` + names and icons): every skill, not `TOP_SKILLS`.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DummyRunLive {
    pub id: i64,
    /// "armed" | "running" | "done" | "stopped"
    pub state: &'static str,
    pub start_ms: i64,
    pub elapsed_ms: i64,
    pub damage: i64,
    pub hits: i32,
    pub crit: i32,
    pub q: HitCounts,
    pub skills: Vec<SkillRow>,
    /// Your damage in each second of the run.
    pub per_second: Vec<i64>,
    /// The chart's skills per second: the top `SKILL_SERIES` by name, the rest summed as `OTHER` (`skill_series`).
    pub skill_series: Vec<SkillSeries>,
    /// Power Shards used during the run (`dummy_run::SHARDS` names), and your direct hits the game flagged with one.
    pub shards: Vec<ShardLive>,
    pub shard_hits: i32,
    /// The dummy's name, when the fight shown is on one.
    pub target: String,
    /// Your buffs over the DPS fight on the dummy (A2Tools doesn't track the run's window: an approximation).
    pub buffs: Vec<crate::buffs::BuffUp>,
}

/// A Power Shard type used in a run.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ShardLive {
    pub name: String,
    pub used: i64,
}

/// A Training Dummy chart's skills: that many bands, the rest as one.
pub const SKILL_SERIES: usize = 8;
pub const OTHER: &str = "Other";

/// One skill's damage per second in a Training Dummy run (its shown name; `OTHER` = the rest).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct SkillSeries {
    pub name: String,
    pub values: Vec<i64>,
}

/// The run's skills per second for the chart: merged by shown name (a direct and a DoT part, two codes with one name),
/// biggest total first (ties by name), the top `SKILL_SERIES` and the rest summed as `OTHER`; each `len` seconds long.
/// Only that many arrays go out every 200 ms.
pub fn skill_series(skills: &[crate::dummy_run::SkillTotal], name: &impl Fn(i32) -> String, len: usize) -> Vec<SkillSeries> {
    let mut by: Vec<(String, i64, Vec<i64>)> = Vec::new();
    for s in skills {
        let n = name(s.skill);
        let n = if n.is_empty() { format!("#{}", s.skill) } else { n };
        let i = by.iter().position(|x| x.0 == n).unwrap_or_else(|| { by.push((n, 0, vec![0; len])); by.len() - 1 });
        by[i].1 += s.damage;
        for (k, v) in s.per_second.iter().enumerate().take(len) {
            by[i].2[k] += v;
        }
    }
    by.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    let rest = by.split_off(by.len().min(SKILL_SERIES));
    let mut out: Vec<SkillSeries> = by.into_iter().map(|(name, _, values)| SkillSeries { name, values }).collect();
    if !rest.is_empty() {
        let mut values = vec![0; len];
        for (_, _, v) in &rest {
            for (k, x) in v.iter().enumerate() {
                values[k] += x;
            }
        }
        out.push(SkillSeries { name: OTHER.into(), values });
    }
    out
}

/// A run's buffs: the fight's on the dummy, with each scroll / food / potion the buff timers counted during the run in
/// place of the fight's entry of that name (a scroll put on long before isn't in the fight's tracks); the fight's other
/// consumables kept (none known to the timers, e.g. the meter started in game after them). Scrolls and food first; one
/// on less than `MIN_SHARE` of the run left out, as the fight's.
pub fn run_buffs(fight: Vec<crate::buffs::BuffUp>, cons: &[crate::dummy_run::Consumable], elapsed_ms: i64) -> Vec<crate::buffs::BuffUp> {
    let min = ((elapsed_ms as f64 * crate::buffs::MIN_SHARE) as i64).max(1);
    let mut out: Vec<crate::buffs::BuffUp> = fight.into_iter().filter(|b| !cons.iter().any(|c| c.name == b.name)).collect();
    out.extend(cons.iter().filter(|c| c.up_ms >= min).map(|c| crate::buffs::BuffUp {
        id: c.id, name: c.name.clone(), up_ms: c.up_ms, own: true, kind: c.kind, icon: c.icon.clone(),
    }));
    out.sort_by(|a, b| crate::buffs::rank(a.kind).cmp(&crate::buffs::rank(b.kind)).then(b.up_ms.cmp(&a.up_ms)).then(a.name.cmp(&b.name)));
    out
}

impl DummyRunLive {
    /// The run's totals named: `name(code)` = the skill's name ("" when unknown: "#code").
    pub fn from_run(r: crate::dummy_run::RunState, name: impl Fn(i32) -> String, target: String, buffs: Vec<crate::buffs::BuffUp>) -> Self {
        let total = r.damage.max(1) as f64;
        let skill_series = skill_series(&r.skills, &name, r.per_second.len());
        let skills = r.skills.iter().map(|s| {
            let n = name(s.skill);
            SkillRow {
                name: if n.is_empty() { format!("#{}", s.skill) } else { n },
                damage: s.damage,
                hits: s.hits,
                casts: if s.dot { 0 } else { s.casts },
                crit_rate: if s.dot || s.hits == 0 { 0.0 } else { s.crit as f64 / s.hits as f64 },
                share: s.damage as f64 / total,
                dot: s.dot,
                icon: skill_icon(s.skill),
                q: (!s.dot).then_some(s.q),
            }
        }).collect();
        DummyRunLive {
            id: r.id, state: r.state, start_ms: r.start_ms, elapsed_ms: r.elapsed_ms, damage: r.damage, hits: r.hits, crit: r.crit,
            q: r.q, skills, per_second: r.per_second, skill_series, target, buffs, shard_hits: r.shard_hits,
            shards: r.shards.iter().map(|u| ShardLive {
                name: crate::dummy_run::SHARDS.iter().find(|s| s.0 == u.code).map_or_else(|| format!("Shard #{}", u.code), |s| s.1.to_string()),
                used: u.used,
            }).collect(),
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    pub name: String,
    pub is_boss: bool,
    /// A training dummy (set by the engine from the mob code): detailed like a boss.
    pub is_dummy: bool,
    pub max_hp: i64,
    /// Live HP when the game sent it, else -1.
    pub current_hp: i64,
    pub damage_dealt: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Fight {
    pub target: Option<Target>,
    pub target_mode: String,
    pub battle_time_ms: i64,
    pub rows: Vec<PlayerRow>,
}

impl Fight {
    /// A boss or a training dummy: the targets with everyone's totals, skills and hit-quality counts.
    pub fn detailed(&self) -> bool {
        self.target.as_ref().is_some_and(|t| t.is_boss || t.is_dummy)
    }

    pub fn from_dps(d: &DpsData) -> Self {
        let mut rows: Vec<PlayerRow> = d
            .map
            .iter()
            // Party members who did nothing (roster placeholders) are not rows.
            .filter(|(_, p)| p.amount > 0.0 || p.heal_amount > 0.0)
            .map(|(&id, p)| {
                let known = !p.nickname.is_empty() && p.nickname != id.to_string();
                PlayerRow {
                    id,
                    name: if known { p.nickname.clone() } else { String::new() },
                    job: english_job(&p.job),
                    dps: p.dps,
                    damage: p.amount,
                    share: p.damage_contribution,
                    hps: p.hps,
                    heal: p.heal_amount,
                    combat_power: p.combat_power,
                    gear_score: p.gear_score,
                    is_you: d.local_player_id == Some(id as i64),
                    in_party: d.local_player_id == Some(id as i64),
                    is_others: p.is_others,
                    damage_taken: 0,
                    hits_taken: 0,
                    deaths: 0,
                    death_times: Vec::new(),
                    revive_times: Vec::new(),
                    hits: 0,
                    crit_rate: 0.0,
                    active_ms: 0,
                    buffs: Vec::new(),
                    skills: Vec::new(),
                    q: None,
                    heal_skills: Vec::new(),
                }
            })
            .collect();
        rows.sort_by(|a, b| b.damage.total_cmp(&a.damage).then(a.id.cmp(&b.id)));
        let target = (d.target_id != 0 || !d.target_name.is_empty()).then(|| Target {
            name: d.target_name.clone(),
            is_boss: d.target_is_boss,
            is_dummy: false,
            max_hp: d.target_max_hp,
            current_hp: d.target_current_hp,
            damage_dealt: d.target_total_damage,
        });
        Fight { target, target_mode: d.target_mode.clone(), battle_time_ms: d.battle_time, rows }
    }

    /// Marks the rows of your party, given the names on the game's party roster.
    pub fn mark_party<'a>(&mut self, members: impl IntoIterator<Item = &'a String>) {
        let names: std::collections::HashSet<&str> = members.into_iter().map(String::as_str).collect();
        for r in &mut self.rows {
            r.in_party = r.is_you || (!r.name.is_empty() && names.contains(r.name.as_str()));
        }
    }

    /// Keeps only you and your party, with each share of the party's damage.
    pub fn keep_party(&mut self) {
        self.rows.retain(|r| r.in_party && !r.is_others);
        let total: f64 = self.rows.iter().map(|r| r.damage).sum();
        for r in &mut self.rows {
            r.share = if total > 0.0 { r.damage / total * 100.0 } else { 0.0 };
        }
    }

    /// Keeps only your row, at 100% (none while the meter doesn't know you yet).
    pub fn keep_me(&mut self) {
        self.rows.retain(|r| r.is_you && !r.is_others);
        for r in &mut self.rows {
            r.share = 100.0;
        }
    }

    /// Fills the skill breakdown of the rows named in `entries` (the calculator's per-skill details,
    /// one list per target): summed per skill over the targets, biggest first, top `TOP_SKILLS`.
    pub fn attach_skills(&mut self, entries: &[DetailSkillEntry]) {
        for row in &mut self.rows {
            let skills = sum_skills(entries, row.id, row.damage);
            if !skills.is_empty() {
                row.skills = skills;
            }
        }
    }

    /// Every row's buffs (`crate::buffs::by_player`).
    pub fn add_buffs(&mut self, buffs: &std::collections::HashMap<i32, Vec<crate::buffs::BuffUp>>) {
        for row in &mut self.rows {
            if let Some(b) = buffs.get(&row.id) {
                row.buffs = b.clone();
            }
        }
    }

    /// Every row's active time from its own active ms by actor (`active_by_actor`).
    pub fn add_active(&mut self, active: &std::collections::HashMap<i32, i64>) {
        for row in &mut self.rows {
            row.active_ms = active.get(&row.id).copied().unwrap_or(0);
        }
    }

    /// Every row's hit count and crit rate over all its skills (`entries`: everyone's, every target).
    pub fn add_totals(&mut self, entries: &[DetailSkillEntry]) {
        for row in &mut self.rows {
            let (mut hits, mut direct, mut crit) = (0, 0, 0);
            let mut q = HitCounts::default();
            for e in entries.iter().filter(|e| e.actor_id == row.id) {
                hits += e.time;
                q.add(e);
                if !e.is_dot {
                    direct += e.time;
                    crit += e.crit;
                }
            }
            row.hits = hits;
            row.q = (hits > 0).then_some(q);
            row.crit_rate = if direct > 0 { crit as f64 / direct as f64 } else { 0.0 };
        }
    }

    /// The same for healing (`heal_skills` of the details: `dmg` = amount healed, `time` = ticks).
    pub fn attach_heal_skills(&mut self, entries: &[DetailSkillEntry]) {
        for row in &mut self.rows {
            let skills = sum_skills(entries, row.id, row.heal);
            if !skills.is_empty() {
                row.heal_skills = skills;
            }
        }
    }

    /// Adds damage a player took in one fight (`actor` = row id), from the fight's combat data.
    /// Counts each player's deaths in a boss fight (A2Tools' `TargetDetailsResponse::deaths`, ids as the rows use them).
    pub fn add_deaths(&mut self, deaths: &[crate::entity::details_context::DeathPoint]) {
        for d in deaths {
            if let Some(r) = self.rows.iter_mut().find(|r| r.id == d.actor_id) {
                r.deaths += 1;
                r.death_times.push(d.ts_ms);
                r.revive_times.push(d.revived_ms);
            }
        }
    }

    pub fn add_taken(&mut self, actor: i32, damage: i64, hits: i32) {
        if let Some(r) = self.rows.iter_mut().find(|r| r.id == actor) {
            r.damage_taken += damage;
            r.hits_taken += hits;
        }
    }
}

fn sum_skills(entries: &[DetailSkillEntry], actor: i32, total: f64) -> Vec<SkillRow> {
    let mut by: HashMap<(i32, bool), (String, i64, i32, i32, i32, HitCounts)> = HashMap::new();
    for e in entries.iter().filter(|e| e.actor_id == actor) {
        let v = by.entry((e.code, e.is_dot)).or_insert_with(|| (e.name.clone(), 0, 0, 0, 0, HitCounts::default()));
        v.1 += e.dmg as i64;
        v.2 += e.time;
        v.3 += e.crit;
        v.4 += e.casts;
        v.5.add(e);
    }
    let mut skills: Vec<SkillRow> = by
        .into_iter()
        .filter(|(_, v)| v.1 > 0)
        .map(|((code, dot), (name, amount, hits, crit, casts, q))| SkillRow {
            name: if name.is_empty() { format!("#{code}") } else { name },
            damage: amount,
            hits,
            casts,
            crit_rate: if hits > 0 && !dot { crit as f64 / hits as f64 } else { 0.0 },
            share: if total > 0.0 { amount as f64 / total } else { 0.0 },
            dot,
            icon: skill_icon(code),
            q: (!dot).then_some(q),
        })
        .collect();
    skills.sort_by(|a, b| b.damage.cmp(&a.damage).then_with(|| a.name.cmp(&b.name)));
    skills.truncate(TOP_SKILLS);
    skills
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::entity::personal_data::PersonalData;

    fn entry(actor_id: i32, code: i32, name: &str, dmg: i32, time: i32, crit: i32, is_dot: bool) -> DetailSkillEntry {
        serde_json::from_value(serde_json::json!({
            "actorId": actor_id, "code": code, "name": name, "time": time, "dmg": dmg, "multiHitCount": 0,
            "multiHitDamage": 0, "crit": crit, "parry": 0, "back": 0, "perfect": 0, "double": 0, "regen": 0, "isDot": is_dot
        }))
        .unwrap()
    }

    fn dps() -> DpsData {
        let mut d = DpsData::new();
        d.local_player_id = Some(7);
        d.target_id = 99;
        d.target_name = "Training Scarecrow".into();
        d.battle_time = 12_000;
        let mut me = PersonalData::with_job("7".into(), "검성".into()); // name not sent yet: the id
        me.amount = 300.0;
        let mut other = PersonalData::with_job("Them".into(), "정령성".into());
        other.amount = 500.0;
        d.map.insert(7, me);
        d.map.insert(8, other);
        d.map.insert(9, PersonalData::new("Idle".into())); // roster placeholder
        d
    }

    #[test]
    fn rows_sorted_by_damage_with_english_classes_and_no_placeholders() {
        let f = Fight::from_dps(&dps());
        let rows: Vec<_> = f.rows.iter().map(|r| (r.name.as_str(), r.job.as_str(), r.is_you)).collect();
        assert_eq!(rows, [("Them", "Spiritmaster", false), ("", "Gladiator", true)]);
        assert_eq!((f.target.unwrap().name.as_str(), f.battle_time_ms), ("Training Scarecrow", 12_000));
    }

    #[test]
    fn totals_count_every_hit_and_crits_of_direct_hits_only() {
        let mut f = Fight::from_dps(&dps());
        f.add_totals(&[
            entry(7, 1, "Slash", 100, 4, 2, false),
            entry(7, 2, "Bleed", 50, 6, 3, true), // DoT: hits counted, crits not
            entry(8, 1, "Bolt", 500, 5, 0, false),
        ]);
        let t: Vec<_> = f.rows.iter().map(|r| (r.id, r.hits, r.crit_rate)).collect();
        assert_eq!(t, [(8, 5, 0.0), (7, 10, 0.5)]);
    }

    fn q_entry(actor_id: i32, code: i32, time: i32, back: i32, frontal: i32, perfect: i32, double: i32, multi: i32, multi_hits: i32, is_dot: bool) -> DetailSkillEntry {
        let mut e = entry(actor_id, code, "S", 100, time, 0, is_dot);
        (e.back, e.frontal, e.perfect, e.double, e.multi_hit_count, e.multi_hit_hits) = (back, frontal, perfect, double, multi, multi_hits);
        e
    }

    #[test]
    fn snapshot_forwards_hit_quality_counts() {
        let mut f = Fight::from_dps(&dps());
        let list = [
            q_entry(7, 1, 10, 2, 8, 3, 1, 4, 9, false),
            q_entry(7, 1, 5, 1, 4, 0, 2, 0, 0, false), // same skill, another target
            q_entry(7, 2, 6, 0, 6, 0, 0, 0, 0, true),  // DoT: not in the counts
            q_entry(8, 3, 4, 0, 0, 1, 0, 0, 0, false),
        ];
        f.add_totals(&list);
        f.attach_skills(&list);
        let me = f.rows.iter().find(|r| r.id == 7).unwrap();
        assert_eq!(me.q, Some(HitCounts { direct: 15, back: 3, front: 12, perfect: 3, double: 3, multi: 4, multi_hits: 9 }));
        let slash = me.skills.iter().find(|s| !s.dot).unwrap();
        assert_eq!(slash.q, Some(HitCounts { direct: 15, back: 3, front: 12, perfect: 3, double: 3, multi: 4, multi_hits: 9 }));
        assert_eq!(me.skills.iter().find(|s| s.dot).unwrap().q, None);
        assert_eq!(f.rows.iter().find(|r| r.id == 8).unwrap().q.map(|q| (q.direct, q.perfect)), Some((4, 1)));
        let json = serde_json::to_value(&f).unwrap();
        assert_eq!(json["rows"][1]["q"]["multiHits"], 9, "camelCase in the update");
    }

    #[test]
    fn rows_off_a_detailed_target_have_no_q_in_json() {
        let f = Fight::from_dps(&dps());
        let json = serde_json::to_value(&f).unwrap();
        assert!(json["rows"][0].get("q").is_none(), "absent, never null");
    }

    #[test]
    fn dummy_target_counts_as_detailed() {
        let mut f = Fight::from_dps(&dps());
        assert!(!f.detailed());
        f.target.as_mut().unwrap().is_dummy = true;
        assert!(f.detailed());
        let json = serde_json::to_value(&f).unwrap();
        assert_eq!(json["target"]["isDummy"], true);
        f.target.as_mut().unwrap().is_dummy = false;
        f.target.as_mut().unwrap().is_boss = true;
        assert!(f.detailed());
    }

    #[test]
    fn active_time_is_the_union_of_hit_windows_within_the_fight_without_dots() {
        let mut a = entry(7, 1, "Slash", 100, 4, 0, false);
        a.hit_timestamps = vec![1_000, 1_500, 2_500, 10_000]; // 1.0-4.5 s, then 10-12 s
        let mut b = entry(7, 2, "Bleed", 50, 3, 0, true);
        b.hit_timestamps = vec![6_000, 7_000, 8_000]; // a DoT: not active
        let mut c = entry(8, 1, "Bolt", 500, 2, 0, false);
        c.hit_timestamps = vec![500, 11_500]; // 0.5-2.5 s clipped from 1 s, 11.5 s clipped at 12 s
        let m = active_by_actor(&[a, b, c], 1_000, 12_000);
        assert_eq!(m.get(&7), Some(&(3_500 + 2_000)));
        assert_eq!(m.get(&8), Some(&(1_500 + 500)));
        let mut f = Fight::from_dps(&dps());
        f.add_active(&m);
        let got: Vec<_> = f.rows.iter().map(|r| (r.id, r.active_ms)).collect();
        assert_eq!(got, [(8, 2_000), (7, 5_500)]);
    }

    #[test]
    fn deaths_are_counted_per_row_and_unknown_ids_ignored() {
        use crate::entity::details_context::DeathPoint;
        let mut f = Fight::from_dps(&dps());
        f.add_deaths(&[
            DeathPoint { actor_id: 7, ts_ms: 3_000, revived_ms: Some(9_000) },
            DeathPoint { actor_id: 7, ts_ms: 11_000, revived_ms: None },
            DeathPoint { actor_id: 8, ts_ms: 5_000, revived_ms: None },
            DeathPoint { actor_id: 42, ts_ms: 5_000, revived_ms: None }, // not a row
        ]);
        let d: Vec<_> = f.rows.iter().map(|r| (r.id, r.deaths, r.death_times.clone(), r.revive_times.clone())).collect();
        assert_eq!(d, [(8, 1, vec![5_000], vec![None]), (7, 2, vec![3_000, 11_000], vec![Some(9_000), None])]);
    }

    #[test]
    fn skills_are_summed_over_targets_per_row() {
        let mut f = Fight::from_dps(&dps());
        f.attach_skills(&[
            entry(7, 1, "Slash", 120, 2, 1, false),
            entry(7, 1, "Slash", 80, 2, 0, false), // same skill on a second target
            entry(7, 2, "", 100, 5, 0, true),
            entry(8, 3, "Fire", 500, 1, 1, false),
        ]);
        let me = f.rows.iter().find(|r| r.id == 7).unwrap();
        assert_eq!(me.skills.len(), 2);
        assert_eq!((me.skills[0].name.as_str(), me.skills[0].damage, me.skills[0].hits, me.skills[0].crit_rate), ("Slash", 200, 4, 0.25));
        assert_eq!((me.skills[1].name.as_str(), me.skills[1].dot, me.skills[1].crit_rate), ("#2", true, 0.0));
        assert!((me.skills[0].share - 2.0 / 3.0).abs() < 1e-9);
        assert_eq!(f.rows.iter().find(|r| r.id == 8).unwrap().skills[0].name, "Fire");
    }

    #[test]
    fn party_only_keeps_you_and_members_and_reshares() {
        let mut d = dps();
        let mut stranger = PersonalData::new("Stranger".into());
        stranger.amount = 200.0;
        d.map.insert(10, stranger);
        let mut f = Fight::from_dps(&d);
        f.mark_party([&"Them".to_string()]);
        assert_eq!(f.rows.iter().filter(|r| r.in_party).count(), 2);
        f.keep_party();
        let rows: Vec<_> = f.rows.iter().map(|r| (r.id, r.share)).collect();
        assert_eq!(rows, [(8, 62.5), (7, 37.5)]);
    }

    #[test]
    fn dummy_run_named_with_shares_and_every_skill() {
        use crate::dummy_run::{Arm, DummyRun, Goal, Hit};
        let mut r = DummyRun::default();
        r.set_dummies(&[500], None);
        r.arm(Arm { goal: Goal::Time(None), id: 1 });
        for k in 0..15 {
            r.hit(Hit { actor: 7, target: 500, skill: 11_000_000 + k, dmg: 100, crit: k == 0, ts: 1_000 + k as i64, ..Default::default() }, 7);
        }
        r.hit(Hit { actor: 7, target: 500, skill: 99, dot: true, dmg: 500, ts: 1_100, ..Default::default() }, 7);
        let live = DummyRunLive::from_run(r.live(2_000).unwrap(), |c| if c == 99 { String::new() } else { "Slash".into() }, "Training Scarecrow".into(), Vec::new());
        assert_eq!(live.skills.len(), 16, "every skill, no TOP_SKILLS cut");
        assert_eq!((live.skills[0].name.as_str(), live.skills[0].dot, live.skills[0].q), ("#99", true, None));
        assert!((live.skills[0].share - 0.25).abs() < 1e-9);
        let json = serde_json::to_value(&live).unwrap();
        assert_eq!((json["state"].as_str(), json["elapsedMs"].as_i64(), json["perSecond"][0].as_i64()), (Some("running"), Some(1_000), Some(2_000)));
    }

    fn run_with(hits: &[(i32, i64, i64)]) -> crate::dummy_run::RunState {
        use crate::dummy_run::{Arm, DummyRun, Goal, Hit};
        let mut r = DummyRun::default();
        r.set_dummies(&[500], None);
        r.arm(Arm { goal: Goal::Time(None), id: 1 });
        for &(skill, dmg, ts) in hits {
            r.hit(Hit { actor: 7, target: 500, skill, dmg, ts, ..Default::default() }, 7);
        }
        r.live(hits.last().map_or(0, |h| h.2) + 1).unwrap()
    }

    #[test]
    fn skill_series_keeps_8_and_sums_the_rest_into_other() {
        let hits: Vec<_> = (0..10).map(|k| (100 + k, 1_000 - k as i64 * 10, 1_000 + k as i64 * 1_000)).collect();
        let r = run_with(&hits);
        let s = skill_series(&r.skills, &|c| format!("S{c}"), r.per_second.len());
        assert_eq!(s.len(), SKILL_SERIES + 1);
        assert_eq!(s[0].name, "S100");
        assert_eq!(s[SKILL_SERIES].name, OTHER);
        assert!(s.iter().all(|x| x.values.len() == r.per_second.len()), "padded to the run's seconds");
        for i in 0..r.per_second.len() {
            assert_eq!(s.iter().map(|x| x.values[i]).sum::<i64>(), r.per_second[i], "second {i}");
        }
        assert_eq!(s[SKILL_SERIES].values.iter().sum::<i64>(), 920 + 910);
    }

    #[test]
    fn skill_series_merges_one_name() {
        let r = run_with(&[(1, 100, 1_000), (2, 50, 1_500), (3, 10, 2_000)]);
        let s = skill_series(&r.skills, &|c| if c == 3 { String::new() } else { "Slash".into() }, r.per_second.len());
        let names: Vec<_> = s.iter().map(|x| (x.name.as_str(), x.values.clone())).collect();
        assert_eq!(names, [("Slash", vec![150, 0]), ("#3", vec![0, 10])]);
    }

    #[test]
    fn skill_series_order_is_stable_on_ties() {
        let r = run_with(&[(2, 100, 1_000), (1, 100, 1_100)]);
        let s = skill_series(&r.skills, &|c| if c == 1 { "B".into() } else { "A".into() }, r.per_second.len());
        assert_eq!(s.iter().map(|x| x.name.as_str()).collect::<Vec<_>>(), ["A", "B"]);
        let json = serde_json::to_value(DummyRunLive::from_run(r, |_| "A".into(), String::new(), Vec::new())).unwrap();
        assert_eq!(json["skillSeries"][0]["values"][0].as_i64(), Some(200));
        assert_eq!(json["shardHits"].as_i64(), Some(0));
    }

    #[test]
    fn a_runs_shards_are_named_and_sent() {
        use crate::dummy_run::{Arm, DummyRun, Goal, Hit};
        let mut r = DummyRun::default();
        r.set_dummies(&[500], None);
        r.arm(Arm { goal: Goal::Time(None), id: 1 });
        r.shard_stack(3, 533_460_006, 50, 900);
        r.hit(Hit { actor: 7, target: 500, skill: 1, dmg: 10, shard: true, ts: 1_000, ..Default::default() }, 7);
        r.shard_stack(3, 533_460_006, 49, 1_100);
        r.shard_stack(4, 533_460_099, 10, 1_150); // not a shard code we know: only ever handed known ones
        let json = serde_json::to_value(DummyRunLive::from_run(r.live(1_200).unwrap(), |_| "A".into(), String::new(), Vec::new())).unwrap();
        assert_eq!(json["shards"], serde_json::json!([{ "name": "Abyssal Power Shard", "used": 1 }]));
        assert_eq!(json["shardHits"].as_i64(), Some(1));
    }

    #[test]
    fn run_buffs_take_the_timers_consumables_and_keep_the_rest() {
        use crate::buffs::BuffUp;
        use crate::dummy_run::Consumable;
        let b = |name: &str, kind: &'static str, up_ms: i64| BuffUp { id: 1, name: name.into(), up_ms, own: true, kind, icon: None };
        let fight = vec![b("Noble Aura", "buff", 50_000), b("Attack Scroll", "scroll", 2_000), b("Crit Dish", "food", 60_000)];
        let cons = vec![
            Consumable { id: 22_100_001, name: "Attack Scroll".into(), kind: "scroll", icon: None, up_ms: 59_000 },
            Consumable { id: 20_100_001, name: "Brief Potion".into(), kind: "potion", icon: None, up_ms: 300 }, // under 2% of 60 s
        ];
        let got = run_buffs(fight, &cons, 60_000);
        let names: Vec<_> = got.iter().map(|x| (x.name.as_str(), x.up_ms)).collect();
        assert_eq!(names, [("Crit Dish", 60_000), ("Attack Scroll", 59_000), ("Noble Aura", 50_000)], "scrolls and food first, the fight's food kept when no timer knows it");
        assert!(got[1].own);
    }

    #[test]
    fn ludra_sanctuary_bosses_are_bosses() {
        // Eternal Ludra Easy / Hard and their mini-bosses: missing from the older NPC table, so "Bosses" showed nothing (PR #230).
        let lookup = crate::i18n::lookup::NpcLookup::new();
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("data/i18n/npcs");
        lookup.load_from_json(&std::fs::read_to_string(dir.join("en.json")).unwrap());
        for code in [2301038, 2300290, 2301030, 2301031, 2301032, 2300282, 2300283, 2300284] {
            assert!(lookup.is_boss(code) && !lookup.is_training_dummy(code), "{code}");
        }
    }

    #[test]
    fn keep_me_keeps_only_your_row_at_100() {
        let mut f = Fight::from_dps(&dps());
        f.keep_me();
        let rows: Vec<_> = f.rows.iter().map(|r| (r.id, r.share)).collect();
        assert_eq!(rows, [(7, 100.0)]);
        let mut none = Fight::from_dps(&{ let mut d = dps(); d.local_player_id = None; d });
        none.keep_me();
        assert!(none.rows.is_empty(), "you not known yet: no rows");
    }

    #[test]
    fn healing_skills_and_damage_taken() {
        let mut d = dps();
        d.map.get_mut(&7).unwrap().heal_amount = 400.0;
        let mut f = Fight::from_dps(&d);
        f.attach_heal_skills(&[entry(7, 5, "Recovery", 300, 3, 0, false), entry(7, 6, "Regen", 100, 10, 0, true)]);
        let me = f.rows.iter().find(|r| r.id == 7).unwrap();
        assert_eq!(me.heal_skills.iter().map(|s| (s.name.as_str(), s.damage)).collect::<Vec<_>>(), [("Recovery", 300), ("Regen", 100)]);
        assert!(me.skills.is_empty());
        f.add_taken(7, 900, 3);
        f.add_taken(7, 100, 1);
        f.add_taken(42, 5, 1); // not a row
        let me = f.rows.iter().find(|r| r.id == 7).unwrap();
        assert_eq!((me.damage_taken, me.hits_taken), (1000, 4));
    }

    #[test]
    fn skill_icons_resolve_like_a2tools() {
        assert_eq!(skill_icon(10000000), None); // a basic attack
        assert_eq!(skill_icon(11000012), None); // a class auto attack
        // The table's smallest key outside the prefixes skill_icon leaves out on purpose (1000 / 1699 basic attacks, 30
        // theostones): `keys().next()` was a random key, so the test failed whenever it drew "1699" (beta run of 2027-01-01).
        let mut keys: Vec<&String> = icon_table().keys().filter(|k| !["1000", "1699"].contains(&k.as_str()) && !k.starts_with("30")).collect();
        keys.sort();
        let table_key = keys[0].clone();
        let code: i32 = format!("{table_key}0101").parse().unwrap();
        assert_eq!(skill_icon(code), icon_table().get(&table_key).cloned());
        assert_eq!(skill_icon(30001050), Some("Icon_Item_Usable_Godstone_WP_r_005".into())); // theostone 05
    }

    #[test]
    fn unknown_job_text_is_kept() {
        assert_eq!(english_job(""), "");
        assert_eq!(english_job("권성"), "Brawler");
    }

    #[test]
    fn no_target_without_one() {
        assert_eq!(Fight::from_dps(&DpsData::new()).target, None);
    }
}

/// A hit keeps its player "active" this long: a longer gap between two hits is time not hitting the boss.
pub const ACTIVE_WINDOW_MS: i64 = 2_000;

/// Per actor, the time spent hitting (ms) between `start` and `end` (A2Tools' details: ms from the fight's first hit): the union of [hit, hit + ACTIVE_WINDOW_MS]
/// over every direct hit (DoT ticks left out: a DoT ticks on its own). From A2Tools' full target details.
pub fn active_by_actor(skills: &[DetailSkillEntry], start: i64, end: i64) -> std::collections::HashMap<i32, i64> {
    let mut by: std::collections::HashMap<i32, Vec<i64>> = std::collections::HashMap::new();
    for s in skills.iter().filter(|s| !s.is_dot) {
        by.entry(s.actor_id).or_default().extend(s.hit_timestamps.iter().copied());
    }
    by.into_iter().map(|(id, mut ts)| {
        ts.sort_unstable();
        let (mut total, mut covered_to) = (0i64, i64::MIN);
        for t in ts {
            let (a, b) = (t.max(start).max(covered_to), (t + ACTIVE_WINDOW_MS).min(end));
            if b > a { total += b - a; }
            covered_to = covered_to.max(t + ACTIVE_WINDOW_MS);
        }
        (id, total)
    }).collect()
}
