<div align="center">

<img src="assets/logo.png" alt="Tab Court logo" width="150" />

# TAB COURT

### Every tab gets a trial. You're the judge. The guilty burn.

A Chrome extension where every open tab stands trial in a courtroom the AI builds live, in **OpenUI Lang**.

[![OpenUI](https://img.shields.io/badge/built%20with-OpenUI-ff6a1a?style=flat-square)](https://www.openui.com/)
[![Burn The Chat](https://img.shields.io/badge/%23BurnTheChat-Application-c8321e?style=flat-square)](https://www.burnthechat.com/)
[![Chrome MV3](https://img.shields.io/badge/Chrome-Manifest%20V3-4a7bb0?style=flat-square)](#install-in-one-minute)
[![Ollama](https://img.shields.io/badge/runs%20offline-Ollama-5f8a5a?style=flat-square)](#run-it-fully-offline-with-ollama)
[![License: MIT](https://img.shields.io/badge/license-MIT-d9a53a?style=flat-square)](LICENSE)

### ▶ [Try it now in your browser](https://redcode333.github.io/TAB-COURT/?play), one click, nothing to install

[What it does](#what-it-does) · [Install](#install-in-one-minute) · [AI setup](#choose-who-presides) · [Ollama](#run-it-fully-offline-with-ollama) · [How OpenUI powers it](#how-openui-powers-it) · [Troubleshooting](#troubleshooting)

<img src="docs/lobby.jpg" alt="The 3D courtroom lobby" width="100%" />

</div>

---

## The problem

You have 87 tabs open. You'll "read them later." You won't.

Tab managers hand you another list to sort, and nobody wants to sort lists. Tab Court makes cleaning up your tabs feel like a verdict instead of a chore.

## What it does

Click the 🔥 icon and the court convenes. Every open tab becomes a defendant, and the AI streams a courtroom for each one:

| Part | Example |
|---|---|
| ⚖️ **Charges** | *Identity Theft*: same page as tab #287, "How to center a div" is open twice |
| 🛡️ **Defence** | "₹1,799, down from ₹3,990. That's a real deal." |
| 👁️ **Witnesses** | A price tag, a live deadline countdown, a reading-progress bar, or an equalizer for the tab playing music somewhere, whichever fits that tab |
| 🔨 **Sentence** | A recommended verdict with a specific reason, plus four gavels |

The gavels **actually act on your browser**:

| Gavel | What happens |
|---|---|
| 🔥 **Burn** | The tab closes and its case file burns into embers |
| 📌 **Pardon** | The tab is pinned |
| 📚 **Exile** | Saved to a "Tab Court · Exile" bookmark folder, then closed |
| ⏳ **Probation** | Closed now; a notification brings it back in N days |

Closed tabs go to **the Graveyard**, where you can file an **appeal** to reopen any of them. **Mass sentencing** carries out every recommendation in one click. Nothing ever closes until you bang a gavel, and pinned tabs are never put on trial.

<div align="center">
<img src="docs/sentencing.jpg" alt="Sentencing and the graveyard" width="100%" />
</div>

### The Clerk: the AI can't lie to this court

The model never gets the last word on facts. The extension measures facts itself (when you last visited, whether the tab is playing audio, exact duplicates, prices and dates actually on the page, how far you've scrolled), and **the Clerk** checks every witness against them:

- A price that isn't on the page is **STRUCK** from the record, with a stamp
- "Playing audio" on a silent tab is **STRUCK**
- A wrong "last visited" gets a **Clerk's correction**, with the false testimony crossed out
- An unknown tab or a second trial of the same tab is thrown out (no double jeopardy)
- An unlawful sentence is a **mistrial** and defaults to pardon

The sample trial has three planted false testimonies, so you can watch the Clerk catch them live.

<div align="center">
<img src="docs/clerk-struck.jpg" alt="The Clerk striking false testimony" width="100%" />
</div>

### See the OpenUI behind every courtroom

Click **⟨/⟩** on any case file and it flips over in 3D to show the exact OpenUI Lang statements that built it. While a trial streams, a ticker shows the line the model is writing right now, and the **Court record** panel shows the whole stream next to the Clerk's log.

<div align="center">
<img src="docs/flip.jpg" alt="A case file flipped to show its OpenUI Lang" width="100%" />
</div>

---

## Try it in one click

**[redcode333.github.io/TAB-COURT](https://redcode333.github.io/TAB-COURT/?play)** opens the real courtroom in any browser and starts a sample trial straight away: nine fake tabs, three planted lies for the Clerk to catch, every gavel working. Nothing to install, no key.

## Install in one minute

To put **your own** tabs on trial, add the extension. No Node, no build:

1. Download **[tab-court-extension.zip](https://github.com/redcode333/TAB-COURT/releases/latest/download/tab-court-extension.zip)** and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the unzipped folder. Pin Tab Court from the 🧩 menu.

**Then it's one click forever:** click the 🔥 icon (or press **Alt+Shift+T**) and court is already in session with every open tab on trial. No key needed: the offline prosecutor presides until you add an AI.

## Build from source

**You need:** Google Chrome (or any Chromium browser) and [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/redcode333/TAB-COURT.git
cd TAB-COURT
npm install        # installs @openuidev/lang-core, zod and esbuild
npm run build      # bundles the extension into dist/
npm test           # optional: runs the sample trial through lang-core and the Clerk
```

Then load it into Chrome:

1. Open `chrome://extensions` (type it into the address bar).
2. Turn on **Developer mode** (toggle, top right).
3. Click **Load unpacked** and select the **`dist`** folder inside `TAB-COURT`.
4. Click the puzzle icon 🧩 in the toolbar and pin **Tab Court**.
5. Click the 🔥 icon (or Alt+Shift+T). The courtroom opens and the trial starts.

`npm run build` also writes `dist-web/`, the same courtroom as a web page. Every push to `main` deploys it to GitHub Pages and attaches a fresh `tab-court-extension.zip` to the latest release ([`.github/workflows/ship.yml`](.github/workflows/ship.yml)).

**Updating:** after `git pull`, run `npm run build` again and click ↻ on Tab Court in `chrome://extensions`.

---

## Choose who presides

Click ⚙ in the courtroom. Tab Court works in three modes:

| Mode | Setup | Best for |
|---|---|---|
| **Offline prosecutor** | Nothing. Leave the API key empty | Trying it instantly; fully private |
| **Cloud AI** | Pick a provider and paste a key | The wittiest, most detailed trials |
| **Local AI (Ollama)** | See below | Private AI trials, no internet |

The offline prosecutor writes real OpenUI Lang from measured facts using rules. It recognises AI chats, social media, job posts, hackathons and events, trading tools, shopping, travel, courses, docs, video, work, reading and duplicates. It goes through the same parser, renderer and Clerk as the AI.

**Cloud providers:** any OpenAI-compatible endpoint works. Presets: OpenAI, Google Gemini (free keys at [aistudio.google.com](https://aistudio.google.com/app/apikey)), Anthropic Claude, Groq, OpenRouter, or a custom endpoint such as OpenUI Gateway. Your key is stored only in your browser and sent only to the provider you choose.

## Run it fully offline with Ollama

1. Install [Ollama](https://ollama.com) and pull a small model:
   ```bash
   ollama pull qwen2.5:3b
   ```
   On a machine with plenty of memory, `qwen2.5:7b` or `llama3.1:8b` give richer trials.
2. Allow the extension to call Ollama (Ollama blocks browser extensions by default):
   - **Windows (PowerShell):** `setx OLLAMA_ORIGINS "chrome-extension://*"`, then quit Ollama from the system tray and start it again
   - **macOS:** `launchctl setenv OLLAMA_ORIGINS "chrome-extension://*"`, then restart the Ollama app
   - **Linux:** add `Environment="OLLAMA_ORIGINS=chrome-extension://*"` to the Ollama systemd service and restart it
3. In ⚙, choose **Ollama (local)**, set the model you pulled, and leave the key empty.

With a local model the court tries the **5 most suspicious tabs** per session and caps generation length, so it stays fast and light on memory. If a model wraps a statement across lines, adds markdown fences or chats before answering, Tab Court keeps the statement together and ignores the rest instead of failing.

---

## How OpenUI powers it

OpenUI is the whole pipeline, not decoration. Everything lives in [`src/engine.js`](src/engine.js):

```
tabs ─► measured facts ─► prompt ─► model streams OpenUI Lang ─► lang-core parser ─► courtroom
                                    (generated by lang-core)                             │
                          the Clerk ◄── facts ────────────────────────────────── checks every witness
```

- **Components:** each court element is an OpenUI component defined with `defineComponent({ name, props: z.object(...), description })`. They're combined into one library with `createLibrary({ components, root: "Docket" })`.
- **System prompt:** generated by OpenUI's `generateSystemPrompt({ library })`, with the court rules added on top.
- **Streaming:** `createStreamingParser(library.toJSONSchema(), "Docket")` turns the stream into an element tree on every chunk. References that haven't streamed yet come back as `null`, and the court shows them as "Summoning defendant…" placeholders.
- **The Clerk judges only finished statements:** a one-shot `createParser` over the completed statements feeds it, so nothing gets struck mid-token.
- **Flip to source:** each card finds its statements through the element's `statementId`.

### The court's vocabulary

```
root = Docket([t1, t2], "Nine tabs. One judge. Zero mercy.")
t1 = Trial(311, "Attack of the Clone", t1c, t1d, t1w, t1s)
t1c = [Charge("Identity Theft", "Same page as tab #287", "high")]
t1d = [Plea("Opened it again because the first one 'felt far away'", "weak")]
t1w = [Witness("duplicate", "The original", "287"), Witness("memory", "Last visited", "9 days ago")]
t1s = Sentence("burn", "Tab #287 already holds this page. One copy is enough.")
```

| Component | Props |
|---|---|
| `Docket` | `trials: Trial[]`, `note?` (root) |
| `Trial` | `tabId`, `nickname`, `charges`, `defense`, `witnesses`, `sentence` |
| `Charge` | `name`, `detail`, `severity: low \| medium \| high` |
| `Plea` | `argument`, `strength: weak \| fair \| strong` |
| `Witness` | `kind: price \| deadline \| progress \| memory \| duplicate \| audio \| note`, `label`, `value`, `note?` |
| `Sentence` | `verdict: burn \| pardon \| exile \| probation`, `reason`, `days?` |

---

## Project structure

```
TAB-COURT/
├── extension/            Static extension files: MV3 manifest, court.html, court.css, icons
├── src/
│   ├── engine.js         OpenUI engine: lang-core components, generated prompt, streaming parser
│   ├── court.js          Renderer, 3D lobby, flip cards, sentencing, graveyard, appeals
│   ├── library.js        Court rules, docket prompt, and the Clerk
│   ├── evidence.js       Measures tab facts: idle time, duplicates, audio, prices, dates, progress
│   ├── prosecutor.js     Offline rule-based prosecutor + the scripted sample trial
│   ├── llm.js            Streaming client for any OpenAI-compatible endpoint (incl. Ollama)
│   ├── embers.js         The burn effect
│   └── background.js     Opens the court; probation reminders
├── tests/engine.test.mjs Sample trial through lang-core + the Clerk (npm test)
├── build.mjs             esbuild: bundles everything into dist/
├── assets/               Logo and banner
└── docs/                 Screenshots
```

## Privacy

- Tab facts are read locally. With the offline prosecutor or Ollama, nothing leaves your machine.
- With a cloud provider, only each tab's title, URL, measured facts and a short page summary are sent, and only to the provider you chose.
- API keys stay in `chrome.storage.local` on your device.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Manifest file is missing or unreadable" | Select the **`dist`** folder, not the repo root. Run `npm run build` first. |
| Blank courtroom page | Rebuild with `npm run build`, then click ↻ on the extension. |
| "Ollama blocked the extension" | Set `OLLAMA_ORIGINS` as shown above and fully restart Ollama. |
| "Can't reach Ollama" | Open the Ollama app, or run `ollama serve`. |
| "Ollama doesn't have the model" | Run `ollama pull <model>` with the name set in ⚙. |
| Local trials are slow | Use `qwen2.5:3b`, close heavy apps, or switch to a cloud provider. |
| A tab can't be read | Chrome blocks extensions on `chrome://` pages and the Web Store. Those tabs are tried on title and URL alone. |

## Built for Burn The Chat

Tab Court is an entry in the **Application (Slow Burn)** track of [Burn The Chat](https://www.burnthechat.com/), the OpenUI buildathon.

- **Originality:** tabs as defendants, a generated courtroom per tab, and a Clerk that strikes AI lies with a stamp
- **Real demo:** it acts on your real browser (close, pin, bookmark, remind, reopen), and works offline with no key
- **Audience reaction:** everyone has too many tabs, and watching them get charged with *Identity Theft* and burned into embers lands

## License

[MIT](LICENSE)
