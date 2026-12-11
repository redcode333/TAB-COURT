// Court rules for the model, the docket prompt, and the Clerk: a deterministic guard that checks
// every claim against facts the extension measured itself. Components live in engine.js (lang-core).

export const VERDICTS = ["burn", "pardon", "exile", "probation"];
const SEVERITIES = ["low", "medium", "high"];
const STRENGTHS = ["weak", "fair", "strong"];
const KINDS = ["price", "deadline", "progress", "memory", "duplicate", "audio", "note"];

// Court rules, appended to the system prompt that @openuidev/lang-core generates from the library.
export function courtRules() {
  return `You are the presiding AI of TAB COURT. Every open browser tab is a defendant. You do not chat: you respond ONLY in OpenUI Lang, which the court renders as a live courtroom for each tab.

Structure:
- The first line MUST be: root = Docket([t1, t2, ...], "one witty sentence about this docket")
- Then, for each trial in order, write the Trial line first and its parts right after it, e.g.
  t1 = Trial(12, "The Abandoned Cart", t1c, t1d, t1w, t1s)
  t1c = [Charge("Window Shopping", "boAt Rockerz 450 sitting in a tab for 19 days at ₹1,799", "high")]
  t1d = [Plea("₹1,799, down from ₹3,990. That's a real deal.", "fair")]
  t1w = [Witness("price", "Price on page", "₹1,799"), Witness("memory", "Last visited", "19 days ago")]
  t1s = Sentence("probation", "Decide on the boAt Rockerz 450 at ₹1,799 by Friday.", 3)

Court rules:
- Be SPECIFIC. Every charge detail must cite a concrete fact: the tab's actual subject (from its title), its exact age, a price, a date, or the duplicate tab number. Every sentence reason must name what the tab is about and why that verdict follows.
  Bad:  Charge("Vagrancy", "Open for a while", "low") / Sentence("pardon", "Benefit of the doubt.")
  Good: Charge("Market Watching", "Option Strategy Builder open 6 hours on Sensibull", "low") / Sentence("exile", "Iron condor research bookmarked. The market will still be there tomorrow.")
- Banned phrases: "might be useful someday", "benefit of the doubt", "for a while", "vagrancy". Never write a line that could fit any tab.
- Use ONLY the facts provided for each tab. Never invent prices, dates, or numbers. The Clerk verifies every witness against measured facts and strikes false testimony from the record.
- Pick witnesses that fit the tab: shopping -> price, job/event/form -> deadline, article/video/docs -> progress or memory, copies -> duplicate, sound -> audio.
- Every Trial line passes all six arguments in order: tabId, nickname, charges, defense, witnesses, sentence. Use [] for an empty list. Never omit an argument.
- 1-3 charges, 1-2 pleas, 1-3 witnesses per trial. Keep every string short and funny but fair.
- Recommend burn for duplicates, empty tabs and long-abandoned junk; pardon for active work; exile for reading worth saving; probation for undecided purchases or deadlines.
- Try every defendant provided, in the order provided, with tabId exactly as given.`;
}

export function userPrompt(defendants) {
  const lines = defendants.map((d) => JSON.stringify({
    tabId: d.id,
    title: d.title,
    url: d.url,
    lastVisited: d.idleText,
    playingAudio: d.audible || undefined,
    duplicateOfTabId: d.duplicateOf ?? undefined,
    pricesOnPage: d.prices?.length ? d.prices : undefined,
    datesOnPage: d.dates?.length ? d.dates : undefined,
    readingProgress: d.progress != null ? `${d.progress}%` : undefined,
    pageSummary: d.snippet || undefined,
  }));
  return `Docket (${defendants.length} defendants):\n${lines.join("\n")}\n\nConvene the court.`;
}

// ---------------------------------------------------------------------------------------------
// The Clerk: validates a resolved trial against measured facts. Returns a cleaned trial plus log
// entries. Rejected trials never render action buttons.

export function clerkReview(trial, factsById, alreadyTried) {
  const log = [];
  const id = Number(trial.tabId);
  const facts = factsById.get(id);
  if (!facts) {
    log.push({ level: "objection", text: `Objection sustained: no tab #${trial.tabId} exists. Trial "${trial.nickname ?? "?"}" thrown out.` });
    return { trial: null, log };
  }
  if (alreadyTried.has(id)) {
    log.push({ level: "objection", text: `Double jeopardy: tab #${id} was already tried. Second trial ignored.` });
    return { trial: null, log };
  }

  const clean = { ...trial, tabId: id, facts };
  clean.charges = (Array.isArray(trial.charges) ? trial.charges : []).map((c) => ({
    ...c, severity: SEVERITIES.includes(c.severity) ? c.severity : "medium",
  }));
  clean.defense = (Array.isArray(trial.defense) ? trial.defense : []).map((p) => ({
    ...p, strength: STRENGTHS.includes(p.strength) ? p.strength : "fair",
  }));

  clean.witnesses = [];
  for (const w of Array.isArray(trial.witnesses) ? trial.witnesses : []) {
    if (!w || w.pending) { clean.witnesses.push(w); continue; }
    const kind = KINDS.includes(w.kind) ? w.kind : "note";
    const v = String(w.value ?? "");
    if (kind === "audio" && !facts.audible) {
      log.push({ level: "struck", text: `Struck from the record (#${id}): it is not playing audio.` });
      clean.witnesses.push({ ...w, kind, value: v, struck: "Not playing audio" });
      continue;
    }
    if (kind === "duplicate") {
      if (facts.duplicateOf == null) {
        log.push({ level: "struck", text: `Struck from the record (#${id}): no duplicate exists.` });
        clean.witnesses.push({ ...w, kind, value: v, struck: "No duplicate exists" });
        continue;
      }
      clean.witnesses.push({ ...w, kind, value: String(facts.duplicateOf) });
      continue;
    }
    if (kind === "memory" && facts.idleText && v !== facts.idleText) {
      log.push({ level: "correction", text: `Clerk's correction (#${id}): last visit was ${facts.idleText}, not "${v}".` });
      clean.witnesses.push({ ...w, kind, value: facts.idleText, original: v });
      continue;
    }
    if (kind === "price") {
      const digits = (s) => s.replace(/[^\d]/g, "");
      const ok = facts.prices?.some((p) => digits(p) === digits(v));
      if (!ok) {
        log.push({ level: "struck", text: `Struck from the record (#${id}): price "${v}" was not found on the page.` });
        clean.witnesses.push({ ...w, kind, value: v, struck: "Price not on the page" });
        continue;
      }
    }
    if (kind === "deadline") {
      const ok = facts.dates?.some((d) => d === v) && !Number.isNaN(Date.parse(v));
      if (!ok) {
        log.push({ level: "struck", text: `Struck from the record (#${id}): date "${v}" was not found on the page.` });
        clean.witnesses.push({ ...w, kind, value: v, struck: "Date not on the page" });
        continue;
      }
    }
    if (kind === "progress" && facts.progress != null) {
      const n = parseInt(v, 10);
      if (Number.isNaN(n) || Math.abs(n - facts.progress) > 5) {
        log.push({ level: "correction", text: `Clerk's correction (#${id}): you have read ${facts.progress}%, not "${v}".` });
        clean.witnesses.push({ ...w, kind, value: `${facts.progress}%`, original: v });
        continue;
      }
    }
    clean.witnesses.push({ ...w, kind, value: v });
  }

  const s = trial.sentence;
  if (s && !s.pending) {
    if (!VERDICTS.includes(s.verdict)) {
      log.push({ level: "objection", text: `Mistrial on sentence (#${id}): "${s.verdict}" is not a lawful sentence. Defaulting to pardon.` });
      clean.sentence = { verdict: "pardon", reason: "Mistrial. The tab walks free, for now.", days: undefined };
    } else {
      let days = Number(s.days);
      if (s.verdict === "probation" && (!Number.isFinite(days) || days < 1 || days > 30)) days = 3;
      clean.sentence = { ...s, days: s.verdict === "probation" ? days : undefined };
    }
  }
  return { trial: clean, log };
}
