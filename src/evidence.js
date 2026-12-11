// Gathers measured facts about every open tab. These facts are the ground truth the Clerk checks
// the model's testimony against.

export const hasChrome = typeof chrome !== "undefined" && !!chrome.tabs?.query;

const MAX_DEFENDANTS = 30;

export function idleText(ms) {
  if (ms == null) return null;
  const min = Math.round(ms / 60000);
  if (min < 2) return "just now";
  if (min < 60) return `${min} minutes ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

function normalizeUrl(u) {
  try {
    const url = new URL(u);
    url.hash = "";
    for (const k of [...url.searchParams.keys()]) if (/^(utm_|ref|fbclid|gclid)/i.test(k)) url.searchParams.delete(k);
    return url.toString().replace(/\/$/, "");
  } catch { return u; }
}

// Runs inside each page (chrome.scripting). Must be self-contained.
function pageProbe() {
  const text = (document.body?.innerText || "").replace(/\s+/g, " ").trim();
  const meta = document.querySelector('meta[name="description"],meta[property="og:description"]')?.content || "";
  const prices = [...new Set((text.match(/(?:₹|Rs\.?\s?|INR\s?|\$|€|£)\s?\d[\d,]*(?:\.\d{1,2})?/g) || []).map((p) => p.replace(/\s+/g, "")))].slice(0, 5);
  const iso = text.match(/\b20\d\d-[01]\d-[0-3]\d\b/g) || [];
  const months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const human = [...text.matchAll(/\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*,?\s+(20\d\d)\b/gi)]
    .map((m) => `${m[3]}-${String(months[m[2].slice(0, 3).toLowerCase()]).padStart(2, "0")}-${m[1].padStart(2, "0")}`);
  const dates = [...new Set([...iso, ...human])].slice(0, 5);
  const max = document.documentElement.scrollHeight - innerHeight;
  const progress = max > 400 ? Math.round((scrollY / max) * 100) : null;
  return { snippet: (meta || text).slice(0, 280), prices, dates, progress };
}

async function probe(tab) {
  if (!/^https?:/.test(tab.url || "") || tab.discarded) return {};
  try {
    const res = await Promise.race([
      chrome.scripting.executeScript({ target: { tabId: tab.id }, func: pageProbe }),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 1500)),
    ]);
    return res?.[0]?.result || {};
  } catch { return {}; }
}

export async function collectDefendants() {
  const self = chrome.runtime.getURL("court.html");
  const tabs = (await chrome.tabs.query({})).filter((t) => !t.pinned && !(t.url || "").startsWith(self));
  const now = Date.now();
  const seen = new Map();
  const list = tabs.map((t) => {
    const norm = normalizeUrl(t.url || t.pendingUrl || "");
    const duplicateOf = seen.has(norm) ? seen.get(norm) : null;
    if (!seen.has(norm)) seen.set(norm, t.id);
    const idleMs = t.active ? 0 : t.lastAccessed ? now - t.lastAccessed : null;
    return {
      id: t.id, windowId: t.windowId, title: t.title || "Untitled", url: t.url || "",
      favicon: t.favIconUrl || "", audible: !!t.audible, duplicateOf, idleMs, idleText: idleText(idleMs),
    };
  });
  // Most suspicious first: duplicates, then the longest idle.
  list.sort((a, b) => (b.duplicateOf != null) - (a.duplicateOf != null) || (b.idleMs ?? 0) - (a.idleMs ?? 0));
  const docket = list.slice(0, MAX_DEFENDANTS);
  await Promise.all(docket.map(async (d) => {
    const tab = tabs.find((t) => t.id === d.id);
    Object.assign(d, await probe(tab));
  }));
  return { docket, total: list.length };
}

// A sample docket so anyone can watch a trial without installing or adding an API key.
const DAY = 86400000;
export function sampleDocket() {
  const d = (id, title, url, idleMs, extra = {}) => ({
    id, title, url, favicon: "", audible: false, duplicateOf: null, idleMs, idleText: idleText(idleMs),
    prices: [], dates: [], progress: null, snippet: "", ...extra,
  });
  return {
    total: 9,
    docket: [
      d(311, "How to center a div - Stack Overflow", "https://stackoverflow.com/questions/114543/how-to-center-a-div", 9 * DAY, { duplicateOf: 287 }),
      d(287, "How to center a div - Stack Overflow", "https://stackoverflow.com/questions/114543/how-to-center-a-div", 9 * DAY),
      d(102, "Byzantine Empire - Wikipedia", "https://en.wikipedia.org/wiki/Byzantine_Empire", 23 * DAY, { progress: 4, snippet: "The Byzantine Empire, also referred to as the Eastern Roman Empire..." }),
      d(140, "New Tab", "chrome://newtab/", 6 * DAY),
      d(219, "boAt Rockerz 450 Bluetooth Headphones : Amazon.in", "https://www.amazon.in/boAt-Rockerz-450/dp/B07PR1CL3S", 4 * DAY, { prices: ["₹1,799", "₹3,990"], snippet: "boAt Rockerz 450, 15 hours playback, 40mm drivers. 55% off." }),
      d(256, "Lofi hip hop radio - beats to relax/study to - YouTube", "https://www.youtube.com/watch?v=jfKfPfyJRdk", 2 * DAY, { audible: true }),
      d(198, "Software Engineer Intern - Razorpay | LinkedIn", "https://www.linkedin.com/jobs/view/3791234567", 1 * DAY, { dates: ["2026-12-14"], snippet: "Applications close on 14 Dec 2026. Bengaluru, on-site." }),
      d(330, "10 Rust tips nobody tells you | Medium", "https://medium.com/@dev/10-rust-tips", 12 * DAY, { progress: 38, snippet: "8 min read" }),
      d(177, "DBMS Assignment 3 - Google Docs", "https://docs.google.com/document/d/1x2y3z/edit", 25 * 60000),
    ],
  };
}
