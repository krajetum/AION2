//! Starts the vendored A2Tools pipeline (capture → dispatcher → storage → calculator)
//! the way A2Tools' `app.rs` does, without its windows, settings, uploads or plugins.
//! Written for the AION 2 Companion; GPL-3.0 like the rest of this crate.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use parking_lot::Mutex;
use serde::Serialize;

use crate::arena::{ArenaMatch, build_match};
use crate::capture::combat_port_detector::CombatPortDetector;
use crate::capture::field_bosses::FIELD_BOSSES;
use crate::capture::pcap_capturer::PcapCapturer;
use crate::combat::capture_dispatcher::CaptureDispatcher;
use crate::combat::data_storage::{DataStorage, is_open_world_map};

/// The Abyss's map id (the field-boss map `01 91` that lists its bosses; `src/domain/arena.ts` KNOWN_MAPS).
const ABYSS_MAP: i32 = 20;
/// Chaotic Outer Reshanta (the outer Abyss, gear equalized; named by the player 2026-11-24): open like the Abyss
/// (20, Chaotic Lower Reshanta), never a match.
const OUTER_ABYSS_MAP: i32 = 23;
/// Instance dungeons (Krao Cave 600001 … Ferocious Horn Den 600093): never an arena match or a PvP kill.
fn is_dungeon_map(map: i32) -> bool { (600_000..700_000).contains(&map) }
use crate::combat::dps_calculator::DpsCalculator;
use crate::combat::ping_tracker::PingTracker;
use crate::i18n::lookup::{NpcLookup, SkillLookup};
use crate::platform;
use crate::snapshot::{Fight, english_job};

/// How often to ask whether the game window is open (it is a window list, not free).
const GAME_CHECK_MS: i64 = 5_000;

/// English names and the DoT list ship inside the binary: no data folder to install.
pub fn load_names() -> (Arc<SkillLookup>, Arc<NpcLookup>) {
    let skills = SkillLookup::new();
    skills.load_from_json(include_str!("../data/i18n/skills/en.json"));
    let npcs = NpcLookup::new();
    npcs.load_from_json(include_str!("../data/i18n/npcs/en.json"));
    (Arc::new(skills), Arc::new(npcs))
}

pub fn dot_skill_ids() -> HashSet<i32> {
    serde_json::from_str::<Vec<i32>>(include_str!("../data/dot_skill_ids.json")).unwrap_or_default().into_iter().collect()
}

pub fn new_storage() -> Arc<DataStorage> {
    let storage = Arc::new(DataStorage::new());
    storage.set_abnormal_stack_limits(crate::capture::abnormal::stack_limits(include_str!("../data/abnormals.json")));
    storage
}

/// What the DPS tab shows: where the capture is, and the current fight.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Update {
    /// "no-capture" | "waiting-game" | "searching" | "connected"
    pub status: &'static str,
    pub message: String,
    pub port: Option<u16>,
    pub device: Option<String>,
    pub ping_ms: Option<i32>,
    /// Segments resent on the game connection over the last minute, % (`netstats.rs`): the loss, at most.
    pub loss_pct: Option<f64>,
    pub paused: bool,
    /// `who == "party"`, for older code paths (the rows are never filtered here).
    pub party_only: bool,
    /// The DPS page's filter, "all" | "party" | "me": the page and the overlay show the rows it keeps (`keepWho`).
    pub who: &'static str,
    /// "damage" | "healing" | "taken": what the rows are ranked by (the overlay follows it too).
    pub view: String,
    pub fight: Fight,
    /// The field bosses on every map the player opened since the meter started.
    pub bosses: Vec<BossTimer>,
    pub odyle: Option<Odyle>,
    /// Who you are playing, once the game has said.
    pub profile: Option<Profile>,
    /// The last arena match, once one has ended (a map load after PvP hits in an instance).
    pub arena: Option<ArenaMatch>,
    /// Where you are, from the last record that said (map loads, teleports, your buffs).
    pub position: Option<crate::position::SelfPosition>,
    /// On a mount or gliding: your position does not come then (`position.rs`).
    pub travel: crate::position::Travel,
    /// Hidden cubes in view (learned codes) and opened since the meter started.
    pub cubes: crate::cubes::Cubes,
    /// Packets lost since the start because the parser fell behind the capture (crowded fights).
    pub lost_packets: u64,
    /// Your mob kills that gave soul points since the meter started, with the mob's name.
    pub souls: Vec<SoulDrop>,
    /// Your gathers since the meter started (the last 300): item, amount, where.
    pub gathers: Vec<crate::gather::Gather>,
    /// Your pet collection, from the last time the game's Pets menu opened since the meter started.
    pub pets: Option<crate::pets::Collection>,
    /// Your Genus Insight lines, from the same record as the pets, and the preset switched to since.
    pub genus: Option<crate::genus::Genus>,
    /// Your currencies, on the character they are of.
    pub wallet: Option<crate::currencies::Wallet>,
    /// The duty board, duty and command redeems with what they gave, merchant purchases, today's mob Kina.
    pub missions: Option<crate::missions::Missions>,
    /// Every soul point gain since the meter started (the collection counts these; `souls` only the placed ones).
    pub soul_gains: Vec<crate::souls::Gain>,
    /// Your loots since the meter started (the item and where the mob died), with the mob's name.
    pub loots: Vec<LootDrop>,
    /// Your PvP kills and deaths since the meter started (the last 50).
    pub kills: Vec<crate::kills::Kill>,
    /// When enemy players died in the last 10 minutes: a kill your party made gives you Abyss Points too, though you
    /// never hit them (AP today, `src/domain/wallet.ts`).
    pub pvp_deaths: Vec<i64>,
    /// The Training Dummy run armed, going or just ended (`dummy_run.rs`), none while idle.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dummy_run: Option<crate::snapshot::DummyRunLive>,
    /// Each of your skills' last cast with its cooldown (`cooldowns.rs`), with the skill's name and icon.
    pub cooldowns: Vec<crate::snapshot::Cooldown>,
    /// Your timed buffs on now (`buff_timers.rs`), named and with icons as the DPS Log's buffs.
    pub buff_timers: Vec<crate::snapshot::BuffTimer>,
}

/// A field boss as the map the player opened shows it (`capture::boss_map`).
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BossTimer {
    pub map_id: u32,
    /// The game's world-map boss id.
    pub boss_id: u32,
    pub name: String,
    pub up: bool,
    /// Unix ms: since when it is up, or when it returns; 0 when the game gave none.
    pub time_ms: i64,
    /// When the map was read.
    pub seen_ms: i64,
    /// Where it stands (game units), only while it is up.
    pub pos: Option<[f32; 3]>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Odyle {
    pub basic: u32,
    pub charged: u32,
    /// The character it is, once the game has said.
    pub owner: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub name: String,
    pub server_id: u16,
    pub job: String,
    pub level: Option<u32>,
    pub gear_score: Option<i32>,
    pub combat_power: Option<i64>,
}

/// A kill of yours that gave soul points, with the mob's code and name when its spawn was seen.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SoulDrop {
    #[serde(flatten)]
    pub kill: crate::souls::SoulKill,
    pub mob_code: Option<i32>,
    /// Empty when the spawn was not seen (the mob was there before the meter ran).
    pub mob: String,
}

/// An item a mob you killed dropped for you, with the mob's code and name when its spawn was seen.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LootDrop {
    #[serde(flatten)]
    pub loot: crate::souls::Loot,
    pub mob_code: Option<i32>,
    pub mob: String,
}

/// The map the PvP hits are on, and the players' names seen while there (a map load hands out new ids).
#[derive(Default)]
struct ArenaWatch {
    zone: u64,
    map: Option<i32>,
    names: HashMap<i32, String>,
    last: Option<ArenaMatch>,
    /// When the zone of the match being watched began (its line-up comes after).
    zone_since_ms: i64,
    /// Your entity ids in this zone: the match is built after the next map load, which gives you a new one.
    me_ids: Vec<i32>,
    /// Your name as read in this zone: the next map load forgets it until your self record comes again, and
    /// without it the line-up gives no sides (battlefield of 2026-11-24: every healer on you an "opponent").
    me_name: Option<String>,
}

/// What the engine reads of a boss fight at most once a second (copies every hit's time and buff segment).
#[derive(Default)]
struct BossDetails {
    target: i32,
    at: i64,
    deaths: Vec<crate::entity::details_context::DeathPoint>,
    active: HashMap<i32, i64>,
    buffs: HashMap<i32, Vec<crate::buffs::BuffUp>>,
}

pub struct Engine {
    storage: Arc<DataStorage>,
    npcs: Arc<NpcLookup>,
    skills: Arc<SkillLookup>,
    calc: Mutex<DpsCalculator>,
    /// (boss_maps_since count, the timers it gave)
    bosses: Mutex<(u64, Vec<BossTimer>)>,
    arena: Mutex<ArenaWatch>,
    ports: Arc<CombatPortDetector>,
    ping: Arc<PingTracker>,
    paused: Arc<AtomicBool>,
    /// Whose rows: 0 everyone, 1 you and your party, 2 only you (`set_who`).
    who: std::sync::atomic::AtomicU8,
    view: Mutex<String>,
    /// Rows whose skill breakdown is open in the UI: only these get per-skill details.
    watched: Mutex<Vec<i32>>,
    capturer: Option<PcapCapturer>,
    capture_error: Option<String>,
    /// (last check ms, game window open)
    game: Mutex<(i64, bool)>,
    /// (deaths read up to this time, the kills and deaths found)
    kills: Mutex<(i64, Vec<crate::kills::Kill>)>,
    /// The boss's full details read at most once a second.
    boss_details: Mutex<BossDetails>,
}

impl Engine {
    /// Loads Npcap/libpcap, opens every adapter and starts parsing. Never fails: without a
    /// capture library the engine still answers, with status "no-capture".
    pub fn start() -> Arc<Self> {
        crate::tap::install();
        let (skills, npcs) = load_names();
        let storage = new_storage();
        let ping = Arc::new(PingTracker::new());
        let ports = Arc::new(CombatPortDetector::new());
        let calc = DpsCalculator::new(storage.clone(), skills.clone(), npcs.clone(), ping.clone());
        let paused = Arc::new(AtomicBool::new(false));
        let (tx, rx) = tokio::sync::mpsc::channel(4096);

        let (capturer, capture_error) = if platform::pcap::library_available() {
            let c = PcapCapturer::new(tx, ports.clone());
            c.start();
            if c.is_running() {
                (Some(c), None)
            } else {
                (None, Some(format!("Could not start the capture. {}", platform::pcap::MISSING_HELP)))
            }
        } else {
            (None, Some(platform::pcap::MISSING_HELP.to_string()))
        };

        let mut dispatcher = CaptureDispatcher::new(storage.clone(), skills.clone(), npcs.clone(), ports.clone(), ping.clone());
        dispatcher.set_dot_skill_ids(dot_skill_ids());
        dispatcher.use_suspend_flag(paused.clone());
        std::thread::Builder::new()
            .name("meter-dispatch".into())
            .spawn(move || match tokio::runtime::Builder::new_current_thread().enable_time().build() {
                Ok(rt) => rt.block_on(dispatcher.run(rx)),
                Err(e) => tracing::error!("meter runtime failed: {e}"),
            })
            .ok();

        Arc::new(Self {
            storage,
            npcs,
            skills,
            calc: Mutex::new(calc),
            bosses: Mutex::new((0, Vec::new())),
            arena: Mutex::new(ArenaWatch::default()),
            kills: Mutex::new((crate::clock::now_ms(), Vec::new())),
            boss_details: Mutex::new(BossDetails { at: i64::MIN, ..Default::default() }),
            ports,
            ping,
            paused,
            who: std::sync::atomic::AtomicU8::new(0),
            view: Mutex::new("damage".into()),
            watched: Mutex::new(Vec::new()),
            capturer, capture_error, game: Mutex::new((i64::MIN, false)) })
    }

    /// An engine with no capture, and the parser that feeds it: for replaying a packet recording
    /// (`examples/replay.rs`). Frames go to `StreamProcessor::consume_stream`, as the live dispatcher's do.
    pub fn offline() -> (Arc<Self>, crate::capture::stream_processor::StreamProcessor) {
        crate::tap::install();
        let (skills, npcs) = load_names();
        let storage = new_storage();
        let ping = Arc::new(PingTracker::new());
        let calc = DpsCalculator::new(storage.clone(), skills.clone(), npcs.clone(), ping.clone());
        let mut processor = crate::capture::stream_processor::StreamProcessor::new(storage.clone(), skills.clone(), npcs.clone());
        processor.set_dot_skill_ids(dot_skill_ids());
        let engine = Arc::new(Self {
            storage,
            npcs,
            skills,
            calc: Mutex::new(calc),
            bosses: Mutex::new((0, Vec::new())),
            arena: Mutex::new(ArenaWatch::default()),
            kills: Mutex::new((i64::MIN, Vec::new())),
            boss_details: Mutex::new(BossDetails { at: i64::MIN, ..Default::default() }),
            ports: Arc::new(CombatPortDetector::new()),
            ping,
            paused: Arc::new(AtomicBool::new(false)),
            who: std::sync::atomic::AtomicU8::new(0),
            view: Mutex::new("damage".into()),
            watched: Mutex::new(Vec::new()),
            capturer: None,
            capture_error: Some("offline replay".into()),
            game: Mutex::new((i64::MIN, false)),
        });
        (engine, processor)
    }

    /// A map load the replay did not see (a recording started on that map, or ended before leaving it).
    pub fn note_map_load(&self, map_id: i32) {
        self.storage.note_map_load(map_id);
    }

    fn game_open(&self) -> bool {
        let now = crate::clock::now_ms();
        let mut g = self.game.lock();
        if now.saturating_sub(g.0) >= GAME_CHECK_MS || now < g.0 {
            *g = (now, platform::window_detector::find_aion2_window_title().is_some());
        }
        g.1
    }

    /// Kills and deaths from the deaths logged since the last look, read before a map load takes the
    /// PvP hits away (`arena_match`); a death is read 2.5 s late, for its killing blow to arrive.
    fn kills(&self) -> Vec<crate::kills::Kill> {
        // Your team in this arena: the line-up read since the last zone change (never another arena's).
        let since = self.arena.lock().zone_since_ms;
        let mut k = self.kills.lock();
        let Some(me) = self.storage.local_player_id().map(|id| id as i32) else { return k.1.clone() };
        let until = crate::clock::now_ms() - 2_500;
        if until <= k.0 {
            return k.1.clone();
        }
        let deaths = self.storage.deaths_between(k.0 + 1, until);
        if !deaths.is_empty() {
            let hits = self.storage.pvp_ledger();
            let s = &self.storage;
            let (line_up, fresh) = crate::roster::latest(since);
            let me_name = s.local_profile().name;
            let my_team = me_name.as_deref().filter(|_| fresh).and_then(|m| line_up.iter().find(|p| p.name == m)).map(|p| p.team);
            let team = |n: &str| my_team.is_some() && line_up.iter().any(|p| p.name == n && Some(p.team) == my_team);
            let found = if s.current_map_id().is_some_and(is_dungeon_map) { Vec::new() } else { crate::kills::find(me, &deaths, k.0, &hits, &|id| s.get_nickname(id).unwrap_or_default(),
                &|n| match s.player_server(n) { 0 => crate::roster::server_of(n), id => id }, &s.fight_roster(), &team, s.current_map_id()) };
            k.1.extend(found);
            let extra = k.1.len().saturating_sub(50);
            k.1.drain(..extra);
        }
        k.0 = until;
        k.1.clone()
    }

    /// Deaths of enemy players in the last 10 minutes (`Update::pvp_deaths`): a player (in PvP hits, or named by a
    /// spawn record: mobs are not), not you, not your party, and not of your faction when their server is known (the
    /// thousands digit of the server id: 1 Elyos, 2 Asmodian). Your party's hits on them may never reach the meter.
    fn pvp_deaths(&self) -> Vec<i64> {
        let now = crate::clock::now_ms();
        let me = self.storage.local_player_id().map(|id| id as i32);
        let players = self.storage.pvp_players();
        let party = self.storage.get_party_members();
        let my_faction = Some(self.storage.local_profile().server_id / 1000).filter(|&f| f > 0);
        self.storage
            .deaths_between(now - 600_000, now)
            .into_iter()
            .filter(|&(id, _, _)| {
                let name = self.storage.get_nickname(id);
                let server = name.as_deref().map_or(0, crate::roster::server_of);
                Some(id) != me
                    && (players.contains(&id) || name.is_some())
                    && !name.as_deref().is_some_and(|n| party.contains_key(n.trim()))
                    && !(server > 0 && my_faction == Some(server / 1000))
            })
            .map(|(_, at, _)| at)
            .collect()
    }

    pub fn update(&self) -> Update {
        let kills = self.kills();
        let pvp_deaths = self.pvp_deaths();
        let who = self.who.load(Ordering::Relaxed);
        let view = self.view.lock().clone();
        let (fight, dummy_target) = {
            let mut calc = self.calc.lock();
            let dps = calc.get_dps();
            let mut fight = Fight::from_dps(&dps);
            if let Some(t) = fight.target.as_mut() {
                t.is_dummy = dps.target_id != 0
                    && (self.npcs.is_training_dummy(dps.target_mob_code) || self.storage.is_hp_reset_dummy(dps.target_id));
            }
            let dummy_target = fight.target.as_ref().is_some_and(|t| t.is_dummy).then_some(dps.target_id);
            fight.mark_party(self.storage.get_party_members().keys());
            // The filter (`who`) is the UI's to apply (`src/domain/meter.ts` `keepWho`): the DPS Log's records and the
            // static's uploads are built from this fight and keep every row.
            let mut targets = dps.detail_target_ids.clone();
            if targets.is_empty() && dps.target_id != 0 {
                targets.push(dps.target_id);
            }
            targets.truncate(64);
            // Damage taken: what the fight's monsters did to each player, kept per fight.
            for &t in &targets {
                if let Some(td) = self.storage.get_target_snapshot_light(t) {
                    for (&actor, ad) in &td.actors {
                        if ad.damage_received > 0 {
                            fight.add_taken(actor, ad.damage_received, ad.hits_received);
                        }
                    }
                }
            }
            // On a boss or a training dummy, every row's totals (hits, crit rate, hit quality, deaths, active time) for the DPS Log's advanced stats:
            // A2Tools' hover summary of everyone's skills; its full target details (death marks, every hit's time)
            // at most once a second, they copy every hit's timestamp.
            let boss = fight.detailed();
            let everyone: Vec<_> = if boss { targets.iter().flat_map(|&t| calc.get_hover_details(t, None).skills).collect() } else { Vec::new() };
            if boss {
                fight.add_totals(&everyone);
                if dps.target_id != 0 {
                    let mut cache = self.boss_details.lock();
                    let now = crate::clock::now_ms();
                    if cache.target != dps.target_id || now - cache.at >= 1_000 || now < cache.at {
                        let d = calc.get_target_details(dps.target_id, None);
                        let buffs = calc.live_fight_buffs(dps.target_id)
                            .map(|b| crate::buffs::by_player(&b.buffs, dps.target_id, b.duration_ms))
                            .unwrap_or_default();
                        *cache = BossDetails {
                            target: dps.target_id,
                            at: now,
                            deaths: d.deaths.unwrap_or_default(),
                            // Hit times there are ms from the fight's first hit.
                            active: crate::snapshot::active_by_actor(&d.skills, 0, d.battle_time),
                            buffs,
                        };
                    }
                    fight.add_deaths(&cache.deaths);
                    fight.add_active(&cache.active);
                    fight.add_buffs(&cache.buffs);
                }
            }
            // Per-skill details: on a boss everyone's (the DPS Log shows every player's skills), elsewhere the rows
            // opened in the UI, and always yours (the Fight Log keeps them):
            // A2Tools' hover summary for damage; healing per skill is only in the full details.
            let watched: Vec<i32> = {
                let w = self.watched.lock();
                fight.rows.iter().filter(|r| r.is_you || boss || w.contains(&r.id)).map(|r| r.id).collect()
            };
            if !watched.is_empty() {
                if view == "healing" {
                    let entries: Vec<_> = targets.iter().flat_map(|&t| calc.get_target_details(t, Some(&watched)).heal_skills).collect();
                    fight.attach_heal_skills(&entries);
                } else {
                    let entries: Vec<_> = if boss {
                        everyone.into_iter().filter(|e| watched.contains(&e.actor_id)).collect()
                    } else {
                        targets.iter().flat_map(|&t| calc.get_hover_details(t, Some(&watched)).skills).collect()
                    };
                    fight.attach_skills(&entries);
                }
            }
            (fight, dummy_target)
        };
        let dummy_run = self.dummy_run(&fight, dummy_target);
        let port = self.ports.current_port();
        let (status, message) = match (&self.capture_error, port) {
            (Some(e), _) => ("no-capture", e.clone()),
            (None, Some(p)) => ("connected", format!("Connected to the game (port {p})")),
            (None, None) if self.game_open() => ("searching", "Looking for the game connection. Fight something or change zone.".into()),
            (None, None) => ("waiting-game", "Waiting for AION 2 to start".into()),
        };
        let profile = self.profile();
        Update {
            status,
            message,
            port,
            device: self.ports.current_device(),
            ping_ms: port.and(self.ping.current_ping_ms()),
            loss_pct: port.and(crate::netstats::loss_pct(crate::clock::now_ms())),
            paused: self.paused.load(Ordering::Relaxed),
            party_only: who == 1,
            who: ["all", "party", "me"][who.min(2) as usize],
            view,
            fight,
            bosses: self.boss_timers(),
            odyle: self.storage.odyle_energy().map(|(basic, charged)| Odyle { basic, charged, owner: self.storage.odyle_owner() }),
            wallet: crate::currencies::latest(profile.as_ref().map(|p| p.name.as_str())),
            missions: crate::missions::latest(profile.as_ref().map(|p| p.name.as_str()), crate::clock::now_ms()),
            profile,
            arena: self.arena_match(),
            position: {
                crate::position::set_me(self.storage.local_player_id().map(|id| id as i32));
                crate::position::latest()
            },
            travel: crate::position::travel(),
            cubes: crate::cubes::snapshot(),
            gathers: crate::gather::snapshot(),
            dummy_run,
            cooldowns: crate::cooldowns::snapshot()
                .into_iter()
                .map(|c| crate::snapshot::Cooldown {
                    skill: c.skill,
                    name: cooldown_name(&self.skills, c.skill),
                    icon: crate::snapshot::skill_icon(c.skill as i32),
                    cast_ms: c.cast_ms,
                    cd_ms: c.cd_ms,
                })
                .collect(),
            buff_timers: crate::buff_timers::snapshot(crate::clock::now_ms())
                .into_iter()
                .map(|b| crate::snapshot::BuffTimer {
                    abnormal: b.abnormal,
                    name: crate::buffs::buff_name(b.abnormal, b.skill),
                    icon: crate::buffs::buff_icon(b.abnormal, b.skill),
                    end_ms: b.end_ms,
                    length_ms: b.length_ms,
                    stacks: b.stacks,
                    kind: crate::buffs::timer_kind(b.abnormal),
                })
                .collect(),
            souls: crate::souls::snapshot()
                .into_iter()
                .map(|kill| {
                    let mob_code = self.storage.mob_code(kill.entity);
                    let mob = mob_code.map(|c| self.npcs.get_npc_name(c)).unwrap_or_default();
                    SoulDrop { kill, mob_code, mob }
                })
                .collect(),
            pets: crate::pets::latest(),
            genus: crate::genus::latest(),
            soul_gains: crate::souls::gains(),
            loots: crate::souls::loots()
                .into_iter()
                .map(|loot| {
                    let mob_code = self.storage.mob_code(loot.entity);
                    let mob = mob_code.map(|c| self.npcs.get_npc_name(c)).unwrap_or_default();
                    LootDrop { loot, mob_code, mob }
                })
                .collect(),
            lost_packets: {
                let lost = self.capturer.as_ref().map_or(0, |c| c.dropped());
                let gaps = crate::capture::tcp_order::GAPS_SKIPPED.load(std::sync::atomic::Ordering::Relaxed);
                crate::recorder::note_capture(port, lost, gaps);
                lost
            },
            kills,
            pvp_deaths,
        }
    }

    fn boss_timers(&self) -> Vec<BossTimer> {
        let mut b = self.bosses.lock();
        if let Some((seq, maps)) = self.storage.boss_maps_since(b.0) {
            let name = |id: u32| {
                FIELD_BOSSES.iter().find(|&&(_, w)| w == id).map(|&(code, _)| self.npcs.get_npc_name(code)).filter(|n| !n.is_empty())
            };
            let timers = maps.iter().flat_map(|m| {
                m.bosses.iter().map(move |x| (m, x))
            });
            *b = (seq, timers
                .map(|(m, x)| BossTimer {
                    map_id: m.map_id,
                    boss_id: x.id,
                    name: name(x.id).unwrap_or_else(|| format!("Boss {}", x.id)),
                    up: x.up,
                    time_ms: x.time_ms,
                    seen_ms: m.seen_ms,
                    pos: x.pos,
                })
                .collect());
        }
        b.1.clone()
    }

    fn profile(&self) -> Option<Profile> {
        let p = self.storage.local_profile();
        Some(Profile {
            name: p.name.filter(|n| !n.trim().is_empty())?,
            server_id: p.server_id,
            job: p.class.map(|c| english_job(c.class_name())).unwrap_or_default(),
            level: p.level,
            gear_score: p.gear_score,
            combat_power: p.combat_power,
        })
    }

    /// Ends a match on the map load after it: PvP hits on an instance map (not the open world).
    fn arena_match(&self) -> Option<ArenaMatch> {
        let mut a = self.arena.lock();
        let zone = self.storage.zone_generations().0;
        if zone == a.zone {
            if let Some(id) = self.storage.local_player_id().map(|id| id as i32) {
                if !a.me_ids.contains(&id) {
                    a.me_ids.push(id);
                }
            }
            if let Some(n) = self.storage.local_profile().name.filter(|n| !n.trim().is_empty()) {
                a.me_name = Some(n);
            }
            for id in self.storage.pvp_players() {
                if let Some(n) = self.storage.get_nickname(id) {
                    a.names.insert(id, n);
                }
            }
            return a.last.clone();
        }
        let hits = self.storage.take_pvp_ledger();
        let map = std::mem::replace(&mut a.map, self.storage.current_map_id());
        a.zone = zone;
        let since = std::mem::replace(&mut a.zone_since_ms, crate::clock::now_ms());
        let names = std::mem::take(&mut a.names);
        let me_ids = std::mem::take(&mut a.me_ids);
        let zone_name = a.me_name.take();
        // The Abyss (map 20) is open world too, though the game data's overworld list leaves it out: its PvP
        // went into the arena log as one "match" per map load (106 opponents, 2026-10-29). Its kills and deaths
        // are in the kill history.
        // Instance dungeons (600000-699999) are PvE: a party's hits on a player-like target there made a "match"
        // (Fire Temple, 2026-11-18).
        if let Some(map_id) = map.filter(|&m| !is_open_world_map(m) && m != ABYSS_MAP && m != OUTER_ABYSS_MAP && !is_dungeon_map(m)) {
            let me: Vec<i32> = if me_ids.is_empty() { self.storage.local_player_id().map(|id| id as i32).into_iter().collect() } else { me_ids };
            let deaths = self.storage.deaths_between(i64::MIN, i64::MAX);
            let me_name = zone_name.or(self.storage.local_profile().name);
            let (line_up, teams) = crate::roster::latest(since);
            if let Some(mut m) = build_match(map_id, &hits, &me, &names, &self.storage.fight_roster(), &deaths, me_name.as_deref(), &line_up, teams) {
                let profile = self.storage.local_profile();
                for p in &mut m.players {
                    if p.server_id == 0 && !p.name.is_empty() {
                        p.server_id = self.storage.player_server(&p.name);
                    }
                    if p.server_id == 0 && !p.name.is_empty() {
                        p.server_id = crate::roster::server_of(&p.name);
                    }
                    if p.side == "you" {
                        p.level = p.level.or(profile.level.map(|l| l as i32));
                        p.gear_score = p.gear_score.or(profile.gear_score);
                        p.combat_power = p.combat_power.or(profile.combat_power);
                    }
                }
                a.last = Some(m);
            }
        }
        a.last.clone()
    }

    /// A2Tools' `reset_combat`: clear the fight, keep the connection and the names the game sent.
    pub fn reset(&self) {
        self.calc.lock().restart_target_selection(true);
        self.storage.forget_guessed_nicknames();
        self.storage.hide_party_placeholders();
    }

    /// While paused, captured packets are dropped: nothing is counted and the timer stops.
    pub fn set_paused(&self, on: bool) {
        self.paused.store(on, Ordering::Relaxed);
    }

    /// The run for this update: the dummies known (storage read before the run's lock), named skills, your buffs on the dummy.
    fn dummy_run(&self, fight: &Fight, dummy_target: Option<i32>) -> Option<crate::snapshot::DummyRunLive> {
        let mut ids = self.storage.dummy_ids();
        ids.extend(dummy_target);
        crate::dummy_run::set_dummies(&ids, crate::position::map_id());
        let now = crate::clock::now_ms();
        if crate::dummy_run::counting() { // running, or ended since the last update: its last stretch still to count
            // Your scrolls, food and potions on now (the skill squares' timers): counted by the run itself.
            let on: Vec<crate::dummy_run::OnBuff> = crate::buff_timers::snapshot(now).into_iter()
                .filter(|b| matches!(crate::buffs::timer_kind(b.abnormal), "scroll" | "food" | "potion"))
                .map(|b| crate::dummy_run::OnBuff {
                    id: b.abnormal, name: crate::buffs::buff_name(b.abnormal, b.skill), kind: crate::buffs::timer_kind(b.abnormal),
                    icon: crate::buffs::buff_icon(b.abnormal, b.skill), end_ms: b.end_ms,
                })
                .collect();
            crate::dummy_run::note_buffs(now, &on);
        }
        let run = crate::dummy_run::live(now)?;
        let on_dummy = fight.target.as_ref().filter(|t| t.is_dummy);
        let target = on_dummy.map(|t| t.name.clone()).unwrap_or_default();
        let buffs = if on_dummy.is_some() { fight.rows.iter().find(|r| r.is_you).map(|r| r.buffs.clone()).unwrap_or_default() } else { Vec::new() };
        let buffs = crate::snapshot::run_buffs(buffs, &run.consumables, run.elapsed_ms);
        Some(crate::snapshot::DummyRunLive::from_run(run, |c| cooldown_name(&self.skills, c as u32), target, buffs))
    }

    /// Whose rows to show: "party" (you and your party), "me" (only you), else everyone who hit the target.
    pub fn set_who(&self, who: &str) {
        self.who.store(match who { "party" => 1, "me" => 2, _ => 0 }, Ordering::Relaxed);
    }

    /// "damage" | "healing" | "taken"
    pub fn set_view(&self, view: &str) {
        if matches!(view, "damage" | "healing" | "taken") {
            *self.view.lock() = view.to_string();
        }
    }

    /// The rows whose per-skill breakdown the UI shows.
    pub fn watch_skills(&self, ids: Vec<i32>) {
        *self.watched.lock() = ids;
    }

    /// "bossTargets" | "mostDamage" | "mostRecent" | "lastHitByMe" | "allTargets" | "trainTargets"
    pub fn set_target_mode(&self, id: &str) {
        self.calc.lock().set_target_selection_mode(id);
    }

    /// Forget the locked connection and look for the game again (after a VPN change, say).
    pub fn reconnect(&self) {
        self.ports.reset();
        self.ping.reset();
        crate::netstats::reset();
    }

    pub fn capturing(&self) -> bool {
        self.capturer.as_ref().is_some_and(|c| c.is_running())
    }
}

/// A cast's skill name; a specialization combination the table lacks (Punishment 12092351, 2026-12-15) takes the
/// skill's own name (its id without specializations).
fn cooldown_name(skills: &crate::i18n::lookup::SkillLookup, skill: u32) -> String {
    let name = skills.lookup_skill_name(skill as i32);
    if !name.is_empty() {
        return name;
    }
    let base = crate::cooldowns::skill_base(skill);
    if base == skill { name } else { skills.lookup_skill_name((base * 10_000) as i32) }
}
