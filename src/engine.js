// The court's OpenUI engine. @openuidev/lang-core defines the components, generates the system
// prompt from them, and parses the model's streamed OpenUI Lang into an element tree.
import { defineComponent, createLibrary, createParser, createStreamingParser, generateSystemPrompt } from "@openuidev/lang-core";
import { z } from "zod";
import { courtRules } from "./library.js";

export const ENGINE_NAME = "@openuidev/lang-core";

const Charge = defineComponent({
  name: "Charge",
  description: "An accusation against the tab. detail must cite a concrete fact.",
  props: z.object({ name: z.string(), detail: z.string(), severity: z.enum(["low", "medium", "high"]) }),
  component: null,
});
const Plea = defineComponent({
  name: "Plea",
  description: "The tab's defence: why it deserves to live.",
  props: z.object({ argument: z.string(), strength: z.enum(["weak", "fair", "strong"]) }),
  component: null,
});
const Witness = defineComponent({
  name: "Witness",
  description: "Evidence. price: amount seen on the page. deadline: ISO date found on the page. progress: e.g. \"12%\". memory: time since last visit. duplicate: tabId of the copy. audio: only if playing sound.",
  props: z.object({
    kind: z.enum(["price", "deadline", "progress", "memory", "duplicate", "audio", "note"]),
    label: z.string(), value: z.string(), note: z.string().optional(),
  }),
  component: null,
});
const Sentence = defineComponent({
  name: "Sentence",
  description: "Recommended sentence. burn = close forever, pardon = keep and pin, exile = bookmark and close, probation = close and remind in `days` days.",
  props: z.object({ verdict: z.enum(["burn", "pardon", "exile", "probation"]), reason: z.string(), days: z.number().optional() }),
  component: null,
});
const Trial = defineComponent({
  name: "Trial",
  description: "A courtroom for one tab. nickname is a short funny case name (max 5 words).",
  props: z.object({
    tabId: z.number(), nickname: z.string(),
    // nullish: lang-core drops a component whose *required* prop is an unresolved reference. Making
    // these optional lets a not-yet-streamed child arrive as null, which toProps() shows as pending.
    charges: z.array(Charge.ref).nullish(), defense: z.array(Plea.ref).nullish(),
    witnesses: z.array(Witness.ref).nullish(), sentence: Sentence.ref.nullish(),
  }),
  component: null,
});
const Docket = defineComponent({
  name: "Docket",
  description: "Root. One Trial per defendant tab, in the order given.",
  props: z.object({ trials: z.array(Trial.ref), note: z.string().optional() }),
  component: null,
});

export const library = createLibrary({ components: [Docket, Trial, Charge, Plea, Witness, Sentence], root: "Docket" });
const schema = library.toJSONSchema();

// generateSystemPrompt takes a LibrarySpec (library.toSpec(): component signatures and descriptions),
// not the Library object itself. Passing the object renders every signature as "undefined".
export function buildSystemPrompt() {
  const official = generateSystemPrompt({ library: library.toSpec(), promptOptions: { preamble: "" } });
  return `${official}\n\n${courtRules()}`;
}

// lang-core ElementNode { type: "element", statementId, typeName, props, partial } -> the plain
// props objects the court renders. Unresolved (not yet streamed) references arrive as null.
function toProps(node) {
  if (Array.isArray(node)) return node.map(toProps);
  if (node === null || node === undefined) return { pending: true };
  if (typeof node !== "object") return node;
  if (node.type === "element") {
    const out = { __c: node.typeName };
    if (node.statementId) out.__ref = node.statementId;
    if (node.partial) out.__partial = true;
    for (const [k, v] of Object.entries(node.props || {})) out[k] = toProps(v);
    return out;
  }
  return node;
}

// Only OpenUI Lang statements reach the parser. Local models sometimes wrap output in markdown
// fences, add a chatty first line, or wrap one long call across several lines. Fences and prose are
// dropped; a wrapped statement is held until its brackets balance outside strings, then committed whole.
const isStatement = (line) => /^[A-Za-z_$][\w$]*\s*=/.test(line.trim());

function depth(text) {
  let d = 0, q = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === "\\") i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === "(" || c === "[" || c === "{") d++;
    else if (c === ")" || c === "]" || c === "}") d--;
  }
  return { d, open: q !== null };
}

export function createEngine() {
  const streaming = createStreamingParser(schema, "Docket");
  const oneShot = createParser(schema, "Docket");
  let source = "", buffer = "", clean = "", held = "";
  let meta = { errors: [] };
  const raw = new Map();
  const dropped = [];

  const commit = (stmt) => {
    clean += stmt + "\n";
    raw.set(/^([A-Za-z_$][\w$]*)/.exec(stmt)[1], stmt);
  };
  const commitLines = () => {
    let i;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, i).trim();
      buffer = buffer.slice(i + 1);
      if (!line) continue;
      if (held) {
        held += " " + line;
        const b = depth(held);
        if (b.d <= 0 && !b.open) { commit(held); held = ""; }
        continue;
      }
      if (!isStatement(line)) { if (!line.startsWith("```")) dropped.push(line); continue; }
      const b = depth(line);
      if (b.d > 0 || b.open) held = line; else commit(line);
    }
  };
  const partialLine = () => {
    const tail = (held ? held + " " : "") + buffer.trim();
    return isStatement(tail) ? tail : "";
  };

  return {
    feed(chunk) {
      source += chunk; buffer += chunk;
      commitLines();
      streaming.set(clean + partialLine(), false);
    },
    end() {
      if (buffer.trim()) { buffer += "\n"; commitLines(); }
      if (held) { commit(held); held = ""; }
      streaming.set(clean, true);
    },
    get source() { return source; },
    get buffer() { return buffer; },
    get errors() {
      return [
        ...dropped.map((l) => `Not OpenUI Lang, ignored: ${l}`),
        ...(meta.errors || []).map((e) => `${e.code} in ${e.component}${e.path ? ` (${e.path})` : ""}: ${e.message}`),
      ];
    },
    get count() { return raw.size; },
    get raw() { return raw; },
    // committed: completed lines only (what the Clerk judges); shown: includes the line still streaming
    roots() {
      const shown = streaming.getResult();
      const committed = clean ? oneShot.parse(clean) : { root: null, meta: {} };
      meta = committed.meta || meta;
      return {
        committed: committed.root ? toProps(committed.root) : null,
        shown: shown.root ? toProps(shown.root) : null,
      };
    },
  };
}
