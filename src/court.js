import { createEngine, buildSystemPrompt, ENGINE_NAME } from "./engine.js";
import { userPrompt, clerkReview } from "./library.js";
import { hasChrome, collectDefendants, sampleDocket } from "./evidence.js";
import { prosecute, DEMO_SCRIPT } from "./prosecutor.js";
import { PRESETS, streamChat, replay } from "./llm.js";
import { Embers } from "./embers.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const embers = new Embers($("embers"));

const state = {
  live: false,           // true: real tabs; false: sample docket
  facts: new Map(),      // tabId -> measured facts
  parser: null,
  trials: new Map(),     // tabId -> { el, sig, trial }
  order: [],
  sentenced: new Map(),  // tabId -> verdict
  clerkSeen: new Set(),
  stamped: new Set(),
  stats: { burn: 0, pardon: 0, exile: 0, probation: 0 },
  abort: null,
  streaming: false,
};

// ---------------------------------------------------------------------------------------------
// settings

const store = {
  async get(key) {
    if (hasChrome) return (await chrome.storage.local.get(key))[key];
    try { return JSON.parse(localStorage.getItem(key)); } catch { return undefined; }
  },
  async set(key, val) {
    if (hasChrome) return chrome.storage.local.set({ [key]: val });
    try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
  },
};

async function loadSettings() {
  return (await store.get("ai")) || { provider: "gemini", ...PRESETS.gemini, apiKey: "" };
}

async function openSettings() {
  const s = await loadSettings();
  const sel = $("f-provider");
  sel.innerHTML = Object.entries(PRESETS).map(([k, p]) => `<option value="${k}">${esc(p.label)}</option>`).join("");
  sel.value = s.provider;
  $("f-base").value = s.baseUrl; $("f-model").value = s.model; $("f-key").value = s.apiKey || "";
  sel.onchange = () => { const p = PRESETS[sel.value]; if (p.baseUrl) $("f-base").value = p.baseUrl; if (p.model) $("f-model").value = p.model; };
  $("settings").showModal();
  $("settings").onclose = async () => {
    if ($("settings").returnValue !== "save") return;
    await store.set("ai", { provider: sel.value, baseUrl: $("f-base").value.trim(), model: $("f-model").value.trim(), apiKey: $("f-key").value.trim() });
    refreshModeNote();
    toast("The bench has been reconfigured.");
  };
}

async function refreshModeNote() {
  const s = await loadSettings();
  $("mode-note").textContent = s.apiKey || s.provider === "ollama"
    ? `Presiding AI: ${PRESETS[s.provider]?.label || "custom"} · ${s.model}. Nothing closes until you bang the gavel.`
    : "No API key set, so the offline prosecutor will preside (add a key in ⚙ for AI-written trials). Nothing closes until you bang the gavel.";
}

// ---------------------------------------------------------------------------------------------
// rendering

function domainOf(url) { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } }

function favHtml(f) {
  if (f.favicon && /^https?:/.test(f.favicon)) return `<img src="${esc(f.favicon)}" alt="" referrerpolicy="no-referrer">`;
  return esc((domainOf(f.url)[0] || "?").toUpperCase());
}

function daysUntil(iso) {
  const t = Date.parse(iso + "T23:59:59");
  return Math.ceil((t - Date.now()) / 86400000);
}

function witnessHtml(w) {
  if (!w || w.pending) return `<div class="wit"><div class="shimmer"></div><div class="shimmer" style="width:60%"></div></div>`;
  let extra = "", cls = w.kind, val = esc(w.value);
  if (w.kind === "deadline" && !w.struck) {
    const d = daysUntil(w.value);
    extra = `<div class="sub">${d < 0 ? "Expired" : d === 0 ? "Closes TODAY" : `${d} day${d === 1 ? "" : "s"} left`}</div>`;
    if (d > 5) cls += " calm";
    val = esc(new Date(w.value + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" }));
  }
  if (w.kind === "progress") {
    const n = Math.max(0, Math.min(100, parseInt(w.value, 10) || 0));
    extra = `<div class="bar"><i style="width:${n}%"></i></div>`;
  }
  if (w.kind === "audio" && !w.struck) val += `<span class="eq"><i></i><i></i><i></i><i></i></span>`;
  if (w.kind === "duplicate") val = `Twin of #${esc(w.value)}`;
  if (w.note) extra += `<div class="sub">${esc(w.note)}</div>`;
  if (w.original) extra += `<div class="was">Testified: ${esc(w.original)}</div>`;
  return `<div class="wit ${cls}${w.struck ? " struck" : ""}" title="${esc(w.struck || "")}">
    <div class="lbl">${esc(w.label || w.kind)}</div><div class="val">${val}</div>${extra}
    ${w.struck ? `<div class="stamp-struck">STRUCK</div>` : ""}
  </div>`;
}

function highlight(src) {
  return esc(src)
    .replace(/^(\w+)(\s*=)/gm, '<span class="id">$1</span>$2')
    .replace(/\b([A-Z][A-Za-z]+)\(/g, '<span class="comp">$1</span>(')
    .replace(/(&quot;.*?&quot;)/g, '<span class="str">$1</span>')
    .replace(/([(,\s])(-?\d+)(?=[,)\s])/g, '$1<span class="num">$2</span>');
}

// The OpenUI Lang statements that built one trial: its Trial line plus every statement it references.
function sourceForTab(tabId, ref) {
  const raw = state.parser.raw;
  let start = ref && raw.has(ref) ? ref : null;
  if (!start) for (const [name, line] of raw) if (new RegExp(`^\\w+\\s*=\\s*Trial\\(\\s*${tabId}\\b`).test(line)) { start = name; break; }
  if (!start) return "";
  const out = [], seen = new Set();
  const walk = (n, depth) => {
    if (seen.has(n) || depth > 2 || !raw.has(n)) return;
    seen.add(n);
    const line = raw.get(n);
    out.push(line);
    const body = line.slice(line.indexOf("=") + 1).replace(/"(?:[^"\\]|\\.)*"/g, "");
    for (const m of body.matchAll(/\b([a-z_]\w*)\b/g)) if (raw.has(m[1])) walk(m[1], depth + 1);
  };
  walk(start, 0);
  return out.join("\n");
}

const pend = (msg) => `<div class="pending">${msg}</div><div class="shimmer"></div><div class="shimmer" style="width:70%"></div>`;
const list = (v) => (Array.isArray(v) ? v : v?.pending ? null : []);

function trialHtml(t, caseNo) {
  const f = t.facts;
  const charges = list(t.charges), defense = list(t.defense), wits = list(t.witnesses);
  const s = t.sentence && !t.sentence.pending ? t.sentence : null;
  const verdictLabel = { burn: "🔥 Burn", pardon: "📌 Pardon", exile: "📚 Exile", probation: "⏳ Probation" };
  const src = sourceForTab(t.tabId, t.__ref);
  return `<div class="face front">
    <div class="case-head">
      <div class="fav">${favHtml(f)}</div>
      <div style="min-width:0">
        <div class="case-no">Case #${caseNo}${f.idleText ? ` · seen ${esc(f.idleText)}` : ""}</div>
        <h3>${esc(t.nickname || "Untitled defendant")}</h3>
        <div class="defendant" title="${esc(f.title)}">${esc(f.title)} — ${esc(domainOf(f.url))}</div>
      </div>
      <button class="flip-btn" data-flip title="Flip to see the OpenUI Lang that built this courtroom">⟨/⟩</button>
    </div>
    <div class="section"><h4>Charges</h4>${charges ? charges.map((c) => c.pending ? pend("…") :
      `<div class="charge"><span class="sev ${esc(c.severity)}">${esc(c.severity)}</span><div><b>${esc(c.name)}</b><span>${esc(c.detail)}</span></div></div>`).join("") : pend("The prosecution is drafting charges…")}</div>
    <div class="section"><h4>Defence</h4>${defense ? defense.map((p) => p.pending ? pend("…") :
      `<div class="plea"><span class="meter ${esc(p.strength)}"><i></i><i></i><i></i></span><span>“${esc(p.argument)}”</span></div>`).join("") : pend("The defence is preparing its plea…")}</div>
    <div class="section"><h4>Witnesses</h4>${wits ? `<div class="witnesses">${wits.map(witnessHtml).join("") || `<div class="pending">No witnesses called.</div>`}</div>` : pend("Summoning witnesses…")}</div>
    ${s ? `<div class="sentence"><div><div class="rec">The bench recommends</div>
        <div class="verdict v-${esc(s.verdict)}">${verdictLabel[s.verdict]}${s.verdict === "probation" ? ` · ${s.days} days` : ""}</div>
        <div class="why">${esc(s.reason)}</div></div></div>
      ${s.streaming ? "" : `<div class="gavels">`}${s.streaming ? "" : ["burn", "pardon", "exile", "probation"].map((v) =>
        `<button data-tab="${t.tabId}" data-verdict="${v}" class="${v === s.verdict ? "rec" : ""}">${verdictLabel[v]}</button>`).join("") + "</div>"}`
      : `<div class="section">${pend("The jury is deliberating…")}</div>`}
  </div>
  <div class="face back">
    <div class="back-head"><span class="tk-badge">OpenUI Lang</span><b>How this courtroom was built</b><button class="flip-btn" data-flip>Flip back</button></div>
    <pre>${highlight(src) || "Streaming…"}</pre>
    <div class="back-foot">${src.split("\n").filter(Boolean).length} statements, streamed by the bench and checked by the Clerk.</div>
  </div>`;
}

function summoningCard() {
  const el = document.createElement("article");
  el.className = "case summoning";
  el.innerHTML = `<div class="face front"><div class="case-head"><div class="fav">?</div><div><div class="case-no">Docket entry</div><h3>Summoning defendant…</h3></div></div>${pend("")}${pend("")}</div>`;
  return el;
}

function logClerk(entry) {
  if (state.clerkSeen.has(entry.text)) return;
  state.clerkSeen.add(entry.text);
  const li = document.createElement("li");
  li.className = entry.level;
  li.textContent = entry.text;
  $("clerk").appendChild(li);
  if (entry.level !== "info") toast(entry.text);
}

const VALID = ["burn", "pardon", "exile", "probation"];

function render() {
  // committed statements are what the Clerk judges; the partial line only fills in text as it streams
  const { committed, shown } = state.parser.roots();
  const root = shown || committed;
  if (!root) return;
  if (root.note) $("docket-note").textContent = root.note;
  const items = Array.isArray(root.trials) ? root.trials : [];
  const citems = committed && Array.isArray(committed.trials) ? committed.trials : [];
  const docket = $("docket");
  const tried = new Set();
  let caseNo = 0;

  items.forEach((_, idx) => {
    const item = citems[idx];
    const live = items[idx];
    let el = docket.querySelector(`[data-slot="${idx}"]`);
    if (!item || item.pending || item.__c !== "Trial" || item.tabId == null) {
      if (!el) { el = summoningCard(); el.dataset.slot = idx; docket.appendChild(el); }
      return;
    }
    const { trial, log } = clerkReview(item, state.facts, tried);
    log.forEach(logClerk);
    caseNo++;
    if (!trial) {
      if (el && !el.classList.contains("rejected")) { el.className = "case rejected"; el.innerHTML = `<div class="face front"><h3>Thrown out</h3><p class="pending">${esc(log[0]?.text)}</p></div>`; }
      return;
    }
    tried.add(trial.tabId);
    // overlay still-streaming parts (unverified until their line completes)
    if (live && live.__c === "Trial") {
      for (const k of ["charges", "defense", "witnesses"]) {
        if (trial[k]?.pending && Array.isArray(live[k]) && live[k].length) trial[k] = live[k];
      }
      if ((!trial.sentence || trial.sentence.pending) && live.sentence && VALID.includes(live.sentence.verdict)) {
        trial.sentence = { ...live.sentence, streaming: true };
      }
      if (live.nickname && live.nickname.length > (trial.nickname || "").length) trial.nickname = live.nickname;
    }
    if (state.sentenced.has(trial.tabId)) return; // never re-render a sentenced case
    const sig = JSON.stringify(trial, (k, v) => (k === "facts" ? undefined : v));
    if (!el) { el = document.createElement("article"); el.dataset.slot = idx; docket.appendChild(el); }
    if (el.dataset.sig !== sig) {
      // only the first render of a case file animates in; later streaming updates swap content in place
      const settled = el.dataset.rendered === "1";
      el.className = "case" + (el.classList.contains("flipped") ? " flipped" : "") + (settled ? " settled" : "");
      el.dataset.tab = trial.tabId;
      el.dataset.sig = sig;
      el.innerHTML = trialHtml(trial, caseNo);
      el.dataset.rendered = "1";
      el.querySelectorAll(".stamp-struck").forEach((st) => {
        const key = `${trial.tabId}:${st.parentElement.querySelector(".lbl")?.textContent}`;
        if (state.stamped.has(key)) st.classList.add("seen"); else state.stamped.add(key);
      });
    }
    state.trials.set(trial.tabId, { el, trial });
  });
  $("s-docket").textContent = state.trials.size;
  $("btn-mass").disabled = ![...state.trials.values()].some(({ trial }) => trial.sentence && !trial.sentence.streaming && !state.sentenced.has(trial.tabId));
}

function renderSource(done) {
  const src = esc(state.parser.source)
    .replace(/^(\w+)(\s*=)/gm, '<span class="id">$1</span>$2')
    .replace(/\b([A-Z][A-Za-z]+)\(/g, '<span class="comp">$1</span>(')
    .replace(/(&quot;.*?&quot;)/g, '<span class="str">$1</span>')
    .replace(/([(,\s])(-?\d+)(?=[,)\s])/g, '$1<span class="num">$2</span>');
  const pre = $("source");
  const atBottom = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40;
  pre.innerHTML = src + (done ? "" : '<span class="cursor"></span>');
  if (atBottom) pre.scrollTop = pre.scrollHeight;
}

// ---------------------------------------------------------------------------------------------
// session

async function convene({ sample }) {
  stopStream();
  state.live = !sample && hasChrome;
  const { docket } = state.live ? await collectDefendants() : sampleDocket();
  if (!docket.length) { toast("No tabs to try. Your browser is innocent."); return; }
  state.facts = new Map(docket.map((d) => [d.id, d]));
  state.parser = createEngine();
  state.trials.clear(); state.sentenced.clear(); state.clerkSeen.clear(); state.stamped.clear();
  $("docket").innerHTML = ""; $("clerk").innerHTML = ""; $("docket-note").textContent = "";
  $("lobby").hidden = true; $("session").hidden = false;
  $("tagline").textContent = state.live ? "Court is in session. These are your real tabs." : "Sample trial. Nothing real will close.";

  const settings = await loadSettings();
  if (!sample && settings.provider === "ollama" && docket.length > 5) {
    docket.length = 5;
    state.facts = new Map(docket.map((d) => [d.id, d]));
    logClerk({ level: "info", text: "Local model: trying the 5 most suspicious tabs so it stays fast and light on memory." });
  }
  const useAI = !sample && (settings.apiKey || settings.provider === "ollama") && settings.baseUrl;
  state.abort = new AbortController();
  const signal = state.abort.signal;
  let stream;
  if (sample) {
    stream = replay(DEMO_SCRIPT, { signal });
    logClerk({ level: "info", text: "Sample docket loaded. The bench's script contains three false testimonies. Watch the Clerk." });
  } else if (useAI) {
    stream = streamChat({ ...settings, system: buildSystemPrompt(), user: userPrompt(docket), signal });
    logClerk({ level: "info", text: `${docket.length} defendants. ${PRESETS[settings.provider]?.label || "The AI"} presides.` });
  } else {
    stream = replay(prosecute(docket), { signal, speed: 1.6 });
    logClerk({ level: "info", text: `${docket.length} defendants. The offline prosecutor presides (no API key).` });
  }

  logClerk({ level: "info", text: `OpenUI engine: ${ENGINE_NAME} (components, system prompt and streaming parser).` });
  state.streaming = true;
  let frame = 0;
  try {
    for await (const chunk of stream) {
      state.parser.feed(chunk);
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(); renderSource(false); tick(true); });
    }
  } catch (e) {
    if (e.name !== "AbortError") {
      toast(`${e.message} Falling back to the offline prosecutor.`);
      state.parser = createEngine();
      $("docket").innerHTML = "";
      state.trials.clear();
      for await (const chunk of replay(prosecute(docket), { signal, speed: 2 })) {
        state.parser.feed(chunk);
        render(); renderSource(false);
      }
    }
  }
  state.parser.end();
  state.streaming = false;
  render(); renderSource(true); tick(false);
  state.parser.errors.forEach((e) => logClerk({ level: "objection", text: `Unparseable testimony ignored: ${String(e).slice(0, 80)}` }));
}

function tick(live) {
  const p = state.parser;
  const line = live ? (p.buffer.trim() || [...p.raw.values()].pop() || "") : `✓ Stream complete. Flip any case file (⟨/⟩) to see its OpenUI Lang.`;
  $("tk-line").textContent = line;
  $("tk-stats").textContent = `${p.count} statements · ${(new Blob([p.source]).size / 1024).toFixed(1)} KB`;
  $("ticker").classList.toggle("live", live);
}

function stopStream() { state.abort?.abort(); state.abort = null; }

// ---------------------------------------------------------------------------------------------
// sentencing: the gavel actually acts on your browser

async function exileFolder() {
  const found = await chrome.bookmarks.search({ title: "Tab Court · Exile" });
  const folder = found.find((b) => !b.url);
  return folder ? folder.id : (await chrome.bookmarks.create({ title: "Tab Court · Exile" })).id;
}

async function carryOut(tabId, verdict, days) {
  if (!state.live) return; // sample trial: theatre only
  const f = state.facts.get(tabId);
  try {
    if (verdict === "pardon") await chrome.tabs.update(tabId, { pinned: true });
    if (verdict === "exile") {
      await chrome.bookmarks.create({ parentId: await exileFolder(), title: f.title, url: f.url });
      await chrome.tabs.remove(tabId);
    }
    if (verdict === "probation") {
      const name = `probation:${tabId}:${Date.now()}`;
      const { probation = {} } = await chrome.storage.local.get("probation");
      probation[name] = { title: f.title, url: f.url };
      await chrome.storage.local.set({ probation });
      await chrome.alarms.create(name, { delayInMinutes: Math.max(1, days) * 1440 });
      await chrome.tabs.remove(tabId);
    }
    if (verdict === "burn") await chrome.tabs.remove(tabId);
  } catch (e) {
    toast(`The defendant escaped: ${e.message}`);
  }
}

const STAMP = { burn: "BURNED", pardon: "PARDONED", exile: "EXILED", probation: "PROBATION" };
const CLASS = { burn: "burned", pardon: "pardoned", exile: "exiled", probation: "probationed" };

async function sentence(tabId, verdict) {
  const entry = state.trials.get(tabId);
  if (!entry || state.sentenced.has(tabId)) return;
  state.sentenced.set(tabId, verdict);
  const { el, trial } = entry;
  const days = trial.sentence?.days || 3;
  state.stats[verdict]++;
  $(`s-${verdict}`).textContent = state.stats[verdict];
  el.classList.add("done", CLASS[verdict]);
  const stamp = document.createElement("div");
  stamp.className = "final-stamp";
  stamp.textContent = STAMP[verdict];
  el.classList.remove("flipped");
  (el.querySelector(".front") || el).appendChild(stamp);

  if (verdict === "burn") {
    setTimeout(() => {
      embers.burn(el.getBoundingClientRect());
      el.classList.add("burning");
    }, 350);
  } else if (verdict !== "pardon") {
    el.classList.add("gone");
  }
  if (verdict !== "pardon") {
    addGrave({ tabId, title: trial.nickname, page: trial.facts.title, url: trial.facts.url, verdict, at: Date.now() });
    setTimeout(() => { el.remove(); }, verdict === "burn" ? 1500 : 1700);
  }
  await carryOut(tabId, verdict, days);
  render();
}

async function massSentence() {
  const queue = [...state.trials.values()].filter(({ trial }) => trial.sentence && !trial.sentence.streaming && !state.sentenced.has(trial.tabId));
  $("btn-mass").disabled = true;
  for (const { trial } of queue) {
    sentence(trial.tabId, trial.sentence.verdict);
    await new Promise((r) => setTimeout(r, 260));
  }
}

// ---------------------------------------------------------------------------------------------
// graveyard & appeals

let graves = [];
async function loadGraves() {
  graves = state.live || hasChrome ? (await store.get("graveyard")) || [] : [];
  drawGraves();
}
function addGrave(g) { graves.unshift(g); graves = graves.slice(0, 40); if (state.live) store.set("graveyard", graves); drawGraves(); }
function drawGraves() {
  $("graveyard").hidden = !graves.length;
  $("grave-count").textContent = graves.length;
  $("graves").innerHTML = graves.map((g, i) => `
    <div class="grave">
      <div class="rip">R · I · P</div>
      <div class="gname" title="${esc(g.page)}">${esc(g.title)}</div>
      <div class="how">${esc(STAMP[g.verdict])} · ${new Date(g.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
      <button class="ghost" data-appeal="${i}">Appeal</button>
    </div>`).join("");
}
async function appeal(i) {
  const g = graves[i];
  if (!g) return;
  if (hasChrome && /^(https?|file):/.test(g.url)) await chrome.tabs.create({ url: g.url, active: false });
  if (hasChrome && g.verdict === "probation") {
    const { probation = {} } = await chrome.storage.local.get("probation");
    for (const k of Object.keys(probation)) if (k.startsWith(`probation:${g.tabId}:`)) { delete probation[k]; chrome.alarms.clear(k); }
    await chrome.storage.local.set({ probation });
  }
  graves.splice(i, 1);
  if (state.live || hasChrome) store.set("graveyard", graves);
  drawGraves();
  toast(`Appeal granted. "${g.title}" ${hasChrome ? "is back in your tabs" : "walks free"}.`);
}

// ---------------------------------------------------------------------------------------------
// misc

let toastTimer;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3200);
}

$("docket").addEventListener("click", (e) => {
  const flip = e.target.closest("[data-flip]");
  if (flip) { flip.closest(".case")?.classList.toggle("flipped"); return; }
  const b = e.target.closest("button[data-verdict]");
  if (b) sentence(Number(b.dataset.tab), b.dataset.verdict);
});
$("graves").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-appeal]");
  if (b) appeal(Number(b.dataset.appeal));
});
$("docket").addEventListener("pointermove", (e) => {
  const c = e.target.closest(".case");
  if (!c || c.classList.contains("done")) return;
  const r = c.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
  c.style.setProperty("--ry", `${(x * 9).toFixed(2)}deg`);
  c.style.setProperty("--rx", `${(-y * 7).toFixed(2)}deg`);
});
$("docket").addEventListener("pointerout", (e) => {
  const c = e.target.closest(".case");
  if (c && !c.contains(e.relatedTarget)) { c.style.setProperty("--rx", "0deg"); c.style.setProperty("--ry", "0deg"); }
});
$("grave-toggle").onclick = () => $("graveyard").classList.toggle("collapsed");

function buildOrbit(titles) {
  const orbit = $("orbit");
  const verdicts = ["burn", "pardon", "exile", "probation"];
  const list = titles.slice(0, 12);
  while (list.length < 8) list.push(["New Tab", "How to center a div", "Amazon.in cart", "Lofi beats", "Byzantine Empire", "Job posting"][list.length % 6]);
  const n = list.length, radius = Math.max(520, n * 58);
  orbit.innerHTML = list.map((t, i) => {
    const v = verdicts[i % 4];
    return `<div class="ofile" data-a="${(360 / n) * i}" data-y="${i % 2 ? -26 : 22}" data-r="${radius}">
      <div class="card"><div class="on">Case #${i + 1}</div><div class="ot">${esc(t)}</div><div class="os ${v}">${v.toUpperCase()}</div></div></div>`;
  }).join("");
  orbit.querySelectorAll(".ofile").forEach((el) => {
    el.style.transform = `rotateY(${el.dataset.a}deg) translateZ(${el.dataset.r}px) translateY(${el.dataset.y}px) rotateY(${-el.dataset.a}deg)`;
  });
}

function slamThen(fn) {
  const g = $("gavel3d"), stage = $("stage");
  g.classList.remove("slam"); void g.offsetWidth; g.classList.add("slam");
  setTimeout(() => {
    $("shock").classList.remove("go"); void $("shock").offsetWidth; $("shock").classList.add("go");
    stage.classList.add("scatter");
    stage.querySelectorAll(".ofile").forEach((el) => {
      el.style.transform = `rotateY(${el.dataset.a}deg) translateZ(${Number(el.dataset.r) * 2.6}px) translateY(${el.dataset.y * 4}px) rotateY(${-el.dataset.a}deg)`;
    });
  }, 380);
  setTimeout(() => { fn(); g.classList.remove("slam"); stage.classList.remove("scatter"); }, 1050);
}

$("btn-convene").onclick = () => slamThen(() => convene({ sample: !hasChrome }));
$("btn-sample").onclick = () => slamThen(() => convene({ sample: true }));
$("btn-mass").onclick = massSentence;
$("btn-adjourn").onclick = () => { stopStream(); $("session").hidden = true; $("lobby").hidden = false; initLobby(); };
$("btn-settings").onclick = openSettings;
$("btn-source").onclick = () => ($("record").hidden = !$("record").hidden);
$("btn-record-close").onclick = () => ($("record").hidden = true);

async function initLobby() {
  if (hasChrome) {
    const self = chrome.runtime.getURL("court.html");
    const tabs = (await chrome.tabs.query({})).filter((t) => !t.pinned && !(t.url || "").startsWith(self));
    $("tab-count").textContent = tabs.length;
    $("btn-convene").textContent = `🔨 Put all ${Math.min(tabs.length, 30)} on trial`;
    buildOrbit(tabs.map((t) => (t.title || "Untitled").slice(0, 60)));
  } else {
    $("tab-count").textContent = "9";
    $("lobby-eyebrow").textContent = "Demo courtroom";
    $("btn-convene").textContent = "🔨 Start the trial";
    $("btn-sample").textContent = "⬇ Put your own tabs on trial";
    $("btn-sample").onclick = () => window.open(EXTENSION_URL, "_blank");
    buildOrbit(sampleDocket().docket.map((d) => d.title));
  }
  $("tagline").textContent = "Every tab gets a trial. You're the judge. The guilty burn.";
  refreshModeNote();
}

const EXTENSION_URL = "https://github.com/redcode333/TAB-COURT#install-in-one-minute";

// One click, boom: the toolbar button opens court.html?auto=1, and a shared link can use ?play.
const AUTO = new URLSearchParams(location.search);
initLobby().then(() => {
  if (AUTO.has("auto") || AUTO.has("play")) {
    history.replaceState(null, "", location.pathname);
    setTimeout(() => slamThen(() => convene({ sample: !hasChrome })), 700);
  }
});
loadGraves();
