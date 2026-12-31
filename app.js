// Looted's control room. Everything it shows and does goes through functions in supabase/setup.sql (web_*), and each of
// those checks that whoever is asking is a website admin. So nothing in here is secret: the key is the publishable one that's
// in the game too. Never put a service key in this file.
"use strict";
const URL_ = "https://dsoyqixustymqmozyawn.supabase.co";
const KEY = "sb_publishable_3vxjegkD5WKowGcGgcpUsQ_q-9i_zY_";
const REASONS = { toxicity: "Toxicity", cheating: "Cheating", inappropriate: "Inappropriate behavior", hate: "Hate speech" };
const ROLES = { owner: "Mafia Boss", moderator: "Lookout", tester: "Safecracker" };
const PAGES = ["reports", "servers", "players", "messages", "play"];

const $ = id => document.getElementById(id);
/** An element. Text always goes in as text: names and messages come from players. */
function make(tag, options = {}, ...children) {
  const { on, ...rest } = options, e = Object.assign(document.createElement(tag), rest);
  if (on) e.addEventListener("click", on);
  e.append(...children.filter(c => c !== null && c !== undefined && c !== false));
  return e;
}

// ---- signing in: for this tab only, and gone when it's closed
let session = null;
try { session = JSON.parse(sessionStorage.getItem("looted")); } catch { /* start over */ }
function keep(s) {
  session = s && { access: s.access_token, refresh: s.refresh_token, until: Date.now() + (s.expires_in - 60) * 1000 };
  if (session) sessionStorage.setItem("looted", JSON.stringify(session)); else sessionStorage.removeItem("looted");
}
async function auth(kind, body) {
  const r = await fetch(`${URL_}/auth/v1/token?grant_type=${kind}`, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(v.msg || v.error_description || "That didn't work"), { status: r.status });
  keep(v);
}
let renewing = null; // one at a time: a refresh token only works once
async function call(name, body = {}) {
  if (!session) throw new Error("Signed out");
  if (Date.now() > session.until) {
    renewing ??= auth("refresh_token", { refresh_token: session.refresh }).finally(() => renewing = null);
    try { await renewing; } catch (e) { if (e.status) signOut("You were signed out. Sign in again."); throw e; }
  }
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: KEY, Authorization: `Bearer ${session.access}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const v = await r.json().catch(() => null);
  if (r.ok) return v;
  const why = v?.message || "";
  if (r.status === 401) signOut("You were signed out. Sign in again.");
  if (why.includes("not a website admin")) signOut("This account isn't a website admin. In Supabase's SQL Editor, run: select private.make_web_admin('your email');");
  if (r.status === 404) throw new Error("The database doesn't know about the website yet. Run supabase/setup.sql in Supabase's SQL Editor.");
  throw new Error({ "also an admin": "They're an admin in the game. Take that away first.", "nobody there": "That player is gone.", "that server is gone": "That server has closed.", "too long": "That's too long.", "recording gone": "That recording is gone. They're deleted after 12 hours.", "too much": "That's too much at once.", "nothing to send": "Write something first. Only plain letters, numbers and punctuation get through." }[why] || why || `The server said ${r.status}.`);
}
function signOut(why = "") {
  keep(null); clearInterval(timer);
  for (const d of document.querySelectorAll("dialog[open]")) d.close();
  $("app").hidden = true; $("login").hidden = false; $("login-trouble").textContent = why; $("password").value = "";
}

// ---- what's going on
let world = null, cases = [], looked = [], show = "online", timer = 0;
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

async function refresh() {
  try {
    [world, cases] = await Promise.all([call("web_overview", { tz: zone }), call("web_reports")]);
    if (show === "banned") looked = await call("web_find", { wanted: "" });
    $("trouble").hidden = true;
    draw();
  } catch (e) {
    if (!session) return;
    $("trouble").textContent = `Couldn't refresh: ${e.message}`; $("trouble").hidden = false;
  }
}
/** Do it, say so, and look again. */
async function act(button, done, job) {
  if (button) button.disabled = true;
  document.querySelectorAll("audio").forEach(a => a.pause());
  try { const v = await job(); toast(typeof done === "function" ? done(v) : done); await refresh(); return true; }
  catch (e) { toast(e.message); return false; }
  finally { if (button) button.disabled = false; }
}
let toasting = 0;
function toast(what) { const t = $("toast"); t.textContent = what; t.classList.add("up"); clearTimeout(toasting); toasting = setTimeout(() => t.classList.remove("up"), 4000); }

function ago(at) {
  const s = Math.max(0, (Date.now() - new Date(at)) / 1000);
  return s < 90 ? "just now" : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`;
}
function lasted(at) { const m = Math.max(1, Math.round((Date.now() - new Date(at)) / 60000)); return m < 90 ? `${m} min` : `${Math.round(m / 60)} h`; }
const day = at => new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

// ---- players
function where(p) {
  if (p.banned_until) return `Banned ${p.forever ? "for good" : "until " + day(p.banned_until)}${p.ban_reason ? ": " + p.ban_reason : ""}`;
  if (p.server) return `In ${p.server}${p.server_public ? "" : " (private)"}${p.since ? `, playing for ${lasted(p.since)}` : ""}`;
  if (p.online) return `Not in a server${p.since ? `, playing for ${lasted(p.since)}` : ""}`;
  return p.last ? `Last seen ${ago(p.last)}` : "Not seen lately";
}
function title(p) {
  return make("h3", {}, p.name, p.online && make("span", { className: "tag live", textContent: "Online" }), p.banned_until && make("span", { className: "tag bad", textContent: "Banned" }),
    p.muted && make("span", { className: "tag", textContent: "Muted" }), p.role && make("span", { className: `tag role-${p.role}`, textContent: ROLES[p.role] }));
}
function buttons(p, more = []) {
  const b = (text, className, on) => make("button", { type: "button", textContent: text, className, on: e => on(e.currentTarget) });
  const say = (what, done) => button => act(button, name => `${name} ${done}`, () => call("web_act", { what, who: p.id }));
  more = [...more, b("Give", "", () => give(p)), p.tester ? b("End beta tester", "", say("untester", "is no Safecracker any more")) : b("Beta tester", "", say("tester", "is a Safecracker now"))];
  if (p.admin) return make("div", { className: "acts" }, ...more);
  return make("div", { className: "acts" }, ...more,
    p.server && b("Kick", "", say("kick", "was kicked for 10 minutes")),
    p.muted ? b("Unmute", "", say("unmute", "can talk again")) : b("Mute", "", () => punish("mute", p)),
    p.banned_until ? b("Unban", "", say("unban", "can play again")) : b("Ban", "danger", () => punish("ban", p)));
}
const RANKS = ["Rookie", "Pickpocket", "Burglar", "Safecracker", "Mastermind", "Big Boss", "Kingpin", "Godfather"];
const has = p => p.money === null || p.money === undefined ? "" : `$${p.money.toLocaleString("en-US")}, ${p.gold.toLocaleString("en-US")} gold, ${RANKS[p.rank]}${p.lil_level ? `, Lil Guy level ${p.lil_level}` : ""}`;
const row = p => make("div", { className: "item", id: "p-" + p.id }, make("div", { className: "what" }, title(p), make("p", { className: "dim", textContent: where(p) }), has(p) && make("p", { className: "dim", textContent: has(p) })), buttons(p));
const list = (items, none) => items.length ? make("div", { className: "list" }, ...items) : make("p", { className: "empty", textContent: none });

let about = null;
function punish(what, p) {
  about = { what, p };
  $("punish-title").textContent = what === "ban" ? `Ban ${p.name}?` : `Mute ${p.name}?`;
  $("punish-yes").textContent = what === "ban" ? `Ban ${p.name}` : `Mute ${p.name}`;
  $("punish-why").hidden = what !== "ban";
  const against = cases.find(c => c.player.id === p.id);
  $("why").value = against ? [...new Set(against.reports.map(r => REASONS[r.what] || r.what))].join(", ") : "";
  $("punish").returnValue = "";
  $("punish").showModal();
}
$("punish").addEventListener("close", () => {
  if ($("punish").returnValue !== "yes" || !about) return;
  const { what, p } = about, hours = Number(document.querySelector("[name=hours]:checked").value);
  act(null, name => what === "ban" ? `${name} is banned` : `${name} is muted for everybody`, () => call("web_act", { what, who: p.id, hours, why: $("why").value }));
});

// ---- giving
let lucky = null;
$("give-rank").append(...RANKS.map((textContent, value) => make("option", { value, textContent })));
$("give-level").append(...Array.from({ length: 10 }, (_, i) => make("option", { value: i + 1, textContent: `Level ${i + 1}` })));
function give(p) {
  lucky = p;
  $("give-title").textContent = `Give ${p.name}`; $("give-has").textContent = has(p) ? `Has ${has(p)}` : "";
  for (const id of ["give-money", "give-gold", "give-level", "give-rank"]) $(id).value = "";
  $("give-trouble").textContent = "";
  $("give").showModal();
}
$("give-no").addEventListener("click", () => $("give").close());
$("give-form").addEventListener("submit", async e => {
  e.preventDefault();
  const n = id => $(id).value.trim() === "" ? null : Number($(id).value), p = lucky;
  const what = { who: p.id, money: n("give-money"), gold: n("give-gold"), lil_level: n("give-level"), rank: n("give-rank") };
  if ([what.money, what.gold, what.lil_level, what.rank].every(v => v === null)) { $("give-trouble").textContent = "Fill in at least one."; return; }
  e.submitter.disabled = true;
  try { const said = await call("web_give", what); $("give").close(); toast(`${p.name}: ${said}`); refreshFound(); await refresh(); }
  catch (e) { $("give-trouble").textContent = e.message; }
  finally { e.submitter.disabled = false; }
});
/** What was looked up is a moment old. */
function refreshFound() { if (show === "found" && searched) look("found", searched); }

// ---- the pages
function draw() {
  if (!world) return;
  $("n-online").textContent = world.online.length; $("n-today").textContent = world.today; $("n-yesterday").textContent = world.yesterday.length; $("n-reports").textContent = world.reports;
  $("reports-count").classList.toggle("some", world.reports > 0);
  const page = PAGES.includes(location.hash.slice(1)) ? location.hash.slice(1) : "reports";
  for (const p of PAGES) $(p).hidden = p !== page;
  for (const a of document.querySelectorAll("nav a")) a.hash === "#" + page ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
  // Not while somebody is about to press something in there: it would jump away from under them.
  ({ reports: drawReports, servers: drawServers, players: drawPlayers, messages: drawMessages, play: drawPlay })[page]();
}
/** Put this in, but leave it alone if nothing changed, so that the keyboard's focus stays where it was. */
function fill(id, node) { const box = $(id); if ([...box.querySelectorAll("audio")].some(a => !a.paused)) return; if (!box.firstElementChild?.isEqualNode(node)) box.replaceChildren(node); }

function drawReports() {
  fill("report-list", list(cases.map(({ player, reports }) => {
    // The same thing from several people is one line.
    const lines = new Map();
    for (const r of reports) {
      const what = r.by_player ? REASONS[r.what] || r.what : `Noticed by the game: ${r.what}`, l = lines.get(what) || { by: new Set(), times: 0, at: r.at };
      l.by.add(r.by || "somebody"); l.times += r.times; lines.set(what, l);
    }
    const names = by => { const all = [...by]; return all.length > 4 ? `${all.slice(0, 4).join(", ")} and ${all.length - 4} more` : all.join(", "); };
    const table = make("table", {}, make("tbody", {}, ...[...lines].map(([what, l]) => make("tr", {}, make("td", { textContent: what }), make("td", { textContent: `by ${names(l.by)}` }), make("td", { className: "dim", textContent: ago(l.at) })))));
    const dismiss = make("button", { type: "button", textContent: "Dismiss", className: "quiet", on: e => act(e.currentTarget, name => `Reports about ${name} dismissed`, () => call("web_act", { what: "dismiss", who: player.id })) });
    return make("article", { className: "item case", id: "r-" + player.id }, make("div", { className: "what" }, title(player), make("p", { className: "dim", textContent: where(player) }), table, ...reports.filter(r => r.voice).map(r => voice(r.voice, r.by || "somebody"))), buttons(player, [dismiss]));
  }), "No reports to look at. When somebody reports a player in the game, it shows up here."));
}
/** What they said, fetched only once somebody wants to hear it, and kept until the page is closed. */
const heard = new Map();
function voice(v, by) {
  const left = Math.max(1, Math.round((new Date(v.until) - Date.now()) / 3600000));
  const box = make("div", { className: "voice" }), about = make("span", { className: "dim", textContent: `Sent by ${by}'s headset. Deleted in ${left} h` });
  const player = url => make("audio", { controls: true, src: url });
  if (heard.has(v.id)) { box.append(player(heard.get(v.id)), about); return box; }
  box.append(make("button", { type: "button", textContent: "Listen to what they said", on: async e => {
    const button = e.currentTarget; button.disabled = true;
    try {
      const bytes = Uint8Array.from(atob(await call("web_voice", { recording: v.id })), c => c.charCodeAt(0));
      heard.set(v.id, URL.createObjectURL(new Blob([bytes], { type: "audio/ogg" })));
      const p = player(heard.get(v.id)); button.replaceWith(p); p.play().catch(() => {});
    } catch (e) { toast(e.message); button.disabled = false; }
  } }), about);
  return box;
}
function drawServers() {
  fill("server-list", list(world.servers.map(s => make("div", { className: "item", id: "s-" + s.id },
    make("div", { className: "what" }, make("h3", {}, s.title, make("span", { className: "tag", textContent: s.public ? "Public" : "Private" })), make("p", { textContent: s.players.join(", ") }),
      make("p", { className: "dim", textContent: `${s.players.length} of 6 players, open for ${lasted(s.since)}, network version ${s.version}` })),
    make("div", { className: "acts" }, make("button", { type: "button", textContent: "Message this server", on: () => { to = s.id; location.hash = "#messages"; draw(); $("send-body").focus(); } })))), "No servers are open right now."));
}
function drawPlayers() {
  for (const b of document.querySelectorAll("[data-show]")) b.setAttribute("aria-pressed", b.dataset.show === show);
  const all = { online: world.online, yesterday: world.yesterday }[show] || looked;
  fill("player-list", list(all.map(row), { online: "Nobody is playing right now.", yesterday: "Nobody played yesterday. Only versions 19 and up are counted.", banned: "Nobody is banned.", found: "Nobody has a name like that." }[show]));
}
let to = "";
function drawMessages() {
  const select = $("send-to"), options = [["", `Everybody playing (${world.online.length})`], ...world.servers.map(s => [s.id, `${s.title} (${s.public ? "public" : "private"}, ${s.players.length})`])];
  if (!options.some(o => o[0] === to)) { to = ""; if ($("send-body").value) toast("That server closed. The message is set to go to everybody."); }
  if (document.activeElement !== select) { select.replaceChildren(...options.map(([value, textContent]) => make("option", { value, textContent }))); select.value = to; }
  fill("message-list", list(world.messages.map(m => make("div", { className: "item" }, make("div", { className: "what" }, make("p", { textContent: m.body }), make("p", { className: "dim", textContent: `To ${m.title ?? "everybody"}, ${ago(m.at)}` })))), "Nothing sent yet."));
}

// ---- buttons and keys
$("send-to").addEventListener("change", e => to = e.target.value);
$("send-body").addEventListener("input", e => $("send-left").textContent = `${200 - e.target.value.length} left`);
$("send").addEventListener("submit", async e => {
  e.preventDefault();
  const name = $("send-to").selectedOptions[0]?.textContent ?? "", room = $("send-to").value || null;
  if (await act(e.submitter, room ? `Sent to ${name.replace(/ \([^(]*$/, "")}` : "Sent to everybody", () => call("web_send", { body: $("send-body").value, room }))) { $("send-body").value = ""; $("send-left").textContent = "200 left"; }
});
let searched = "";
async function look(kind, wanted) {
  if (kind === "found") searched = wanted;
  try { looked = await call("web_find", { wanted }); show = kind; $("players").querySelector("[data-show=found]").hidden = kind !== "found"; draw(); } catch (e) { toast(e.message); }
}
$("find").addEventListener("submit", e => { e.preventDefault(); const n = $("find-name").value.replace(/[^a-z0-9]/gi, ""); if (n) look("found", n); });
for (const b of document.querySelectorAll("[data-show]")) b.addEventListener("click", () => {
  if (b.dataset.show === "banned") return look("banned", "");
  show = b.dataset.show; draw();
});
// ---- playing on this PC. A website can't start a program, but it can open a looted: link, and Windows starts what that belongs to.
// The setup file makes it belong to play.bat in the game's folder. The link itself says nothing, so no other website can start
// anything with it but the game.
const LINK = "looted://play";
/** The folder as Windows writes it, or null if it can't be one. No signs that mean something in a .bat file. */
function tidy(path) {
  const p = path.trim().replace(/^"(.*)"$/, "$1").replaceAll("/", "\\").replace(/\\+$/, "").replace(/\\play\.bat$/i, "");
  return /^[a-z]:(\\[^\\:*?"<>|%!^\x00-\x1f]+)+$/i.test(p) ? p : null;
}
function setup(folder) {
  const game = `${folder}\\play.bat`, key = "HKCU\\Software\\Classes\\looted";
  return ["@echo off", "chcp 65001 >nul", "title Looted setup", `if not exist "${game}" goto missing`,
    `reg add "${key}" /ve /d "URL:Looted" /f >nul || goto trouble`, `reg add "${key}" /v "URL Protocol" /d "" /f >nul || goto trouble`,
    `reg add "${key}\\shell\\open\\command" /ve /d "\\"${game}\\"" /f >nul || goto trouble`,
    "echo Done. Now press Launch on the website.", "pause", "exit /b 0",
    ":missing", `echo There is no play.bat in "${folder}". Check the folder on the website.`, "pause", "exit /b 1",
    ":trouble", "echo Windows did not allow it.", "pause", "exit /b 1", ""].join("\r\n");
}
const saved = () => { try { return JSON.parse(localStorage.getItem("looted-game")); } catch { return null; } };
function drawPlay() {
  const s = saved();
  $("launch-where").textContent = s ? `From ${s.folder}` : "It asks where the game is the first time.";
  $("launch-change").hidden = !s;
}
function askFolder() {
  $("folder-path").value = saved()?.folder ?? ""; $("folder-trouble").textContent = ""; $("folder-setup").hidden = true; $("folder-yes").textContent = "Next"; $("folder").showModal();
}
function launch() {
  toast("Starting Looted. If nothing opens, press Change folder and run the setup file again.");
  location.href = LINK;
}
$("launch").addEventListener("click", () => saved()?.ready ? launch() : askFolder());
$("launch-change").addEventListener("click", askFolder);
$("folder-no").addEventListener("click", () => $("folder").close());
$("folder-path").addEventListener("input", () => { $("folder-setup").hidden = true; $("folder-yes").textContent = "Next"; });
$("folder-file").addEventListener("click", () => {
  const a = make("a", { href: URL.createObjectURL(new Blob([setup(saved().folder)], { type: "application/octet-stream" })), download: "looted-setup.bat" });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
});
$("folder-form").addEventListener("submit", e => {
  e.preventDefault();
  const folder = tidy($("folder-path").value), was = saved();
  $("folder-trouble").textContent = folder ? "" : "That isn't a folder on this PC. It looks like D:\\Monke Heist.";
  if (!folder) return;
  if (!$("folder-setup").hidden) {
    localStorage.setItem("looted-game", JSON.stringify({ folder, ready: true })); $("folder").close(); drawPlay(); return launch();
  }
  localStorage.setItem("looted-game", JSON.stringify({ folder, ready: false })); drawPlay();
  $("folder-path").value = folder; $("folder-setup").hidden = false; $("folder-yes").textContent = "Launch";
});
drawPlay();
window.addEventListener("hashchange", draw);
document.addEventListener("visibilitychange", () => { if (!document.hidden && session) refresh(); });
$("logout").addEventListener("click", () => { if (session) fetch(`${URL_}/auth/v1/logout?scope=local`, { method: "POST", headers: { apikey: KEY, Authorization: `Bearer ${session.access}` } }).catch(() => {}); signOut(); });
$("login-form").addEventListener("submit", async e => {
  e.preventDefault();
  $("login-trouble").textContent = ""; e.submitter.disabled = true;
  try { await auth("password", { email: $("email").value.trim(), password: $("password").value }); await start(); }
  catch (e) { $("login-trouble").textContent = e.status === 400 ? "Wrong email or password." : e.message; }
  finally { e.submitter.disabled = false; }
});
async function start() {
  $("login").hidden = true; $("app").hidden = false; $("password").value = "";
  clearInterval(timer);
  await refresh();
  if (session) timer = setInterval(() => { if (!document.hidden) refresh(); }, 15000);
}
if (session) start(); else signOut();
