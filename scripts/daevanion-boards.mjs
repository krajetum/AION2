// Builds src/assets/daevanion-boards.json: every class's 7 Daevanion boards from the official character site
// (aion2.plaync.com, the endpoints src/domain/armory.ts uses), layout only (no character data, nothing open),
// each class named with the site's own className after a real profile of that class showed those board ids.
// Run where the site answers (the player's PC; Node 24 runs the .ts imports natively, no deps):
//   node scripts/daevanion-boards.mjs --char <characterId> --server <serverId> [--probe Name@2318 ...] [--name 9=Fighter] [--out <file>]
// --char/--server: any character, only used to ask for the boards (the site answers every board id for any character).
// --probe: players whose profiles name their class (one per class is enough; e.g. from the PvP Log); then, for classes
//          still unnamed, a capped search of common letters on --server. --name: a class the player names (written checked: false).
import { writeFileSync, readFileSync } from "node:fs";
import { daevanionUrl, infoUrl, parseSearch, searchUrl } from "../src/domain/armory.ts";
import { loadBundled, tensOf } from "../src/domain/daevanion.ts";

const MAX_LOOKUPS = 300 + 63, GAP_MS = 150, TENS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const all = (k) => args.flatMap((a, i) => (a === k && args[i + 1] ? [args[i + 1]] : []));
const char = opt("--char"), server = Number(opt("--server")), out = opt("--out") ?? "src/assets/daevanion-boards.json";
if (!char || !server) { console.error("usage: --char <characterId> --server <serverId> [--probe Name@server] [--name 9=Fighter]"); process.exit(1); }
const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = 0;
async function get(url) {
  if (calls++) await sleep(GAP_MS);
  const r = await fetch(url, { headers: { "User-Agent": `AION2-Companion/${version}`, Accept: "application/json" } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}

// 1. Boards, layout only.
const boards = {};
for (const t of TENS) {
  const list = [];
  for (let i = 1; i <= 7; i++) {
    const j = await get(daevanionUrl(char, server, t * 10 + i));
    const nodeList = (j?.nodeList ?? []).filter((n) => n.type !== "None")
      .map((n) => ({ row: n.row, col: n.col, grade: n.grade, type: n.type, effectList: (n.effectList ?? []).map((e) => ({ desc: e.desc })), icon: n.icon ?? "" }));
    if (!nodeList.length) break;
    list.push({ id: t * 10 + i, name: j.nodeList.find((n) => n.type === "Start")?.name?.replace(/ - Start$/, "") ?? "", nodeList });
  }
  if (list.length === 7) boards[t] = list; else console.log(`tens ${t}: ${list.length} boards with a layout, left out`);
}

// 2. Class names from real profiles.
const names = {};
async function profile(c) {
  const info = await get(infoUrl(c.characterId, c.serverId));
  const t = tensOf((info?.daevanion?.boardList ?? []).map((b) => b.id));
  const cls = String(info?.profile?.className ?? "").replace(/<[^>]*>/g, "").trim();
  if (t && cls && boards[t] && !names[t]) { names[t] = cls; console.log(`tens ${t} = ${cls} (${c.name})`); }
}
const left = () => Object.keys(boards).filter((t) => !names[t]).length;
for (const p of all("--probe")) {
  const [name, sid] = p.split("@");
  const url = searchUrl(name, Number(sid));
  if (!url) { console.log(`probe ${p}: unknown server`); continue; }
  const found = parseSearch(await get(url)).find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (found) await profile(found); else console.log(`probe ${p}: not found`);
}
const seen = new Set();
for (const letter of "aeiounrstlmdk") {
  if (!left() || calls > MAX_LOOKUPS) break;
  for (const c of parseSearch(await get(searchUrl(letter, server)))) {
    if (!left() || calls > MAX_LOOKUPS) break;
    if (seen.has(c.characterId)) continue;
    seen.add(c.characterId);
    await profile(c);
  }
}
const named = Object.fromEntries(all("--name").map((s) => s.split("=")));

// 3. Write (checked by loadBundled's own rules).
const classes = Object.keys(boards).sort().flatMap((t) => names[t] ? [{ name: names[t], checked: true, boards: boards[t] }]
  : named[t] ? [{ name: named[t], checked: false, boards: boards[t] }] : (console.log(`tens ${t}: no profile found, left out (use --name ${t}=<Class>)`), []));
const file = { source: "aion2.plaync.com /api/character/daevanion/detail (game data © NCSOFT)", read: new Date().toISOString().slice(0, 10), classes };
const ok = loadBundled(file).map((c) => c.name);
if (ok.length !== classes.length) { console.error("some classes don't pass loadBundled: nothing written", ok); process.exit(1); }
writeFileSync(out, JSON.stringify(file));
console.log(`${out}: ${ok.join(", ")} (${calls} requests)`);
