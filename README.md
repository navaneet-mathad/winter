# SHELTR 🏠❄️ — night shelters, verified (formerly Raat Basera Connect)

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

## What's new in v2 (platform release)

* **Real shelter data, never invented.** Delhi's 380+ government night shelters are synced every 3 hours from the
  official [DUSIB occupancy report](https://delhishelterboard.in/occupancy-report/): capacity, last night's
  occupancy, who the shelter is for (general, women, families, children, recovery…), map location, operator contacts.
  Every bed count is shown **with the night it is for and its source**. Shelters without a published count say
  “beds not reported yet”. Cities without a verified source show an honest empty state.
* **Smart shelter discovery:** search by area or PIN code (OpenStreetMap geocoding, cached), “near me”, filters by
  category, sort by distance or free beds, colour-coded map markers, a detail page per shelter with a 30-day
  occupancy chart, directions and click-to-call.
* **Four roles with server-side access control:** citizen (anyone who signs in: track requests, profile),
  volunteer (live rescue feed), shelter admin (update tonight's count, facilities, hours; confirm or decline
  incoming requests, which then move to the next nearest shelter; door QR code; 90-day history) and government admin
  (city-wide occupancy, overcrowded and stale shelters, request tracking, CSV reports, approve role requests,
  register verified shelters in any city). Roles are granted only by a government admin; the first admin comes from
  the `AdminEmails` stack parameter (verified email only).
* **Ask for yourself:** besides reporting someone else, a person can ask for a bed for themselves or their family
  (shelter type, number of people, optional phone for a call-back).
* **New design system:** light and dark themes, large readable type, AA contrast, skeleton loading, empty and error
  states, toasts, confirmation dialogs, keyboard navigation and screen-reader labels; English, Hindi and Kannada
  for the whole public site (other languages fall back to English for new text). Every page is code-split; maps,
  sign-in and the QR scanner load on demand.
* **Security fixes from the v1 audit:** signing up no longer gives volunteer access to vulnerable people's locations
  (roles are approved by an admin); shelter check-in codes are visible only to that shelter's admin; the AI briefing
  can only be triggered by volunteers or admins; per-route rate limits on reporting, uploads and geocoding; Cognito
  hides whether an email exists; shorter token lifetime; upload CORS limited to the site's own origin; a stack update
  no longer resets shelter bed counts.

The version submitted earlier is kept as the git tag `v1-submitted`.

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
| 🗣️ | **13 languages** (English, Hindi, Bengali, Marathi, Telugu, Tamil, Gujarati, Urdu with right-to-left, Kannada, Odia, Malayalam, Punjabi, Assamese); voice notes transcribed in 11 | `frontend/src/locales.js`, Transcribe |
| 🔤 | Type: **Anek** (Ek Type, one design across 10 Indian scripts) for headings, **Atkinson Hyperlegible** (Braille Institute, for low vision) and **Noto Sans** for body. Self-hosted: no third-party requests, only the chosen script downloads | `@fontsource/*` |
| 🎨 | Light and dark themes, indigo for actions, amber for warmth and free beds, AA contrast | `styles.css` |
| 🏛️ | Real shelter data: DUSIB report synced every 3 hours, history of every night | **EventBridge Scheduler**, Lambda, DynamoDB |
| 👥 | Role-based dashboards for citizens, volunteers, shelter admins and government admins | **Cognito** + Members table |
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
No AWS yet? Run everything locally against mocked AWS (synthetic test shelters, real Lambda code):

```bash
pip install moto boto3 beautifulsoup4 pillow
python3 tests/devserver.py &                       # API on http://localhost:8787
cd frontend && VITE_API_URL=http://localhost:8787 npm run dev
# test sign-in (development builds only): in the browser console
#   localStorage.setItem('rbc-dev-token', 'dev:gov-1:admin@test.in')   // government admin
python3 tests/ui_check.py                          # clicks through every flow, all roles, 3 screen sizes
```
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
