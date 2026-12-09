# ReLy — Real-Time Traffic Signal Insight

ReLy is a driver-facing mobile web app meant to be used alongside Google Maps. It shows the
phase and countdown of each traffic light on the route, warns when the next junction is
**RED with HEAVY traffic** and offers a detour through a Google Maps deep link, and gives
**speed advice (GLOSA)** so the driver reaches the light on green. The backend is serverless
on AWS (Lambda Function URL → Lambda → DynamoDB), deployed with CloudFormation in
**AWS Academy Learner Lab**. A Python simulator feeds phase changes for a demo route
(Tugu → Kraton, Yogyakarta).

> **All traffic data is simulated.** No real traffic controllers, city systems or live
> traffic feeds are connected. Phase times, congestion and coordinates are approximate.

**Live app:** https://rely-five.vercel.app (shows demo data when no API URL is configured;
the AWS backend runs only during lab sessions) · **Course:** Cloud Computing, individual project · **Track:** C — Serverless

---

## 1. Architecture (as built)

![ReLy architecture](docs/architecture-diagramv2.png)

Three clients call one public HTTPS endpoint, a **Lambda Function URL**, which invokes the
**`ReLy-SignalHandler`** Lambda. The Lambda reads and writes the **`ReLy-TrafficSignals`**
DynamoDB table through the `LabRole` IAM role and writes one JSON log line per request to
**CloudWatch Logs**. Everything is created by one **CloudFormation** stack (`rely-stack`),
deployed from **CloudShell** by `infrastructure/deploy.sh`, which first uploads the code zip
to a private **S3** bucket.

| Client | What it does |
|---|---|
| Driver app (Rute / Drive / Sinyal tabs) | `GET /signals` every 15 s; counts down locally from `phase_ends_at` |
| Operator tab (same app) | Create / edit / delete signals with the operator key; records it creates are `MANUAL` |
| Python simulator (laptop) | Registers 5 demo signals, then sends a `PUT ?if_source=SIMULATOR` on every phase change |

**Changes since the diagram was drawn:** the "Admin screen" is now the **Operator tab**,
and write routes (`POST`/`PUT`/`DELETE`) require an **`x-operator-key` header** (see §4).
The key is a `NoEcho` CloudFormation parameter that becomes the Lambda's `OPERATOR_KEY`
environment variable; the Function URL's CORS allows that header.

Key design decisions:
- **`phase_ends_at` is stored, not `remaining_seconds`.** The Lambda returns
  `remaining_seconds = max(0, ceil(phase_ends_at − now))` on every read, so a countdown is
  never stale, however long ago the record was written.
- **Conditional writes in DynamoDB.** `POST` uses `attribute_not_exists(signal_id)` (no
  duplicates) and the simulator's `PUT` only succeeds while `data_source = SIMULATOR`. An
  operator's manual edit therefore always wins: the simulator gets `409 SOURCE_CONFLICT`
  and skips that signal.
- **No VPC.** Lambda, DynamoDB, S3 and CloudWatch are AWS-managed regional services; the only
  public entry point is the HTTPS Function URL.

More detail: [`docs/architecture.md`](docs/architecture.md) ·
design brief: [`docs/design-brief.md`](docs/design-brief.md)

## 2. AWS services used

| Service | Used for | Why this service / trade-off |
|---|---|---|
| **AWS Lambda** (Python 3.12, 128 MB, 10 s) | All API logic: routing, validation, auth check, CRUD, logging | No server to manage and no idle cost; traffic is small and bursty (polling + simulator). Trade-off vs **EC2**: cold starts and a 10 s limit, which this API never gets close to. |
| **Lambda Function URL** (`AuthType NONE`, CORS) | The public HTTPS endpoint | One function needs one URL; no extra service or cost. API Gateway was denied in the AWS Academy environment this was first designed in (IAM policy simulator, 26 Nov 2026). Trade-off vs **API Gateway**: no usage plans, throttling, request validation or built-in authorizers, so auth and validation live in the Lambda. |
| **Amazon DynamoDB** (on-demand, PK `signal_id`) | Stores `TrafficSignal` records | Key-value access by id fits the data; on-demand billing costs ~0 when idle; conditional writes give atomic "no duplicate" and "simulator can't overwrite manual" rules. Trade-off vs **RDS**: no SQL joins or ad-hoc queries, and `GET /signals` is a Scan (fine for tens of items). |
| **Amazon CloudWatch Logs** (7-day retention) | One JSON line per request (method, path, status, duration, request id) | Built into Lambda; used for debugging and as test evidence. Short retention keeps cost at ~0. |
| **Amazon S3** (private bucket `rely-artifacts-<account>-<region>`) | Holds the Lambda code zip during deployment | CloudFormation needs the package in S3. Public access is blocked. |
| **AWS CloudFormation** (`rely-stack`) | Creates the table, function, URL, permissions and log group | Infrastructure as code: the whole backend is rebuilt with one command in ~2 minutes. |
| **AWS IAM — `LabRole`** | Lambda execution role and CloudFormation service role | Learner Lab does not allow creating IAM roles, so the pre-created `LabRole` is used. **Limitation:** it is broader than least privilege; the intended scoped policy is in `docs/architecture.md` §3. |
| **AWS CloudShell** | Runs `deploy.sh`, `destroy.sh` and the smoke test | Already authenticated as the lab user; no access keys on a laptop. |

Outside AWS: **Vercel** hosts the static frontend build; **Google Maps** is opened by deep
link only (no Maps API key).

Cost at prototype scale is effectively zero: no servers, an on-demand table, a few thousand
requests per session.

## 3. API endpoints

Base URL: the Function URL printed by `deploy.sh` (kept in the gitignored `.env`, never
committed). JSON over HTTPS. Full specification:
[`docs/api-specification.md`](docs/api-specification.md).

| Method & path | Auth | Purpose | Responses |
|---|---|---|---|
| `GET /` | public | Health check | `200 {service, status, time}` |
| `GET /signals` | public | List all signals | `200 {items, count, generated_at}` |
| `GET /signals/{id}` | public | Read one signal | `200` · `400` · `404` |
| `POST /signals` | `x-operator-key` | Create a signal | `201` · `400` · `401` · `409 ALREADY_EXISTS` |
| `PUT /signals/{id}[?if_source=MANUAL\|SIMULATOR]` | `x-operator-key` | Partial update; optional source guard | `200` · `400` · `401` · `404` · `409 SOURCE_CONFLICT` |
| `DELETE /signals/{id}` | `x-operator-key` | Delete a signal | `200 {deleted}` · `400` · `401` · `404` |

Errors use one shape: `{"error": {"code", "message", "details"}}`. A `500` shows only a
request id; the details go to CloudWatch.

## 4. Security

- **Write routes need the operator key.** `POST`/`PUT`/`DELETE` compare the
  `x-operator-key` header with the Lambda's `OPERATOR_KEY` using a constant-time compare and
  return `401 UNAUTHORIZED` otherwise. Reads stay public (it is a driver-facing map of
  simulated data).
- **Where the key lives:** generated by `deploy.sh` (`openssl rand -hex 24`) or taken from
  `RELY_OPERATOR_KEY`; passed to CloudFormation as a `NoEcho` parameter; kept locally only in
  the gitignored `.env` (simulator, smoke test). In the web app the operator types it on the
  Operator tab; it is kept in `sessionStorage` and is never part of the JS bundle.
- **No AWS credentials in any client.** Only the Lambda touches DynamoDB, through `LabRole`.
- **Input validation:** types, ranges, enums, id format and unknown fields → `400` with details.
- **Lambda invocable only through its URL** (`InvokedViaFunctionUrl: true`); HTTPS only.
- **Secrets never committed:** `.env`, `.env.*`, keys and deploy outputs are in `.gitignore`.

Honest limits: a shared static key is not per-user authentication, and without API Gateway
there is no rate limiting. Next steps would be Amazon Cognito sign-in for operators,
`AuthType: AWS_IAM` with SigV4-signed requests for the simulator, and throttling.

## 5. Deployment (AWS Academy Learner Lab)

1. Canvas → the course's **AWS Academy Learner Lab** → **Launch AWS Academy Learner Lab** →
   **Start Lab**. When the indicator is green, click **AWS** to open the console.
2. Check the region is **N. Virginia (us-east-1)**, then open **CloudShell**.
3. Get the code and deploy:
   ```bash
   git clone https://github.com/faizwibawa/CC_ReLy.git   # or: cd CC_ReLy && git pull
   cd CC_ReLy
   bash infrastructure/deploy.sh
   ```
   The script finds `LabRole`, creates the private artifact bucket, zips `backend/src`,
   deploys `infrastructure/template.yaml` as `rely-stack`, runs a health check (`HTTP 200`)
   and prints two lines:
   ```
   RELY_API_URL=https://<url-id>.lambda-url.us-east-1.on.aws
   RELY_OPERATOR_KEY=<48 hex chars>
   ```
   To keep the same key across redeploys, run it as
   `RELY_OPERATOR_KEY=<your key> bash infrastructure/deploy.sh`; otherwise a new key is
   generated each time. Optional: `RELY_ALLOWED_ORIGIN=https://rely-five.vercel.app`
   restricts CORS to the hosted app.
4. Smoke test (in CloudShell or on your PC):
   ```bash
   export RELY_API_URL=... RELY_OPERATOR_KEY=...
   python3 backend/tests/api_smoke_test.py      # expect 14/14 PASS
   ```
5. On your PC: copy `.env.example` to `.env` and fill in `RELY_API_URL`,
   `RELY_OPERATOR_KEY` and `VITE_API_BASE_URL` (same URL). Start the simulator:
   ```bash
   python simulator/simulator.py
   ```
6. Frontend: either `npm run dev` locally, or set `VITE_API_BASE_URL` in the Vercel
   project's environment variables and redeploy. Open the **Operator** tab and paste the
   operator key to enable editing.

A full rebuild (`destroy.sh` then `deploy.sh`) creates a **new** Function URL, so update
`.env` and the Vercel variable afterwards.

## 6. Cleanup

Run in CloudShell after the evidence and demo video are captured:

```bash
bash infrastructure/destroy.sh
```

It deletes the CloudFormation stack `rely-stack` (and with it the DynamoDB table, the
Lambda function, the Function URL, both invoke permissions and the log group), then empties
and deletes the `rely-artifacts-<account>-us-east-1` bucket, and finally lists any remaining
`ReLy*` tables and functions (empty output = clean).

Then confirm in the console:
- [ ] CloudFormation: `rely-stack` is gone (or `DELETE_COMPLETE`)
- [ ] DynamoDB: no `ReLy-TrafficSignals` table
- [ ] Lambda: no `ReLy-SignalHandler`
- [ ] S3: no `rely-artifacts-…` bucket
- [ ] CloudWatch → Log groups: no `/aws/lambda/ReLy-SignalHandler` (delete it by hand if
      Lambda recreated it after the stack was removed)
- [ ] Stop the simulator, remove `VITE_API_BASE_URL` from Vercel and redeploy (the app then shows demo data), and
      **End Lab** in Learner Lab.

The table uses `DeletionPolicy: Delete`, so its data is removed with the stack. That is a
deliberate prototype choice; a production setup would use `DeletionPolicy: Retain` and
point-in-time recovery.

## 7. Testing

| Test | How | Evidence |
|---|---|---|
| Unit tests (24) | `python -m unittest discover -s backend/tests -p "test_*.py"`, incl. DynamoDB tests with moto | [`evidence/`](evidence/) |
| Live API smoke test (14 checks) | `backend/tests/api_smoke_test.py` against the Function URL | [`evidence/`](evidence/) |
| Functional, persistence, security, failure/recovery | Step-by-step in [`evidence/TEST-RUNBOOK.md`](evidence/TEST-RUNBOOK.md) | [`evidence/README.md`](evidence/README.md) |

## 8. Local development

```bash
npm install
npm run dev              # http://localhost:5173 (demo data unless VITE_API_BASE_URL is set)
npm run build            # tsc -b + production build
```

Backend without AWS — the same Lambda handler with an in-memory store:

```bash
OPERATOR_KEY=<16+ chars> python backend/local_server.py           # http://127.0.0.1:8787
RELY_API_URL=http://127.0.0.1:8787 RELY_OPERATOR_KEY=<same> python simulator/simulator.py
```

Leave `OPERATOR_KEY` empty to allow writes without a key during local development. Point the
app at the local API with `VITE_API_BASE_URL=http://127.0.0.1:8787` in `.env.local`.

Tests:

```bash
pip install -r backend/requirements-dev.txt     # boto3 + moto[dynamodb]
python -m unittest discover -s backend/tests -p "test_*.py"
```

## 9. The app

- **Rute** — demo route Tugu → Kraton, signals in route order with phase, countdown and
  congestion; "Mulai Drive" and "Buka di Google Maps".
- **Drive** — speed advice card (e.g. "Pelankan ke 43 km/h"), next light with a countdown
  ring, distance and confidence, a "Setelahnya" preview, a danger banner + detour on
  RED + Macet, and voice / vibration feedback.
- **Sinyal** — search and filter chips; tap a signal for its detail sheet.
- **Operator** — operator key, demo-data switch, add / edit / delete signals.

The UI follows the Figma design "ReLy Android Ver" (first generated with Figma Make). Copy is
Indonesian with English technical terms.

## 10. Project structure

```
src/                     React 18 + TypeScript + Vite 6 + Tailwind 3
  App.tsx                Screens (Rute, Drive, Sinyal, Operator) and app state
  components/ui.tsx      Chips, traffic light, countdown ring, sheets, switches, …
  components/Logo.tsx    ReLy mark
  api/signals.ts         REST client (sends x-operator-key on writes)
  lib/glosa.ts           Speed advice and distance helpers
  lib/feedback.ts        Voice (id-ID) and vibration
  lib/maps.ts            Google Maps deep links
  mockData.ts            Demo data for offline use
backend/
  src/handler.py         Lambda entry point: routing, auth, errors, JSON logs
  src/repository.py      DynamoDB repository + in-memory repository (local dev)
  src/validation.py      Input validation
  tests/                 Unit tests, moto DynamoDB tests, live smoke test
  local_server.py        Runs the handler locally on port 8787
simulator/
  simulator.py           Event-driven phase-change simulator (stdlib only)
  signals_seed.json      5 Yogyakarta signals and the route order
infrastructure/
  template.yaml          CloudFormation: DynamoDB, Lambda, Function URL, permissions, logs
  deploy.sh / destroy.sh Deploy and clean up from CloudShell
  deployment-plan.md     Resource inventory, checklist, rollback
docs/                    API spec, architecture, design brief, diagrams
evidence/                Test evidence and the test runbook
```

## 11. Limitations and future work

- **Simulated data only**; real data would need a city traffic feed or connected controllers.
- **Route summary is demo text** (time, distance, "Via Jl. Malioboro"); no routing engine or
  Maps API yet. Distances fall back to fixed demo values when GPS is not near Yogyakarta.
- **Shared operator key**, not per-user auth; **no rate limiting** without API Gateway.
- **`LabRole` is over-privileged** (Learner Lab cannot create roles).
- **`GET /signals` is a Scan**; at scale, add pagination and a geo index (e.g. a GSI by area).
- **Data is lost on `destroy.sh`** (table deleted with the stack).
- Planned: an Android client (already designed in Figma), Cognito sign-in, real traffic data
  and Google Maps Platform integration.
