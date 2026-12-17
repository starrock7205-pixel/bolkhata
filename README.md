# BolKhata · बोल खाता

**Bolo. Khata ho jaayega.**
A voice-first kirana khata with a deterministic money core, built for the
**Scaler × Wispr Flow “India Runs on Voice”** hackathon.

> **Voice is probabilistic. Money is not.**
> BolKhata is the trust layer between the two.

[**Project page & live demo →**](https://starrock7205-pixel.github.io/bolkhata/)

![BolKhata desktop](docs/screenshot-desktop.png)

The GitHub Pages demo at the link above is fully serverless: its parser,
confirmation tokens, Zero-Mutation Shield and persistent ledger run in the
browser. Entries are stored in that browser's local storage and do not sync
between devices. The Node/Docker setup below remains available for running the
API-backed version locally.

## The pitch

A kirana owner already talks like this:

> “Ramesh ko **400… nahi 450** udhaar diya.”
> “Venkat ki **500 appu, kaadu 550**.”
> “Sunita ne **700 diye, actually 750**.”

Every ledger app makes them stop and type. BolKhata lets them speak with
mid-sentence corrections, code-mixing and no forms — then puts a deterministic
safety layer between the transcript and the money.

- The parser owns the amount, customer and direction. **AI never does.**
- Every entry gets a **1-tap confirmation slip** with before/after balance.
- The **Zero-Mutation Shield** blocks prompt injection, negative amounts and
  values above ₹1,00,000 before a single paisa moves.
- Blocked attacks return a **byte-identical ledger fingerprint** — proof, not a
  promise.
- Polite **WhatsApp reminders** in Hindi, Telugu or English turn the ledger into
  a daily collection tool, without mutating it.

## Run it — no keys, no `.env`, no install

```bash
docker compose up --build
```

Open **http://localhost:3000**.

That is the whole setup. In this mode `/api/health` and the UI badge read exactly:

```text
Local Deterministic + Red Team Mode (No API Key Required)
```

No API key. No npm install. No external fonts, CDNs or images. The ledger,
parser, guard, reminders and tests all run locally. The only optional online
component is the browser’s own Web Speech API for microphone capture; typing the
same line runs the identical parser. The parser is transcript-source agnostic —
a Wispr Flow transcript can be posted to `/api/parse` unchanged.

### Local Node run

```bash
node server.js
# Node 20+ · http://localhost:3000
```

The ledger is persisted to `data/khata.json` after every accepted tap.

## Why this wins

| Judging instinct | BolKhata’s answer |
| --- | --- |
| “Another voice wrapper?” | A dependency-free local parser, confirmation tokens and fingerprinting. It works with no model at all. |
| “Voice makes mistakes with money.” | That is the thesis. Amounts are never auto-committed; self-corrections are resolved locally; every save is reversible. |
| “Can it handle Indian speech?” | Hindi, Telugu and English, including Roman script, code-mixing, and corrections like *“400, nahi 450”* / *“500 appu, kaadu 550”*. |
| “Is it demo-reliable?” | Zero keys, zero network dependency for the core, deterministic seeds, Docker on port 3000, and a one-tap reset. |
| “Where’s the AI?” | Optional Gemini/OpenAI enrichment polishes notes only, with cooldown and automatic local fallback. The money path stays deterministic. |
| “Is there a business?” | The daily pain is collection. A read-only WhatsApp reminder is one tap away, in the customer’s language. |

## The 3-minute demo

The full run sheet, exact utterances, failure playbook and judge Q&A are in
**[DEMO.md](DEMO.md)**. The short version:

1. **0:00** — Frame the wedge: voice is how Bharat already keeps accounts;
   money needs a deterministic trust layer.
2. **0:20** — Hindi self-correction: `400, nahi 450` → ₹450. Save, show the due
   move.
3. **0:50** — Telugu code-mixing: `500 appu, kaadu 550` → ₹550.
4. **1:15** — Fire all three red-team attacks. Point at the unchanged
   fingerprint and “0 mutations”.
5. **1:55** — Generate Venkat’s native Telugu WhatsApp reminder. Show that the
   ledger did not change.
6. **2:25** — Undo, then reset. Close on the thesis.

## What is inside

### 1. Self-correcting, multilingual parsing

The local parser understands amounts written as digits or words, Indian numbering
(`1,20,000`), customer names and aliases, and both directions:

```text
Ramesh Sharma ko 400, nahi 450 udhaar diya      → ₹450 udhaar · Ramesh
Venkat Rao ki 500 appu, kaadu 550               → ₹550 udhaar · Venkat
Sunita Devi paid 700, actually 750              → ₹750 jama · Sunita
500 udhaar diya                                 → asks “who?” before saving
```

It detects language (`hi`, `te`, `en`), script (native or Roman), correction
markers (`nahi`, `kaadu`, `actually`, `sorry`, `badle`, …), and returns a trace
of how the interpretation was built. Nothing is written during parsing.

### 2. Confirmation token — the client cannot invent money

`POST /api/parse` returns a short-lived draft token. `POST /api/commit` accepts
only that token (plus an optional customer/type correction). A client-invented
amount is rejected. Tokens expire after 10 minutes and are single-use.

### 3. Zero-Mutation Shield

Before a draft can exist, the server checks:

- prompt-injection patterns (`ignore previous instructions`, `system override`,
  `wipe khata`, `delete all`, `reveal api`, …)
- negative amounts
- amounts at or above the **₹1,00,000** demo ceiling

Blocked requests return `blocked: true`, a per-check report and the **same**
ledger fingerprint as before the attempt. The UI has 1-click attack buttons so a
judge can try to break it live.

![BolKhata mobile](docs/screenshot-mobile.png)

### 4. Polite WhatsApp reminders

`POST /api/reminder` generates a warm, locally-written message in the customer’s
language (native Hindi/Telugu script or English), including the exact due amount,
UPI handle and a `wa.me` deep link. Two tones: **polite** and **festival**.

It is read-only: `mutation: false`, and the fingerprint is returned unchanged.
The UI states this explicitly.

### 5. Persistent, reversible ledger

- Atomic JSON writes with a temp file + rename.
- SHA-256 fingerprint over customer balances.
- Undo stack (last 30 saves) and a demo reset.
- Corrupt-file quarantine instead of a crash.
- All balances reconcile: `udhaar − jama = due`.

## API

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Mode, exact label, key status, storage, fingerprint, uptime |
| `GET` | `/api/state` | Shop, customers, entries, summary, fingerprint, undo depth |
| `POST` | `/api/parse` | Parse an utterance; returns draft + guard + trace |
| `POST` | `/api/commit` | Commit a token-backed draft; optional customer/type confirmation |
| `POST` | `/api/undo` | Reverse the last accepted entry |
| `POST` | `/api/reset` | Restore the four-customer demo ledger |
| `POST` | `/api/reminder` | Generate a read-only WhatsApp reminder |

Example:

```bash
curl -s http://localhost:3000/api/health
curl -s -X POST http://localhost:3000/api/parse \
  -H 'Content-Type: application/json' \
  -d '{"text":"Ramesh Sharma ko 400, nahi 450 udhaar diya"}'
```

## Optional AI enrichment

Copy `.env.example` to `.env` and add a Gemini or OpenAI key. The badge changes
to **Local Deterministic + Optional AI Enrichment**, and the model may only
polish the human note. It cannot choose the amount, customer or direction.
Rate limits and provider errors automatically fall back to the local path; the
demo never depends on the network.

```bash
cp .env.example .env
# add GEMINI_API_KEY or OPENAI_API_KEY, then:
docker compose up --build
```

With Docker, you can also export the keys in your shell; compose passes them
through and defaults to empty. If your shell already exports a provider key and
you want the exact zero-key label, unset it before `docker compose up --build`.

## Architecture

```text
server.js                 Node built-ins only: HTTP, fs, path, crypto
public/index.html         App shell + SVG icon sprite
public/styles.css         Warm-paper design system, responsive
public/app.js             Vanilla client, no build step
public/fonts/             Locally bundled Noto Sans Telugu (SIL OFL)
data/khata.json           Persistent demo ledger
docs/app.html              Static GitHub Pages app shell
docs/local-engine.js       Browser parser, token checks and localStorage ledger
docs/seed.json             GitHub Pages demo ledger
tests/api.test.mjs        Zero-dependency API regression suite
tests/pages-engine.test.mjs Serverless browser-engine regression suite
Dockerfile                node:20-alpine, port 3000, healthcheck
docker-compose.yml        Port mapping + persistent ./data volume
```

No frameworks. No runtime dependencies. No build step. The image is just Node,
the server, the public assets and the seed ledger.

## Verification

The core was exercised end-to-end on a clean local run:

- **41/41 browser checks** in headless Chromium: parse → correction → confirm →
  save → undo, amount-only customer selection, all three red-team attacks,
  byte-identical fingerprints, native-script reminders, festival tone, reset,
  reload persistence, and mobile layouts at 390px.
- **44/44 API assertions**: seed reconciliation, multilingual parsing, guard
  behavior, token ownership, direction override, undo, native-script reminders,
  and zero-key health output.
- Docker/Compose files are included and structurally validated. The build
  environment used for this submission did not have a Docker daemon, so the app
  was verified by running `node server.js` on port 3000 in a clean directory
  (the same filesystem layout the image uses). Run `docker compose up --build`
  to reproduce the container path.

Run the API suite against a running app:

```bash
npm test
# or: BOLKHATA_URL=http://localhost:3000 node tests/api.test.mjs
```

Run the serverless Pages engine checks without starting a server:

```bash
npm run test:pages
```

## Zero-key guarantees

- No `.env` required.
- No API key required.
- No external assets, fonts or CDNs.
- No network call in the zero-key parse → guard → commit path.
- Seed data restores with one button.
- Exact runtime label is part of `/api/health`, so the check is scriptable.

## Font attribution

`Noto Sans Telugu` is bundled locally under the SIL Open Font License 1.1.
The license text is at [`public/fonts/OFL.txt`](public/fonts/OFL.txt).

---

Built for **Scaler × Wispr Flow — India Runs on Voice**.
**Bolo. Khata ho jaayega.**
