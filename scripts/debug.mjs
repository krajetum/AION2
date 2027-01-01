// The real desktop app (Vite + Rust) in debug, to look at, drive and measure from a shell. No deps (Node 24).
// It runs under its own identifier: own save file, own single instance, next to the installed app; the updater and the
// Worker are pointed at a dead address. The WebView2 then answers the DevTools protocol (CDP) on 127.0.0.1:9223.
//
//   node scripts/debug.mjs start [--copy | --keep]   empty profile; --copy = your real save and DPS Log copied in; --keep = as left
//   node scripts/debug.mjs stop
//   node scripts/debug.mjs windows                   the open windows by Tauri label: main, overlay, events, souls, hud…
//   node scripts/debug.mjs shot [file.png]           what the window shows
//   node scripts/debug.mjs eval "<js>"               JS in the page (await works), the value as JSON
//   node scripts/debug.mjs click "<css>|text=<text>" a real mouse click at its centre
//   node scripts/debug.mjs type "<text>"             into the focused field
//   node scripts/debug.mjs key <Enter|Escape|ctrl+k|…>
//   node scripts/debug.mjs watch [seconds] [--reload] console, network, calls to Rust, frames, CPU profile, memory
//   --window=<name> picks the window (default main)
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CDP = 9223, VITE = 1425, DEAD = "127.0.0.1:9";
const ID = "it.hobby.aion2companion", DEBUG_ID = `${ID}.debug`;
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT = join(tmpdir(), "aion2-debug");

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const windowName = args.find((a) => a.startsWith("--window="))?.slice(9) ?? "main";
const [command, arg] = args.filter((a) => !/^--(copy|keep|reload|window=.*)$/.test(a));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => { throw new Error(msg); };

const pages = async () => {
  const res = await fetch(`http://127.0.0.1:${CDP}/json/list`, { signal: AbortSignal.timeout(3000) }).catch(() => null);
  if (!res) return null;
  return (await res.json()).filter((p) => p.type === "page");
};

/** The app's process = the parent of the WebView2 process that listens on the CDP port: only ever our debug app. */
const PS_APP = `$l = Get-NetTCPConnection -LocalPort ${CDP} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $l) { exit 1 }
$app = (Get-CimInstance Win32_Process -Filter "ProcessId=$($l.OwningProcess)").ParentProcessId
if ((Get-Process -Id $app).ProcessName -ne 'aion2-companion') { exit 1 }
`;
const powershell = (script) => ["powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", PS_APP + script]];

// ---- start / stop ----

/** The debug profile: nothing in it may update the installed app, upload, report or take the MCP server's port. */
function prepareProfile() {
  const real = join(process.env.APPDATA, ID), debug = join(process.env.APPDATA, DEBUG_ID), save = join(debug, "data.json");
  if (!flag("keep"))
    for (const dir of [debug, join(process.env.LOCALAPPDATA, DEBUG_ID)]) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  mkdirSync(debug, { recursive: true });
  if (flag("copy")) {
    if (!existsSync(join(real, "data.json"))) fail(`No save file in ${real}`);
    for (const f of ["data.json", "fights.json"]) {
      if (!existsSync(join(real, f))) continue;
      copyFileSync(join(real, f), join(debug, f));
      console.log(`Copied ${f}, last saved ${statSync(join(real, f)).mtime.toLocaleString()}`);
    }
  }
  for (const path of [save, `${save}.bak`, `${save}.tmp`]) { // the app falls back to the last two (savefile.rs)
    if (!existsSync(path)) continue;
    try {
      const file = JSON.parse(readFileSync(path, "utf8"));
      file.data.settings = { ...file.data.settings, autoUpdate: false, betaUpdates: false, crashReports: false, crowdShare: false, mcpServer: false };
      writeFileSync(path, JSON.stringify(file));
    } catch { rmSync(path); } // cut mid-save: not one the app could read either
  }
}

async function start() {
  if (flag("copy") && flag("keep")) fail("Pick one of --copy and --keep");
  if (arg !== undefined) fail(`start takes --copy or --keep, not ${arg}`);
  if (await pages()) fail("A debug app already runs: node scripts/debug.mjs stop");
  // Before the profile is touched: Vite answers minutes before the app does.
  if (await fetch(`http://localhost:${VITE}/`, { signal: AbortSignal.timeout(3000) }).catch(() => null)) fail(`Port ${VITE} is taken: a debug app is still building?`);
  prepareProfile();
  const config = {
    identifier: DEBUG_ID,
    productName: "AION 2 Companion (debug)", // names the "Start with Windows" entry: not the installed app's
    build: { devUrl: `http://localhost:${VITE}`, beforeDevCommand: `npx vite --port ${VITE}` },
    // Not focused: it may open over the game.
    app: { windows: [{ label: "main", title: "AION 2 Companion (debug)", width: 1280, height: 760, focus: false }] },
    // The beta channel has its own endpoints (updates.rs): with no valid key nothing downloaded can install.
    plugins: { updater: { endpoints: [`https://${DEAD}/latest.json`], pubkey: "none" } },
  };
  const env = { ...process.env, VITE_CROWD_URL: `http://${DEAD}`, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${CDP}` };
  const cli = join(ROOT, "node_modules/@tauri-apps/cli/tauri.js");
  const child = spawn(process.execPath, [cli, "dev", "--config", JSON.stringify(config)], { cwd: ROOT, env, stdio: "inherit" });
  child.on("exit", (code) => process.exit(code ?? 1));
  let c;
  while (!(c = await attach().catch(() => null))) await sleep(500);
  c.close();
  console.log("\nDebug app ready.");
}

async function stop() {
  const [exe, a] = powershell("Stop-Process -Id $app -Force");
  if (spawnSync(exe, a).status !== 0) fail("No debug app runs (still building: stop its start command)");
  for (let i = 0; i < 40 && (await pages()); i++) await sleep(250);
  console.log("Stopped.");
}

// ---- one window over CDP ----

async function connect(page) {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("CDP connection refused")); });
  const waiting = new Map(), events = [];
  let id = 0;
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (!d.id) return void events.push(d);
    const w = waiting.get(d.id);
    waiting.delete(d.id);
    if (d.error) w?.no(new Error(d.error.message)); else w?.ok(d.result);
  };
  const send = (method, params = {}, ms = 30_000) => new Promise((ok, no) => {
    const n = ++id, timer = setTimeout(() => no(new Error(`${method}: no answer in ${ms / 1000} s (window hidden or page stuck?)`)), ms);
    waiting.set(n, { ok: (r) => { clearTimeout(timer); ok(r); }, no: (e) => { clearTimeout(timer); no(e); } });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const evaluate = async (expression) => {
    // replMode allows a top-level await, but doesn't wait for a promise given as the value: that is the second step.
    let r = await send("Runtime.evaluate", { expression, replMode: true, awaitPromise: true, userGesture: true });
    const objectId = r.result.objectId;
    if (!r.exceptionDetails && objectId)
      r = r.result.subtype === "promise" ? await send("Runtime.awaitPromise", { promiseObjectId: objectId, returnByValue: true })
        : await send("Runtime.callFunctionOn", { objectId, functionDeclaration: "function () { return this; }", returnByValue: true });
    if (r.exceptionDetails) fail(r.exceptionDetails.exception?.description ?? r.exceptionDetails.exception?.value ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const label = await send("Runtime.evaluate", { expression: "window.__TAURI_INTERNALS__?.metadata.currentWindow.label", returnByValue: true }, 3000)
    .then((r) => r.result.value).catch(() => undefined);
  return { label: label ?? "(not answering)", send, evaluate, events, close: () => ws.close() };
}

const windows = async () => Promise.all((await pages() ?? fail("No debug app runs: node scripts/debug.mjs start")).map(connect));

async function attach() {
  const all = await windows(), c = all.find((w) => w.label === windowName);
  for (const w of all) if (w !== c) w.close();
  if (!c) fail(`No window "${windowName}". Open: ${all.map((w) => w.label).join(", ")}`);
  // The first load after a start takes a while (Vite bundles the dependencies): until then index.html's "Loading…".
  const loading = `document.readyState !== "complete" || /^\\s*Loading/.test(document.getElementById("app")?.textContent ?? "Loading")`;
  for (let i = 0; windowName === "main" && i < 120 && (await c.evaluate(loading).catch(() => true)); i++) await sleep(500);
  return c;
}

async function shot(c) {
  const file = resolve(arg ?? join(OUT, `${windowName}.png`));
  const { data } = await c.send("Page.captureScreenshot", { format: "png" }, 10_000);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(data, "base64"));
  console.log(file);
}

/** In the page: the element's centre, or why it can't be clicked. text= takes the deepest visible match, any case. */
function locate(target) {
  const visible = (e) => e.checkVisibility() && e.getClientRects().length > 0;
  const wanted = target.startsWith("text=") ? target.slice(5).trim().toLowerCase() : null;
  const el = wanted === null
    ? [...document.querySelectorAll(target)].find(visible)
    : [...document.body.querySelectorAll("*")].filter((e) => visible(e)
        && (e.innerText?.trim().toLowerCase() === wanted || e.getAttribute("aria-label")?.toLowerCase() === wanted)).at(-1);
  if (!el) return { error: "not found or not visible" };
  el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
  const top = document.elementFromPoint(x, y);
  if (!top || !(el.contains(top) || top.contains(el))) return { error: `covered by ${top?.outerHTML.slice(0, 120)}` };
  return { x, y };
}

async function click(c) {
  const at = await c.evaluate(`(${locate})(${JSON.stringify(arg)})`);
  if (at.error) fail(`${arg}: ${at.error}`);
  const mouse = (type, more = {}) => c.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, ...more });
  await mouse("mouseMoved");
  await mouse("mousePressed", { button: "left", clickCount: 1 });
  await mouse("mouseReleased", { button: "left", clickCount: 1 });
  console.log(`Clicked ${arg} at ${Math.round(at.x)},${Math.round(at.y)}`);
}

const KEYS = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46, Space: 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, PageUp: 33, PageDown: 34 };
async function key(c) {
  const parts = arg.split("+"), name = parts.pop();
  const bits = { alt: 1, ctrl: 2, shift: 8 };
  const modifiers = parts.reduce((m, p) => m | (bits[p.toLowerCase()] ?? fail(`Unknown modifier ${p}`)), 0);
  const code = KEYS[name] ?? (/^[a-z0-9]$/i.test(name) ? name.toUpperCase().charCodeAt(0) : fail(`Unknown key ${name}: ${Object.keys(KEYS).join(", ")}, a letter or a digit`));
  const text = name === "Enter" ? "\r" : name === "Space" ? " " : name.length === 1 && !(modifiers & 3) ? name : undefined;
  const k = { key: name === "Space" ? " " : name, code: KEYS[name] ? name : /\d/.test(name) ? `Digit${name}` : `Key${name.toUpperCase()}`, windowsVirtualKeyCode: code, modifiers };
  await c.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", text, ...k });
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", ...k });
}

// ---- watch ----

/** In the page: frame times and long tasks until read. */
function recorder() {
  const d = window.__dbg = { on: true, start: performance.now(), frames: 0, worst: 0, long: [] };
  let last = d.start;
  const frame = (t) => { if (!d.on) return; d.frames++; d.worst = Math.max(d.worst, t - last); last = t; requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
  d.observer = new PerformanceObserver((l) => { for (const e of l.getEntries()) d.long.push(Math.round(e.duration)); });
  d.observer.observe({ entryTypes: ["longtask"] });
}

/** CPU (one core = 100%) and memory over the same seconds: the Rust process, and its WebView2 processes together.
 *  `ready`: the first reading is done (finding the processes takes a second or two); `result`: null when not read. */
function processes(seconds) {
  const [exe, a] = powershell(`$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId
$web = @(); $next = @($app)
while ($next.Count) { $next = @($all | Where-Object { $next -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }); $web += $next }
function Read-Cpu { $h = @{}; Get-Process -Id (@($app) + $web) -ErrorAction SilentlyContinue | ForEach-Object { $h[$_.Id] = $_.CPU }; $h }
$t = Get-Date; $c0 = Read-Cpu
[Console]::Out.WriteLine('ready')
Start-Sleep -Milliseconds ${Math.round(seconds * 1000)}
$c1 = Read-Cpu; $s = ((Get-Date) - $t).TotalSeconds
function Read-Row($ids) {
  $p = @(Get-Process -Id $ids -ErrorAction SilentlyContinue)
  $cpu = ($p | Where-Object { $c0.ContainsKey($_.Id) -and $c1.ContainsKey($_.Id) } | ForEach-Object { $c1[$_.Id] - $c0[$_.Id] } | Measure-Object -Sum).Sum
  @{ cpu = [math]::Round(100 * $cpu / $s, 1); mb = [math]::Round(($p | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB); threads = ($p | ForEach-Object { $_.Threads.Count } | Measure-Object -Sum).Sum }
}
@{ rust = Read-Row $app; webview = Read-Row $web } | ConvertTo-Json -Compress`);
  const child = spawn(exe, a, { stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  const ready = new Promise((ok) => {
    child.stdout.on("data", (d) => { out += d; if (out.includes("ready")) ok(); });
    child.on("close", ok);
  });
  const result = new Promise((ok) => child.on("close", () => { try { ok(JSON.parse(out.replace("ready", ""))); } catch { ok(null); } }));
  return { ready, result };
}

/** Own time per function, in ms, biggest first. */
function hotFunctions(profile) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n.callFrame])), ms = new Map();
  profile.samples.forEach((s, i) => {
    const f = byId.get(s);
    if (f.functionName === "(idle)") return;
    const name = `${f.functionName || "(anonymous)"}  ${f.url.replace(/^.*?\/\/[^/]*\//, "").replace(/\?.*/, "")}${f.url ? `:${f.lineNumber + 1}` : ""}`;
    ms.set(name, (ms.get(name) ?? 0) + profile.timeDeltas[i] / 1000);
  });
  return [...ms].sort((a, b) => b[1] - a[1]).slice(0, 15);
}

/** Requests by what they asked for; calls to Rust are requests to ipc.localhost/<command>. */
function requests(events) {
  const open = new Map(), ipc = new Map(), net = [];
  for (const { method, params: p } of events) {
    if (method === "Network.requestWillBeSent") open.set(p.requestId, { url: p.request.url, method: p.request.method, t: p.timestamp });
    const r = open.get(p?.requestId);
    if (!r) continue;
    if (method === "Network.responseReceived") {
      r.status = p.response.status;
      // A command's Err comes with status 200 and this header.
      r.failed = Object.entries(p.response.headers).some(([k, v]) => k.toLowerCase() === "tauri-response" && v === "error");
    }
    if (method === "Network.loadingFailed") r.status = p.errorText;
    if (method === "Network.loadingFinished" || method === "Network.loadingFailed") r.ms = (p.timestamp - r.t) * 1000;
  }
  for (const r of open.values()) {
    if (r.method === "OPTIONS") continue; // CORS preflight
    const cmd = /^(?:http:\/\/ipc\.localhost|ipc:\/\/localhost)\/(.*)/.exec(r.url)?.[1];
    if (cmd === undefined) { net.push(r); continue; }
    const name = decodeURIComponent(cmd), row = ipc.get(name) ?? { n: 0, sum: 0, max: 0, pending: 0, failed: 0 };
    row.n++;
    if (r.ms === undefined) row.pending++; else { row.sum += r.ms; row.max = Math.max(row.max, r.ms); }
    if (r.ms !== undefined && (r.failed || typeof r.status !== "number" || r.status >= 400)) row.failed++;
    ipc.set(name, row);
  }
  return { ipc, net };
}

function consoleLines(events) {
  const value = (a) => (typeof a.value === "string" ? a.value : a.description ?? JSON.stringify(a.value ?? a.type));
  return events.flatMap(({ method, params: p }) =>
    method === "Runtime.consoleAPICalled" ? [`${p.type}: ${p.args.map(value).join(" ")}`]
    : method === "Runtime.exceptionThrown" ? [`EXCEPTION: ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`]
    : method === "Log.entryAdded" ? [`${p.entry.level}: ${p.entry.text} ${p.entry.url ?? ""}`] : []);
}

async function watch(c) {
  const seconds = Number(arg ?? 10);
  if (!(seconds > 0 && seconds <= 600)) fail("watch [seconds]: 1 to 600");
  for (const d of ["Runtime", "Log", "Network", "Performance", "Profiler", "Page"]) await c.send(`${d}.enable`);
  const metrics = async () => Object.fromEntries((await c.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
  const procsRead = processes(seconds);
  await procsRead.ready;
  const before = await metrics(), t0 = performance.now(), skip = c.events.findLastIndex((e) => e.method.startsWith("Network.")) + 1;
  await c.send("Profiler.start");
  if (flag("reload")) {
    await c.send("Page.addScriptToEvaluateOnNewDocument", { source: `(${recorder})()` });
    await c.send("Page.reload");
  } else await c.evaluate(`(${recorder})()`);
  const [procs] = await Promise.all([procsRead.result, sleep(seconds * 1000)]);
  const page = await c.evaluate(`(() => { const d = window.__dbg; d.on = false; d.observer.disconnect(); delete window.__dbg;
    return { fps: d.frames / (performance.now() - d.start) * 1000, worst: d.worst, long: d.long, visible: document.visibilityState }; })()`);
  const { profile } = await c.send("Profiler.stop");
  const after = await metrics(), took = (performance.now() - t0) / 1000;
  const file = join(OUT, `${windowName}.cpuprofile`);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(file, JSON.stringify(profile));

  const delta = (k) => Math.max(0, after[k] - before[k]), { ipc, net } = requests(c.events.slice(skip)), lines = consoleLines(c.events);
  const list = (title, rows) => console.log(`\n${title}${rows.length ? "" : ": none"}${rows.map((r) => `\n  ${r}`).join("")}`);
  const proc = (p) => `${p.cpu}% CPU · ${p.mb} MB · ${p.threads} threads`;
  console.log(`Window "${windowName}" (${page.visible}), ${took.toFixed(1)} s`);
  console.log(`  Frames: ${page.fps.toFixed(0)} a second, slowest ${page.worst.toFixed(0)} ms · long tasks (> 50 ms): ${page.long.length}${page.long.length ? `, longest ${Math.max(...page.long)} ms` : ""}`);
  console.log(`  Page: ${(after.JSHeapUsedSize / 1e6).toFixed(0)} MB JS heap · ${after.Nodes} DOM nodes · script ${delta("ScriptDuration").toFixed(2)} s · layout ${delta("LayoutDuration").toFixed(2)} s · styles ${delta("RecalcStyleDuration").toFixed(2)} s`);
  console.log(procs ? `  Rust process: ${proc(procs.rust)}\n  WebView2 (every window): ${proc(procs.webview)}` : "  Processes: not read");
  list("Calls to Rust (count, average, slowest)", [...ipc].sort((a, b) => b[1].sum - a[1].sum)
    .map(([n, r]) => `${n}  ×${r.n}  ${(r.sum / (r.n - r.pending || 1)).toFixed(1)} ms  ${r.max.toFixed(1)} ms${r.pending ? `  ${r.pending} unanswered` : ""}${r.failed ? `  ${r.failed} FAILED` : ""}`));
  const shown = net.filter((r) => !/^(data|blob):/.test(r.url) && !r.url.startsWith(`http://localhost:${VITE}/`) || (r.status ?? 0) >= 400 || typeof r.status === "string");
  list(`Network (${net.length - shown.length} dev server files and inline images left out)`, shown.map((r) => `${r.status ?? "pending"}  ${r.ms?.toFixed(0) ?? "-"} ms  ${r.method} ${r.url.slice(0, 200)}`));
  list("Console (from before the watch too)", lines.map((l) => l.slice(0, 500)));
  list("Own time by function", hotFunctions(profile).map(([n, ms]) => `${ms.toFixed(0).padStart(6)} ms  ${n}`));
  console.log(`\nCPU profile (DevTools > Performance > Load): ${file}`);
}

// ---- command line ----

const inWindow = (run, needs) => async () => {
  if (needs && arg === undefined) fail(`${command} needs ${needs}`);
  const c = await attach();
  try { await run(c); } finally { c.close(); }
};
const commands = {
  start, stop,
  windows: async () => { for (const w of await windows()) { console.log(w.label); w.close(); } },
  shot: inWindow(shot),
  eval: inWindow(async (c) => console.log(JSON.stringify(await c.evaluate(arg), null, 2)), "JS"),
  click: inWindow(click, "a CSS selector or text=…"),
  type: inWindow((c) => c.send("Input.insertText", { text: arg }), "a text"),
  key: inWindow(key, "a key"),
  watch: inWindow(watch),
};
try {
  await (commands[command] ?? (() => fail(`Commands: ${Object.keys(commands).join(", ")} (see the top of scripts/debug.mjs)`)))();
} catch (e) {
  console.error(e.message);
  process.exitCode = 1; // not exit(): it crashes Node while a socket closes
}
