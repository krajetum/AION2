// Save-file rules: the default data and the migration of old or imported saves. Pure.
import { BOSS_LEADS, cleanBossSpots, cleanFavorites } from "./bosses.ts";
import { cleanPresets, defaultPresets, PRESET_COUNT } from "./hud.ts";
import { cleanBis } from "./bis.ts";
import { cleanKept } from "./keep.ts";
import { cleanPresets as cleanDaevanionPresets } from "./daevanion.ts";
import { cleanSkillTracker } from "./skill-tracker.ts";
import { cleanCrafting, emptyCrafting } from "./crafting.ts";
import { cleanMarks, emptyMarks } from "./codes.ts";
import { CHANNELS, cleanLeads, isTheme, LEAD_CHANNELS, SOUND_THEMES } from "./alerts.ts";
import { cleanGuild } from "./guild.ts";
import { cleanHistory, emptyHistory } from "./history.ts";
import { cleanAdvent, emptyAdvent } from "./holiday.ts";
import { cleanMap, emptyMap } from "./map.ts";
import { cleanCollections } from "./pets.ts";
import { cleanGenusAll } from "./genus.ts";
import { cleanGathering, emptyGathering } from "./gathering.ts";
import { cleanWallets } from "./wallet.ts";
import { cleanDutyRewards, cleanMissionMarks } from "./missions.ts";
import { cleanSeasonMissions } from "./season.ts";
import { patchTasks, SEED_VERSION, seedTasks } from "./seed.ts";
import type { AppData, Channel, Settings, Task } from "./types.ts";

export function defaultData(): AppData {
  return {
    version: SEED_VERSION,
    tasks: seedTasks(),
    characters: [{ id: crypto.randomUUID(), name: "Main" }],
    progress: {},
    lastReset: { daily: 0, weekly: 0, monthly: 0 },
    warned: { daily: 0, weekly: 0, monthly: 0 },
    lastCloudHour: 0,
    warnedEvent: {},
    news: [],
    lastNewsGid: "",
    bosses: [],
    bossAlerts: {},
    bis: {},
    keptLines: {},
    skillTracker: {},
    bossDefaulted: [],
    bossNames: {},
    daevanionPresets: [],
    bossFavorites: [],
    bossSpots: {},
    arena: { matches: [], maps: {}, kills: [] },
    map: emptyMap(),
    pets: {},
    genus: {},
    gathering: emptyGathering(),
    wallets: {},
    dutyRewards: {},
    missionMarks: {},
    seasonMissions: {},
    crafting: emptyCrafting(),
    undo: [],
    install: crypto.randomUUID(),
    serverId: null,
    guild: null,
    advent: emptyAdvent(),
    codes: emptyMarks(),
    drops: emptyMarks(),
    history: emptyHistory(),
    settings: {
      warnHours: { daily: 2, weekly: 12, monthly: 24 },
      quietStart: "01:00",
      quietEnd: "09:00",
      mutedUntil: 0,
      channels: Object.fromEntries(CHANNELS.map((c): [string, Channel] =>
        [c.id, { on: c.on, volume: 100, muted: false, ...(LEAD_CHANNELS.includes(c.id) && { leads: [5] }) }])),
      sound: true,
      volume: 70,
      birthdayVolume: 50,
      planMinutes: 40,
      planNextHours: 20,
      dpsOverlay: false,
      dpsIdleSeconds: 15,
      overlayFollowGame: true,
      overlayOpacity: 90,
      eventsOverlay: false,
      cubePopup: false,
      cubePopupSize: 1,
      bossOverlay: false,
      bossOverlayLead: 5,
      netOverlay: false,
      skillOverlay: false,
      skillSquareSize: 44,
      skillOverlayMode: "combat",
      meterWho: "all",
      soulPopup: true,
      soulPopupSize: 1,
      soulPopupSeconds: 3,
      radar: false,
      radarRange: 100,
      radarMap: true,
      sumKina: false,
      followPlaying: false,
      radarRound: true,
      overlayPresets: defaultPresets(),
      overlayPreset: 0,
      crowdShare: true,
      crashReports: false,
      autoUpdate: true,
      betaUpdates: false,
      mcpServer: false,
      mascot: true,
      mascotGender: "m",
      soundTheme: "default",
      channelThemes: {},
      winterTheme: true,
      snow: true,
      halloween: true,
      classAccent: false,
      celebrate: true,
      appTheme: "default",
    },
  };
}

/** Fills missing fields with defaults (old or imported data). */
/** A goal's priority 1-3 or none (no empty key). */
function cleanGoals(t: Task): Task {
  if (!t.goals) return t;
  return { ...t, goals: t.goals.map(({ priority, ...g }) => {
    const p = typeof priority === "number" && priority >= 1 ? Math.min(3, Math.round(priority)) : undefined;
    return p ? { ...g, priority: p } : g;
  }) };
}

export function normalize(raw: any): AppData {
  if (!raw || !Array.isArray(raw.tasks) || !Array.isArray(raw.characters) || !raw.characters.length)
    throw new Error("Invalid file: tasks or characters are missing");
  const d = defaultData();
  // Older saves had cloudReminder / eventAlerts instead of channels, and a memeMascot switch.
  const { cloudReminder, eventAlerts, memeMascot, ...rs } = raw.settings ?? {};
  const { season: _handTicked, ...rawKept } = raw; // the season ticked by hand (before auto-missions part 2): gone
  const channels = d.settings.channels;
  if (typeof cloudReminder === "boolean") channels.cloud.on = cloudReminder;
  for (const [id, on] of Object.entries(eventAlerts ?? {})) if (channels[id]) channels[id].on = !!on;
  for (const [id, c] of Object.entries(rs.channels ?? {})) channels[id] = { ...channels[id], ...(c as Channel) };
  for (const [id, c] of Object.entries(channels)) {
    if (LEAD_CHANNELS.includes(id)) c.leads = cleanLeads(c.leads);
    else delete c.leads; // the boss channel had leads before its alerts moved to each boss
  }
  return {
    ...d, ...rawKept,
    version: SEED_VERSION,
    tasks: patchTasks(raw.tasks, Number.isInteger(raw.version) ? raw.version : 1).map(cleanGoals),
    progress: raw.progress ?? {},
    lastReset: { ...d.lastReset, ...raw.lastReset },
    warned: { ...d.warned, ...raw.warned },
    warnedEvent: raw.warnedEvent ?? {},
    news: Array.isArray(raw.news) ? raw.news : [],
    bosses: Array.isArray(raw.bosses) ? raw.bosses : [],
    bis: cleanBis(raw.bis),
    keptLines: cleanKept(raw.keptLines),
    skillTracker: cleanSkillTracker(raw.skillTracker),
    bossDefaulted: Array.isArray(raw.bossDefaulted) ? raw.bossDefaulted.filter((n: unknown) => Number.isInteger(n)) : [],
    daevanionPresets: cleanDaevanionPresets(raw.daevanionPresets),
    bossFavorites: cleanFavorites(raw.bossFavorites),
    bossSpots: cleanBossSpots(raw.bossSpots),
    bossNames: Object.fromEntries(Object.entries(raw.bossNames ?? {}).filter(([, v]) => typeof v === "string" && v.trim()) as [string, string][]),
    bossAlerts: Object.fromEntries(Object.entries(raw.bossAlerts ?? {}).map(([id, a]: [string, any]) =>
      [id, { leads: cleanLeads(a?.leads), repeat: !!a?.repeat }])),
    // Abyss PvP (map 20) logged as arena matches by 0.3.50 and before: not matches, left out (its kills stay in the history).
    arena: { matches: Array.isArray(raw.arena?.matches) ? raw.arena.matches.filter((m: any) => m?.mapId !== 20) : [], maps: raw.arena?.maps ?? {},
      kills: Array.isArray(raw.arena?.kills) ? raw.arena.kills.filter((k: any) => k?.other && Number.isFinite(k.atMs)) : [] },
    map: cleanMap(raw.map),
    pets: cleanCollections(raw.pets),
    genus: cleanGenusAll(raw.genus),
    gathering: cleanGathering(raw.gathering),
    wallets: cleanWallets(raw.wallets),
    dutyRewards: cleanDutyRewards(raw.dutyRewards),
    missionMarks: cleanMissionMarks(raw.missionMarks),
    seasonMissions: cleanSeasonMissions(raw.seasonMissions),
    crafting: cleanCrafting(raw.crafting),
    undo: Array.isArray(raw.undo) ? raw.undo : [],
    install: typeof raw.install === "string" && raw.install ? raw.install : d.install,
    serverId: Number.isInteger(raw.serverId) ? raw.serverId : null,
    guild: cleanGuild(raw.guild),
    advent: cleanAdvent(raw.advent),
    codes: cleanMarks(raw.codes),
    drops: cleanMarks(raw.drops),
    history: cleanHistory(raw.history),
    settings: { ...d.settings, ...rs, warnHours: { ...d.settings.warnHours, ...rs.warnHours }, channels,
      mascotGender: rs.mascotGender === "f" ? "f" : "m",
      appTheme: rs.appTheme === "puurfect" ? "puurfect" : "default",
      skillOverlayMode: rs.skillOverlayMode === "always" ? "always" : "combat",
      meterWho: rs.meterWho === "party" || rs.meterWho === "me" ? rs.meterWho : "all",
      bossOverlayLead: (BOSS_LEADS as readonly unknown[]).includes(rs.bossOverlayLead) ? rs.bossOverlayLead : 5,
      followPlaying: rs.followPlaying === true,
      overlayPresets: cleanPresets(rs.overlayPresets),
      overlayPreset: Number.isInteger(rs.overlayPreset) && rs.overlayPreset >= 0 && rs.overlayPreset < PRESET_COUNT ? rs.overlayPreset : 0,
      soundTheme: rs.soundTheme === "custom" ? "custom" : SOUND_THEMES.find((t) => t.id === rs.soundTheme)?.id ?? "default",
      channelThemes: Object.fromEntries(Object.entries(rs.channelThemes && typeof rs.channelThemes === "object" ? rs.channelThemes : {}).filter(([, t]) => isTheme(t))) as Settings["channelThemes"] },
  };
}
