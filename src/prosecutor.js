// Offline prosecutor: writes OpenUI Lang from measured facts using rules, so Tab Court works with no
// API key. The output goes through the exact same streaming parser, renderer and Clerk as the AI.

const q = (s) => JSON.stringify(String(s));

const RULES = [
  ["empty", /^(chrome:\/\/newtab|about:blank|edge:\/\/newtab)/],
  ["ai", /claude\.ai|chatgpt\.com|chat\.openai|gemini\.google|perplexity\.ai|copilot\.microsoft|poe\.com|chat\.deepseek|grok\.com/],
  ["social", /web\.whatsapp|instagram\.com|(^|\.)x\.com|twitter\.com|reddit\.com|facebook\.com|web\.telegram|linkedin\.com\/feed/],
  ["deadline", /linkedin\.com\/jobs|naukri|greenhouse\.io|lever\.co|myworkday|internshala|wellfound|forms\.gle|docs\.google\.com\/forms|typeform/],
  ["event", /aitinkerers|devpost|lu\.ma|luma\.com|burnthechat|unstop|eventbrite|mlh\.io|hackerearth|devfolio|meetup\.com/],
  ["finance", /zerodha|kite\.|groww|sensibull|tradingview|moneycontrol|upstox|angelone|nseindia|option|screener\.in|tickertape/],
  ["shopping", /amazon\.|flipkart|myntra|ajio|meesho|nykaa|croma|reliancedigital|ebay|etsy|tatacliq|\/shop|\/product/],
  ["travel", /irctc|makemytrip|goibibo|cleartrip|booking\.com|airbnb|redbus|ixigo|skyscanner|agoda/],
  ["learning", /coursera|udemy|leetcode|geeksforgeeks|w3schools|nptel|khanacademy|edx\.org|freecodecamp|codeforces|hackerrank/],
  ["docs", /developer\.mozilla|npmjs\.com|readthedocs|stackoverflow|\/docs|docs\.|github\.com\/[^/]+\/[^/]+\/issues|devdocs/],
  ["media", /youtube\.com\/watch|youtu\.be|netflix|hotstar|primevideo|spotify|jiocinema|twitch\.tv/],
  ["work", /docs\.google\.com|notion\.so|figma\.com|github\.com|gitlab|overleaf|localhost|127\.0\.0\.1|vercel\.app|netlify\.app|linear\.app|jira/],
  ["reading", /wikipedia|medium\.com|dev\.to|substack|blog|news|arxiv|hashnode|theverge|techcrunch/],
];

const SITE_NAMES = {
  "claude.ai": "Claude", "chatgpt.com": "ChatGPT", "gemini.google.com": "Gemini", "perplexity.ai": "Perplexity",
  "youtube.com": "YouTube", "github.com": "GitHub", "stackoverflow.com": "Stack Overflow", "amazon.in": "Amazon",
  "flipkart.com": "Flipkart", "linkedin.com": "LinkedIn", "web.whatsapp.com": "WhatsApp", "docs.google.com": "Google Docs",
};

export function category(d) {
  const u = (d.url || "").toLowerCase();
  if (!u || d.title === "New Tab") return "empty";
  for (const [cat, re] of RULES) if (re.test(u)) return cat;
  return "other";
}

function host(url) { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } }
function siteName(url) { const h = host(url); return SITE_NAMES[h] || h.split(".").slice(-2, -1)[0]?.replace(/^\w/, (c) => c.toUpperCase()) || "the web"; }

// "Option Strategy Builder India | Iron Condor & S..." -> "Option Strategy Builder India"
function nickTopic(title, n) { return topic(title, n).replace(/…$/, ""); }
function topic(title, max = 6) {
  let t = (title || "Untitled").replace(/\s*\(\d+\)\s*/g, " ").split(/\s[-|·•—:]\s|\s\|\s/)[0].trim();
  const words = t.split(/\s+/);
  if (words.length > max) t = words.slice(0, max).join(" ") + "…";
  return t || "Untitled";
}

const hoursOf = (d) => (d.idleMs == null ? 0 : d.idleMs / 3600000);
const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];
function weekdayIn(days) { return new Date(Date.now() + days * 86400000).toLocaleDateString("en-IN", { weekday: "long" }); }
function daysLeft(iso) { return Math.ceil((Date.parse(iso + "T23:59:59") - Date.now()) / 86400000); }
function prettyDate(iso) { return new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" }); }

function trialFor(d) {
  const cat = category(d), h = hoursOf(d), age = d.idleText || "some time ago", T = topic(d.title, 5), site = siteName(d.url);
  const dur = !d.idleText || d.idleText === "just now" ? "a few minutes" : d.idleText.replace(/ ago$/, "");
  const seed = d.id || 0;
  const C = [], P = [], W = [];
  let verdict, reason, days = null, nick;
  const charge = (name, detail, sev) => C.push(`Charge(${q(name)}, ${q(detail)}, ${q(sev)})`);
  const plea = (text, strength) => P.push(`Plea(${q(text)}, ${q(strength)})`);
  const wit = (kind, label, value) => W.push(`Witness(${q(kind)}, ${q(label)}, ${q(value)})`);

  if (d.duplicateOf != null) {
    charge("Identity Theft", `Same page as tab #${d.duplicateOf}: "${T}" is open twice`, "high");
    plea(pick(["Claims the copy 'loads faster'", "Was opened 'just to be safe'", "Swears it's a different scroll position"], seed), "weak");
    wit("duplicate", "The original", String(d.duplicateOf));
    verdict = "burn"; reason = `Tab #${d.duplicateOf} already holds "${T}". One copy is enough.`;
    nick = `The ${nickTopic(d.title, 2)} Clone`;
  } else if (cat === "empty") {
    charge("Loitering", `A blank new tab, untouched for ${dur}`, h > 24 ? "high" : "medium");
    plea("Was about to search for something important", "weak");
    verdict = "burn"; reason = "It holds nothing. Closing it loses nothing.";
    nick = "The Void";
  } else if (cat === "ai") {
    charge(`Consorting with ${site}`, `The chat "${T}" has been open for ${dur}`, h > 24 ? "medium" : "low");
    if (h > 24) charge("Cold Case", `No follow-up questions in ${dur}`, "medium");
    plea(`"${T}" might still need one more follow-up question`, h < 3 ? "strong" : "fair");
    if (h < 3) { verdict = "pardon"; reason = `You're mid-conversation about "${T}". Carry on.`; }
    else { verdict = "burn"; reason = `${site} keeps "${T}" in your chat history. Closing the tab loses nothing.`; }
    nick = `The ${nickTopic(d.title, 3)} Consultation`;
  } else if (cat === "social") {
    charge("Doomscrolling", `${site} has been open for ${dur}, waiting to pull you back in`, "medium");
    plea("Someone might message you", "weak");
    verdict = "burn"; reason = `${site} will notify you anyway. The tab only tempts you.`;
    nick = `The ${site} Distraction`;
  } else if (cat === "deadline") {
    const date = d.dates?.find((x) => daysLeft(x) >= -30);
    if (date) {
      const n = daysLeft(date);
      wit("deadline", "Closes on", date);
      if (n < 0) {
        charge("Missed Deadline", `"${T}" closed on ${prettyDate(date)}`, "high");
        plea("Maybe they'll extend it?", "weak");
        verdict = "burn"; reason = `The deadline passed on ${prettyDate(date)}. Let it go.`;
      } else {
        charge("Procrastination", `"${T}" closes ${prettyDate(date)}: ${n === 0 ? "TODAY" : `${n} day${n === 1 ? "" : "s"} left`}`, n <= 3 ? "high" : "medium");
        plea("This one could change your career", "strong");
        verdict = "pardon"; reason = `Pinned. Apply before ${prettyDate(date)}.`;
      }
    } else {
      charge("Unapplied Application", `"${T}" has been open for ${dur} with no action`, h > 48 ? "high" : "medium");
      plea("This one could change your career", "strong");
      verdict = "probation"; days = 2; reason = `Apply to "${T}" by ${weekdayIn(2)} or it burns.`;
    }
    nick = `The ${nickTopic(d.title, 3)} Dream`;
  } else if (cat === "event") {
    charge("Inspiration Hoarding", `"${T}" kept open for ${dur} for 'research'`, h > 24 ? "medium" : "low");
    plea("It's reference for your own build", h < 24 ? "strong" : "fair");
    if (h < 24) { verdict = "pardon"; reason = `You're building for "${T}". Keep it close.`; }
    else { verdict = "exile"; reason = `"${T}" saved to bookmarks for your next build.`; }
    nick = `The ${nickTopic(d.title, 3)} Muse`;
  } else if (cat === "finance") {
    charge("Market Watching", `"${T}" on ${site}, open for ${dur}`, h > 24 ? "medium" : "low");
    plea("Positions might need checking", h < 6 ? "strong" : "fair");
    if (h < 6) { verdict = "pardon"; reason = `Live market tool, visited ${age}. Pinned.`; }
    else { verdict = "exile"; reason = `"${T}" bookmarked. The market will still be there tomorrow.`; }
    nick = `The ${nickTopic(d.title, 3)} Gamble`;
  } else if (cat === "shopping") {
    const [p0, p1] = d.prices || [];
    charge("Window Shopping", `"${T}" sitting in a tab for ${dur}${p0 ? ` at ${p0}` : ""}`, h > 72 ? "high" : "medium");
    if (p0) { wit("price", "Price on page", p0); plea(p1 ? `${p0}, down from ${p1}. That's a real deal.` : `${p0} is a fair price if you need it`, "fair"); }
    else plea("You were seriously considering it", "fair");
    verdict = "probation"; days = 3; reason = `Decide on "${T}"${p0 ? ` at ${p0}` : ""} by ${weekdayIn(3)}.`;
    nick = `The ${nickTopic(d.title, 2)} Temptation`;
  } else if (cat === "travel") {
    const p0 = d.prices?.[0];
    charge("Trip Daydreaming", `"${T}" open for ${dur}${p0 ? `, fare ${p0}` : ""}`, "medium");
    if (p0) wit("price", "Fare on page", p0);
    plea("Prices go up if you close it", "fair");
    verdict = "probation"; days = 2; reason = `Book or drop "${T}" by ${weekdayIn(2)}.`;
    nick = `The ${nickTopic(d.title, 3)} Getaway`;
  } else if (cat === "learning") {
    charge("Unfinished Homework", `"${T}" on ${site}, last opened ${age}`, h > 72 ? "high" : "medium");
    if (d.progress != null) wit("progress", "Progress", `${d.progress}%`);
    plea("You're actually learning from this", "fair");
    if (h < 12) { verdict = "pardon"; reason = `Studied ${age}. Keep going on "${T}".`; }
    else { verdict = "exile"; reason = `"${T}" bookmarked. Resume when you sit down to study.`; }
    nick = `The ${nickTopic(d.title, 3)} Lesson`;
  } else if (cat === "docs") {
    charge("Reference Hoarding", `"${T}" kept open for ${dur}, 'just in case'`, h > 48 ? "medium" : "low");
    plea("You'll need it the moment you close it", h < 2 ? "strong" : "fair");
    if (h < 2) { verdict = "pardon"; reason = `Consulted ${age}. You're still using "${T}".`; }
    else { verdict = "exile"; reason = `"${T}" bookmarked. Docs are one search away anyway.`; }
    nick = `The ${nickTopic(d.title, 3)} Reference`;
  } else if (cat === "media") {
    if (d.audible) { charge("Disturbing the Peace", `"${T}" is playing sound in the background`, "medium"); wit("audio", "Currently playing", "Yes"); }
    else charge("Binge Bait", `"${T}" waiting ${dur} to steal your evening`, h > 24 ? "medium" : "low");
    plea(d.audible ? "It's your focus music" : "You'll watch it later, promise", "fair");
    if (d.audible || h < 3) { verdict = "pardon"; reason = d.audible ? `"${T}" is still playing. Pinned.` : `Watched ${age}. Allowed.`; }
    else { verdict = "burn"; reason = `${site} remembers "${T}" in your history. The tab can go.`; }
    nick = `The ${nickTopic(d.title, 3)} Loop`;
  } else if (cat === "work") {
    charge(h < 6 ? "Workaholism" : "Abandoned Project", h < 6 ? `"${T}" edited ${age}` : `"${T}" untouched for ${dur}`, h < 6 ? "low" : "medium");
    plea(h < 6 ? "You literally need this right now" : "The project isn't finished yet", h < 6 ? "strong" : "fair");
    if (h < 24) { verdict = "pardon"; reason = `Active work on "${T}". Pinned.`; }
    else { verdict = "exile"; reason = `"${T}" bookmarked. Reopen when you return to it.`; }
    nick = `The ${nickTopic(d.title, 3)} Project`;
  } else if (cat === "reading") {
    charge("False Promises", `"I'll read '${T}' later," you said ${age}`, h > 72 ? "high" : "medium");
    if (d.progress != null) wit("progress", "Read so far", `${d.progress}%`);
    plea(d.snippet ? `It's about: ${d.snippet.slice(0, 70)}…` : "Knowledge is power", "fair");
    verdict = h < 3 ? "pardon" : "exile"; reason = verdict === "pardon" ? `You're reading "${T}" right now.` : `"${T}" bookmarked for a quiet moment.`;
    nick = `The Unread ${nickTopic(d.title, 2)}`;
  } else {
    charge("Unexplained Presence", `"${T}" on ${host(d.url) || site}, idle for ${dur}`, h > 48 ? "high" : h > 6 ? "medium" : "low");
    plea(d.snippet ? `The page says: "${d.snippet.slice(0, 60)}…"` : `You opened "${T}" for a reason`, "fair");
    if (h > 48) { verdict = "burn"; reason = `No visit to "${T}" in ${dur}. Case closed.`; }
    else if (h > 6) { verdict = "exile"; reason = `"${T}" saved to bookmarks; the tab is released.`; }
    else { verdict = "pardon"; reason = `Visited ${age}. Still in active use.`; }
    nick = `The ${nickTopic(d.title, 3)} Mystery`;
  }
  if (d.idleText && h >= 1 && cat !== "empty") wit("memory", "Last visited", d.idleText);
  return { C, P, W, verdict, reason, days, nick };
}

export function prosecute(defendants, note) {
  const out = [];
  const ids = defendants.map((_, i) => `t${i + 1}`);
  const burns = defendants.filter((d) => trialFor(d).verdict === "burn").length;
  out.push(`root = Docket([${ids.join(", ")}], ${q(note || `${defendants.length} tabs stand accused. ${burns} are headed for the fire.`)})`);
  defendants.forEach((d, i) => {
    const t = ids[i];
    const r = trialFor(d);
    out.push(`${t} = Trial(${d.id}, ${q(r.nick)}, ${t}c, ${t}d, ${t}w, ${t}s)`);
    out.push(`${t}c = [${r.C.join(", ")}]`);
    out.push(`${t}d = [${r.P.join(", ")}]`);
    out.push(`${t}w = [${r.W.join(", ")}]`);
    out.push(`${t}s = Sentence(${q(r.verdict)}, ${q(r.reason)}${r.days ? `, ${r.days}` : ""})`);
  });
  return out.join("\n") + "\n";
}

// Scripted trial for the sample docket. Contains two deliberately false witnesses so the demo shows
// the Clerk striking hallucinated testimony from the record.
export const DEMO_SCRIPT = `root = Docket([t1, t2, t3, t4, t5, t6, t7, t8, t9], "Nine tabs. One judge. Zero mercy.")
t1 = Trial(311, "Attack of the Clone", t1c, t1d, t1w, t1s)
t1c = [Charge("Identity Theft", "Pixel-perfect copy of tab #287", "high"), Charge("Loitering", "Nine days in the same spot", "medium")]
t1d = [Plea("Opened it again because the first one 'felt far away'", "weak")]
t1w = [Witness("duplicate", "The original", "287"), Witness("memory", "Last visited", "9 days ago")]
t1s = Sentence("burn", "There can be only one.")
t2 = Trial(287, "The Original Div", t2c, t2d, t2w, t2s)
t2c = [Charge("Unfinished Business", "Still can't center that div", "low")]
t2d = [Plea("It is the original. Respect your elders.", "fair")]
t2w = [Witness("memory", "Last visited", "2 days ago")]
t2s = Sentence("exile", "Bookmarked for the next CSS crisis.")
t3 = Trial(102, "The Byzantine Rabbit Hole", t3c, t3d, t3w, t3s)
t3c = [Charge("False Promises", "'I'll read it tonight' - 23 nights ago", "high")]
t3d = [Plea("History is important, your honour", "fair")]
t3w = [Witness("progress", "Read so far", "4%"), Witness("audio", "Playing", "Gregorian chants")]
t3s = Sentence("exile", "Saved to bookmarks. Rome wasn't read in a day.")
t4 = Trial(140, "The Void", t4c, t4d, t4w, t4s)
t4c = [Charge("Loitering", "A blank new tab, open for 6 days", "medium")]
t4d = [Plea("Was about to google something important", "weak")]
t4w = [Witness("memory", "Last visited", "6 days ago")]
t4s = Sentence("burn", "Nothing to save. Nothing lost.")
t5 = Trial(219, "The Headphone Temptation", t5c, t5d, t5w, t5s)
t5c = [Charge("Window Shopping", "Four days of staring, zero checkout", "medium")]
t5d = [Plea("55% off. You said you'd buy it after the salary came.", "fair")]
t5w = [Witness("price", "Deal price", "₹1,799"), Witness("price", "Was", "₹999")]
t5s = Sentence("probation", "Buy it or let it go. Three days.", 3)
t6 = Trial(256, "The Lofi Loiterer", t6c, t6d, t6w, t6s)
t6c = [Charge("Disturbing the Peace", "Beats playing in a tab you forgot exists", "medium")]
t6d = [Plea("It helps you focus. Allegedly.", "fair")]
t6w = [Witness("audio", "Currently playing", "Yes"), Witness("memory", "Last visited", "2 days ago")]
t6s = Sentence("burn", "The lofi girl will survive without you.")
t7 = Trial(198, "The Razorpay Dream", t7c, t7d, t7w, t7s)
t7c = [Charge("Procrastination", "Applications close in days. Resume: untouched.", "high")]
t7d = [Plea("This could change your career", "strong")]
t7w = [Witness("deadline", "Applications close", "2026-12-14")]
t7s = Sentence("pardon", "Pinned. Apply tonight.")
t8 = Trial(330, "The Rusty Promise", t8c, t8d, t8w, t8s)
t8c = [Charge("False Promises", "An 8-minute read, abandoned 12 days ago", "medium")]
t8d = [Plea("Tip #7 might change everything", "weak")]
t8w = [Witness("progress", "Read so far", "38%")]
t8s = Sentence("exile", "Saved. Finish it on the metro.")
t9 = Trial(177, "The Assignment", t9c, t9d, t9w, t9s)
t9c = [Charge("Workaholism", "Edited 25 minutes ago", "low")]
t9d = [Plea("Due tomorrow. Literally on fire.", "strong")]
t9w = [Witness("note", "Status", "Actively being written")]
t9s = Sentence("pardon", "Essential personnel. Get back to work.")
`;
