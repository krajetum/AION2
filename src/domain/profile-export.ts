// Players' "Export": one opened character's official profile as Markdown, to paste into a chat with Claude or save as a .md file.
// Only what the official site says (no BiS check or upgrade plans). Pure.
import type { Equipment, ItemDetail, Piece, Profile } from "./armory.ts";

export interface ProfileExport {
  profile: Profile;
  eq: Equipment | null;                                   // null = the equipment read failed
  details: Record<number, ItemDetail | null | undefined>; // by Piece.slot; null / absent = not read
  serverName: string;
}

const dash = (v: number | string | null | undefined) => (v == null || v === "" ? "—" : String(v));
const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";

/** The site sends level 0 for some equipped stigmas (Savage Fang, 2026-12-10): equipped there means learned. */
export function skillState(s: { level: number; equipped: boolean }): string {
  return s.level > 0 ? `Lv ${s.level}` : s.equipped ? "equipped, level not given by the site" : "not learned";
}

function pieceLines(p: Piece, d: ItemDetail | null | undefined): string[] {
  const head = `### ${p.slotName}: ${p.name} +${p.enchant}${p.exceed ? ` (exceed ${p.exceed})` : ""}`;
  if (!d) return [`${head} — not read`, ""];
  const out = [head];
  const list = (label: string, items: string[]) => { if (items.length) out.push(`- ${label}: ${items.join(", ")}`); };
  const plus = (extra: string) => (Number.parseFloat(extra) ? ` (+${extra.replace(/^\+/, "")})` : ""); // the enchant's part; "0" / "0%" = none
  const stone = (added?: boolean) => (added ? " (Philosopher's Stone)" : "");
  list("Main", d.main.map((s) => `${s.name} ${s.value}${plus(s.extra)}`));
  list("Bonus", d.sub.map((s) => `${s.name} ${s.value}${stone(s.added)}`));
  list("Skills", d.skills.map((s) => `${s.name} ${dash(s.level)}${stone(s.added)}`));
  list("Manastones", d.manastones.map((s) => `${s.name} ${s.value}`));
  if (d.godstones.length) out.push(`- Godstones: ${d.godstones.map((g) => `${g.name} — ${g.desc.trim().replace(/\s*\n\s*/g, "; ")}`).join(" | ")}`);
  if (d.set) out.push(`- Set: ${d.set.name} (${d.set.equipped} equipped): ${d.set.bonuses.map((b) => `${b.pieces}: ${b.text.join(", ")}`).join("; ")}`);
  return [...out, ""];
}

export function profileMarkdown({ profile: p, eq, details, serverName }: ProfileExport): string {
  const out = [
    `Official AION 2 profile of ${p.name}, read by AION 2 Companion on ${stamp(p.atMs)}.`, "",
    `# ${p.name} — ${dash(p.className)}, ${dash(serverName)}`, "",
    "## Profile", `- Level: ${dash(p.level)}`, `- Item level: ${dash(p.itemLevel)}`, `- Combat power: ${dash(p.combatPower)}`,
    ...(p.title ? [`- Title: ${p.title}`] : []), ...(p.raceName ? [`- Race: ${p.raceName}`] : []), "",
    "## Stats", ...(p.stats ?? []).map((s) => `- ${s.name} ${s.value}${s.effects.length ? ` — ${s.effects.join("; ")}` : ""}`), "",
    "## Daevanion", ...(p.boards ?? []).map((b) => `- ${b.name} ${b.open}/${b.total}`), "",
  ];
  if (!eq) return [...out, "Equipment: not read", ""].join("\n");
  for (const [title, pieces] of [["Gear", eq.gear], ["Accessories", eq.accessories], ["Arcana", eq.arcana]] as const)
    out.push(`## ${title}`, "", ...pieces.flatMap((x) => pieceLines(x, details[x.slot])));
  out.push("## Pet & wing",
    ...(eq.pet ? [`- Pet: ${eq.pet.name}${eq.pet.level != null ? ` (Lv ${eq.pet.level})` : ""}`] : []),
    ...(eq.wing ? [`- Wing: ${eq.wing.name}${eq.wing.grade ? ` (${eq.wing.grade})` : ""}`] : []), "", "## Skills");
  for (const [title, skills] of [["Active", eq.active], ["Passive", eq.passive], ["Stigma", eq.stigma]] as const)
    out.push(`### ${title}`, ...skills.map((s) => `- ${s.name}: ${skillState(s)}${s.equipped && s.level > 0 ? " (equipped)" : ""}`), "");
  return out.join("\n");
}

/** `<name>-<server>-<YYYY-MM-DD>.md`, spaces and characters Windows refuses in file names as "_". */
export const profileFileName = (name: string, serverName: string, atMs: number) =>
  `${name}-${serverName}-${new Date(atMs).toISOString().slice(0, 10)}.md`.replace(/[\\/:*?"<>|\s]/g, "_");
