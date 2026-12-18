# Raat Basera Connect 🏠❄️

**No one should freeze tonight.**

Every winter, people sleeping outdoors across India die of the cold, often on the same nights
that night shelters (*raat baseras*) still have empty beds. The gap is information: passers-by see
someone at risk but don't know whom to tell, and volunteers don't know where to go.

**Raat Basera Connect** closes that gap:

1. **Anyone can report** a person sleeping out in the cold in ~20 seconds, with **no login**, using a photo,
   **their voice in Hindi, English, Tamil or Telugu**, or a few typed words.
2. An **AI triage agent** (Strands Agents + Amazon Bedrock) **blurs faces**, listens to the voice note,
   looks at the photo, checks the **live temperature**, sets **urgency 1–5 with a reason** and picks the
   **nearest shelter that still has free beds**.
3. **Volunteers are alerted**, accept the report on a live map, pick the person up, and
   **scan the shelter's QR code** at the door. The report closes and the bed count updates atomically.
4. Every evening a second **briefing agent** builds **Tonight's Risk Map** from the forecast low,
   last week's report hotspots and shelter capacity, and tells coordinators *where to send how many
   volunteers by when*.
5. A **cold-wave watcher** checks **79 cities in every state and union territory** every 30 minutes and
   switches a city into cold-wave mode when it drops below 6 °C.
6. **Works across India:** pick your city in the navbar (or let GPS pick it). Shelters, risk zones,
   briefings, stats and the volunteer feed are all per city.

> Theme fit (Winter Hacks): *helping people get through winter.* Built for India's cold waves.

---

## Features

| | Feature | AWS |
|---|---|---|
| 📸 | Photo report, compressed on the phone, EXIF/GPS metadata stripped | S3 (presigned POST, size-limited) |
| 🙂➡️🌫️ | **Automatic face blurring**; the raw photo is deleted, volunteers only ever see the blurred copy | **Amazon Rekognition** |
| 🎙️ | **Voice reports in Hindi / English / Tamil / Telugu**, language auto-detected | **Amazon Transcribe** |
| 🤖 | **Triage agent**: reads photo + words + live temperature, urgency 1–5 + reason, best shelter | **Strands Agents + Amazon Bedrock** (Nova Lite, multimodal) |
| 🛟 | Rule-based fallback, so a report is always triaged even if AI is unavailable | Lambda |
| 📣 | Volunteer alerts | **Amazon SNS** |
| 🗺️ | Live volunteer map, accept → picked up → **QR check-in** at shelter (atomic bed count) | DynamoDB transactions, Cognito |
| 🌙 | **Tonight's Risk Map + AI briefing agent** every day at 18:00 IST (or on demand) | **EventBridge Scheduler**, Bedrock |
| ❄️ | Cold-wave mode (city temp ≤ threshold): banner + alert to all volunteers | EventBridge Scheduler |
| 📊 | Live impact counter per city: reported, sheltered, volunteers on the way, free beds | DynamoDB GSI |
| 🇮🇳 | 79 cities, searchable city picker, reports auto-assigned to the nearest city | `backend/shared/cities.json` |
| 🪟 | Glassmorphism UI: frosted navbar, footer and phone tab bar over a moving aurora with snowfall | React + CSS `backdrop-filter` |
| 🗣️ | **13 languages** (English, Hindi, Bengali, Marathi, Telugu, Tamil, Gujarati, Urdu with right-to-left, Kannada, Odia, Malayalam, Punjabi, Assamese); voice notes transcribed in 11 | `frontend/src/locales.js`, Transcribe |
| 🔤 | Type: **Anek** (Ek Type, one design across 10 Indian scripts) for headings, **Atkinson Hyperlegible** (Braille Institute, for low vision) and **Noto Sans** for body. Self-hosted: no third-party requests, only the chosen script downloads | `@fontsource/*` |
| 🎨 | Palette: Midnight Neon night (#0F172A, cyan #22D3EE for cold, violet #7C3AED for AI only) with amber #F59E0B for every action | `styles.css` |
| 🔭 | Ops dashboard + alarm when the triage agent fails | **CloudWatch**, X-Ray tracing |
| 🧱 | Whole backend is infrastructure-as-code, one command to deploy | **AWS SAM** |
| 🌐 | Mobile-first web app, Hindi/English UI | **AWS Amplify Hosting** |

---

## Architecture

```mermaid
flowchart LR
  subgraph Phone["Reporter's phone (no login)"]
    R[React app on Amplify]
  end
  subgraph Vol["Volunteer app (Cognito login)"]
    V[Live map + QR check-in]
  end

  R -- presigned POST --> S3[(S3 media<br/>private, 7-day expiry)]
  R -- POST /reports --> API[API Gateway HTTP API]
  V -- JWT --> API
  API --> PUB[Lambda: public API]
  API --> VOL[Lambda: volunteer API]
  PUB --> DDB[(DynamoDB<br/>Reports / Shelters / State)]
  VOL --> DDB

  DDB -- Stream: new report --> TRI[Lambda: Triage agent]
  TRI --> REK[Rekognition<br/>face blur]
  TRI --> TR[Transcribe<br/>hi/en/ta/te]
  TRI --> BR[Bedrock via<br/>Strands Agents]
  TRI --> OM[(Open-Meteo<br/>live temperature)]
  TRI --> SNS[SNS alerts]

  EB1[EventBridge 18:00 IST] --> BRF[Lambda: Briefing agent]
  VOL -- run now --> BRF
  BRF --> BR
  BRF --> OM
  BRF --> DDB
  EB2[EventBridge every 30 min] --> CW[Lambda: Cold-wave watcher]
  CW --> SNS
  SNS --> Email[Volunteers]
```

**Report lifecycle:** `open → triaged → accepted → picked_up → at_shelter`

**Why serverless:** demand is spiky (cold nights) and near zero otherwise, so pay-per-request DynamoDB,
Lambda and HTTP API cost almost nothing on quiet days and scale on the worst night.

---

## Repository

```
template.yaml              all infrastructure (SAM)
backend/shared/            Lambda layer: helpers, geo, weather, alerts
backend/api/public.py      no-login API: uploads, reports, tracking, shelters, stats, briefing
backend/api/volunteer.py   Cognito API: feed, accept / picked up / QR check-in, shelter codes
backend/triage/            Agent 1: face blur + transcription + Strands triage agent + fallback
backend/briefing/          Agent 2: tonight's risk scoring + Strands briefing agent
backend/coldwave/          cold-wave watcher
frontend/                  React + Vite + Leaflet web app
scripts/deploy.sh          build, deploy, write frontend/.env, seed data
scripts/seed.py            sample Delhi shelters + risk zones (+ demo history)
scripts/demo.sh            cold-wave on/off, run briefing, tail logs
tests/                     end-to-end backend tests on mocked AWS (moto)
```

---

## Deploy it (about 15 minutes)

### 0. Prerequisites
* AWS account ([new accounts get up to $200 credits](https://aws.amazon.com/free/)). **Set a billing alarm.**
* AWS CLI v2 (`aws configure`), **AWS SAM CLI**, Python 3.12, Node 20+, Docker (optional, for `USE_CONTAINER=1`).
* Region: **ap-south-1 (Mumbai)** by default. Bedrock, Rekognition and Transcribe are all available there.

### 1. Enable the Bedrock model
Bedrock console → *Model access* → enable **Amazon Nova Lite** (it reads images).
The default model id is the APAC cross-region profile `apac.amazon.nova-lite-v1:0`.
If you deploy in `us-east-1`, use `MODEL_ID=us.amazon.nova-lite-v1:0`.

### 2. Deploy the backend
```bash
ALERT_EMAIL=you@example.com ./scripts/deploy.sh
# Windows / Apple Silicon: USE_CONTAINER=1 ALERT_EMAIL=you@example.com ./scripts/deploy.sh
```
This builds and deploys the stack, writes `frontend/.env`, seeds **sample shelters and risk zones
for all 79 cities** (Delhi in detail, plus 40 closed demo reports so its risk map has history), and
runs the first cold-wave check and briefings. **Confirm the SNS email** you receive.

### 3. Run the web app
```bash
cd frontend && npm install && npm run dev
```
No AWS yet? Run the **demo mode** with sample data in your browser: `VITE_DEMO=1 npm run dev`
(Windows: double-click `start-demo.bat`).

### 4. Host the frontend on AWS Amplify
Push the repo to GitHub → Amplify console → *Create new app* → *GitHub* → pick the repo.
Amplify reads `amplify.yml` (app root `frontend`). Add the 5 `VITE_*` variables from
`frontend/.env` under *Environment variables* and deploy. The app uses hash routing, so no
rewrite rules are needed. (Alternative: `npm run build` and *Deploy without Git* by uploading a zip of `frontend/dist`.)

### 5. Try the full flow
1. On your phone open the Amplify URL → **Report someone in the cold** → photo + voice note → Send.
2. On a laptop open **I'm a volunteer** → sign up → watch the report appear with the AI's urgency and reason (~10–40 s).
3. **I'll go → Picked up → Check in at shelter** → scan a code from *Shelter QR codes* (print or show on another screen).
4. The reporter's tracking page turns ✅ and the impact counter and bed count update.
5. `./scripts/demo.sh coldwave-on` shows the cold-wave banner. *Tonight's plan → Run briefing agent now* refreshes the plan.

### Tests
```bash
pip install -r requirements-dev.txt
pytest -q                 # full rescue flow, face blur, Hindi rules, briefing, cold-wave
cfn-lint template.yaml
```

---

## Privacy and safety by design
* Reporters need **no account**; no reporter personal data is stored.
* Photos are re-encoded on the phone (EXIF and GPS removed), **faces are blurred by Rekognition**, and the
  **original is deleted** immediately (and expires after 1 day as a backstop). All media expire after **7 days**;
  reports expire after 30 days (DynamoDB TTL).
* The media bucket is private and encrypted. Volunteers see photos only through **10-minute presigned URLs**.
* The public tracking page shows **progress only**, not location, photo or notes.
* Agents are told never to guess identity, religion or caste, and to describe only what helps a rescue.
* Every screen shows **"call 112"** for unconscious or injured people. This app supports emergency services; it doesn't replace them.
* API throttling, upload size limits, and conditional writes so two volunteers can't take the same report.

## Honest limitations / next steps
* **Shelter data is sample data.** Next: live capacity from city shelter boards (e.g. DUSIB) or shelter staff updating beds in-app.
* Alerts are email (SNS). SMS in India needs DLT registration. Next: WhatsApp / SMS once registered.
* Translations are machine-assisted: each language should be reviewed by a native speaker before real use.
  The volunteer dashboard is English-only for now.
* Anyone can sign up as a volunteer in this demo. Next: Cognito groups with NGO approval.
* Next: Telegram/WhatsApp reporting, offline queueing, more Indian languages, real shelter data per city.

---

## Credits and licences
* Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL), map library [Leaflet](https://leafletjs.com) (BSD-2).
* Weather and forecasts by [Open-Meteo.com](https://open-meteo.com) (CC BY 4.0).
* Fonts (SIL Open Font License): Anek by Ek Type, Atkinson Hyperlegible by the Braille Institute, Noto by Google.
* Libraries: React, Vite, react-leaflet, AWS Amplify JS + UI, html5-qrcode (Apache-2.0), qrcode (MIT),
  Strands Agents (Apache-2.0), Pillow (HPND), boto3 (Apache-2.0).

## AI tools used
* **Claude (Anthropic)** helped scaffold code, infrastructure and documentation during the hackathon;
  everything was reviewed, tested and deployed by the team.
* **Amazon Bedrock (Amazon Nova Lite)** powers the in-app triage and briefing agents at runtime via **Strands Agents**.

## Team
*Add your names here.* Built during WeMakeDevs × AWS Builder Center **Winter Hacks**, 17–20 Dec 2026.
