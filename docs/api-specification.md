# ReLy API Specification (v1)

**Base URL:** the Lambda Function URL printed by `infrastructure/deploy.sh`, e.g.
`https://<url-id>.lambda-url.us-east-1.on.aws` (kept in `.env`, never committed).
**Format:** JSON over HTTPS. **All data is simulated.**

## 1. Resource: `TrafficSignal`

| Field | Type | Required on create | Rules | Notes |
|---|---|---|---|---|
| `signal_id` | string | ✅ | 1–64 chars, `A-Z a-z 0-9 - _` | Primary key (DynamoDB partition key) |
| `location` | string | ✅ | 1–120 chars | Human-readable name |
| `latitude` | number | ✅ | −90 … 90 | |
| `longitude` | number | ✅ | −180 … 180 | |
| `current_phase` | string | ✅ | `RED` \| `YELLOW` \| `GREEN` | |
| `remaining_seconds` | number | ✅ | 0 … 600 | **Input:** seconds left in the phase. **Output:** recomputed on every read |
| `confidence_score` | number | ✅ | 0 … 1 | Reliability of the reading |
| `data_source` | string | ✅ | `MANUAL` \| `SIMULATOR` | Who controls the record |
| `congestion_level` | string | optional | `FREE` \| `MODERATE` \| `HEAVY` | `null` if unknown |
| `detour` | object \| null | optional | `{label: string ≤160, lat, lng}` | Suggested alternative waypoint |
| `phase_ends_at` | string (ISO-8601 UTC) | server-set | — | Stored instead of `remaining_seconds` |
| `updated_at` | string (ISO-8601 UTC) | server-set | — | Time of last write |

**Why `phase_ends_at`?** A stored "18 seconds left" is wrong one second later. The API stores
the absolute end time and returns `remaining_seconds = max(0, ceil(phase_ends_at − now))`,
so every read is current. `remaining_seconds = 0` means "awaiting update".

Unknown fields → `400`. `updated_at` / `phase_ends_at` sent by a client are ignored.

## 2. Endpoints (four CRUD operations)

| CRUD | Method & path | Auth | Success | Errors |
|---|---|---|---|---|
| Create | `POST /signals` | `x-operator-key` | `201` created record | `400`, `401`, `409` |
| Read (all) | `GET /signals` | public | `200` `{items, count, generated_at}` | — |
| Read (one) | `GET /signals/{signal_id}` | public | `200` record | `400`, `404` |
| Update | `PUT /signals/{signal_id}` | `x-operator-key` | `200` updated record | `400`, `401`, `404`, `409` |
| Delete | `DELETE /signals/{signal_id}` | `x-operator-key` | `200` `{deleted}` | `400`, `401`, `404` |
| (health) | `GET /` | public | `200` `{service, status, time}` | — |

Other methods on a known path → `405`. Unknown paths → `404`. On write routes the key is
checked first, so a request without a valid key gets `401` before any validation or lookup.

### 2.1 Create — `POST /signals`
```http
POST /signals
Content-Type: application/json
x-operator-key: <operator key>

{
  "signal_id": "YK-NOLKM-03",
  "location": "Simpang Titik Nol Kilometer",
  "latitude": -7.8013,
  "longitude": 110.3648,
  "current_phase": "RED",
  "remaining_seconds": 45,
  "confidence_score": 0.92,
  "congestion_level": "HEAVY",
  "detour": { "label": "Turn right via Jl. KH Ahmad Dahlan", "lat": -7.8017, "lng": 110.3605 },
  "data_source": "MANUAL"
}
```
`201 Created`
```json
{
  "signal_id": "YK-NOLKM-03",
  "location": "Simpang Titik Nol Kilometer",
  "latitude": -7.8013, "longitude": 110.3648,
  "current_phase": "RED",
  "confidence_score": 0.92,
  "congestion_level": "HEAVY",
  "detour": { "label": "Turn right via Jl. KH Ahmad Dahlan", "lat": -7.8017, "lng": 110.3605 },
  "data_source": "MANUAL",
  "phase_ends_at": "2026-11-26T03:15:45.120Z",
  "updated_at": "2026-11-26T03:15:00.120Z",
  "remaining_seconds": 45
}
```
Creating an existing `signal_id` → `409 ALREADY_EXISTS` (use `PUT`). The check is atomic
(DynamoDB condition `attribute_not_exists(signal_id)`).

### 2.2 Read all — `GET /signals`
`200 OK` → `{"items": [TrafficSignal, …], "count": 5, "generated_at": "…Z"}` (sorted by `signal_id`).

### 2.3 Read one — `GET /signals/{signal_id}`
`200 OK` → one `TrafficSignal`. Unknown id → `404 NOT_FOUND`.

### 2.4 Update — `PUT /signals/{signal_id}`
Partial update: send only the fields to change (at least one). `signal_id` in the body, if
present, must match the URL.
```http
PUT /signals/YK-NOLKM-03?if_source=SIMULATOR
x-operator-key: <operator key>

{ "current_phase": "GREEN", "remaining_seconds": 30, "confidence_score": 0.9, "congestion_level": "MODERATE" }
```
Optional query `if_source=MANUAL|SIMULATOR`: update only if the record's current
`data_source` equals it, otherwise `409 SOURCE_CONFLICT` with
`details: {"data_source": "MANUAL"}`. The simulator always sends `if_source=SIMULATOR`,
so it can never overwrite an operator's manual edit (atomic DynamoDB condition).

### 2.5 Delete — `DELETE /signals/{signal_id}`
`200 OK` → `{"deleted": "YK-NOLKM-03"}`. Unknown id → `404`.

## 3. Errors
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "request is invalid",
             "details": ["current_phase must be one of RED, YELLOW, GREEN",
                         "confidence_score must be between 0 and 1"] } }
```
| Status | `code` | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Bad JSON, missing/unknown fields, out-of-range values, bad `signal_id` |
| 401 | `UNAUTHORIZED` | `POST`/`PUT`/`DELETE` on `/signals…` without a valid `x-operator-key` |
| 404 | `NOT_FOUND` / `ROUTE_NOT_FOUND` | Record or route does not exist |
| 405 | `METHOD_NOT_ALLOWED` | Wrong method for the path |
| 409 | `ALREADY_EXISTS` / `SOURCE_CONFLICT` | Duplicate create / source mismatch on update |
| 500 | `INTERNAL_ERROR` | Unexpected failure (details only in CloudWatch, with request id) |

## 4. Authentication, authorization and CORS
- **Reads are public.** `GET /` and `GET /signals…` need no credentials: the driver app shows
  simulated, non-sensitive data.
- **Writes need the operator key.** `POST`, `PUT` and `DELETE` on `/signals…` must send
  `x-operator-key: <key>` (header name is case-insensitive). The Lambda compares it with its
  `OPERATOR_KEY` environment variable using `hmac.compare_digest` (constant time) and
  returns `401 UNAUTHORIZED` if it is missing or wrong. If `OPERATOR_KEY` is empty (local
  development only), writes are allowed.
- **Key handling:** `deploy.sh` takes `RELY_OPERATOR_KEY` or generates one with
  `openssl rand -hex 24`, passes it as the `NoEcho` CloudFormation parameter `OperatorKey`
  (minimum 16 characters) and prints it once. It is kept only in the gitignored `.env`
  (simulator, smoke test). Operators type it on the app's Operator tab; the app keeps it in
  `sessionStorage` and never bundles it.
- **Transport and invocation:** the Function URL uses `AuthType: NONE` and HTTPS only; the
  Lambda is invocable *only* through its URL (`InvokedViaFunctionUrl`). Data access goes
  through the `LabRole` IAM role, so clients never hold AWS credentials.
- **Other server-side protection:** strict input validation and atomic conditional writes.
- **CORS:** methods `GET, POST, PUT, DELETE`; headers `content-type, x-operator-key`; origin
  is the deploy parameter `AllowedOrigin` (`*` by default; set
  `RELY_ALLOWED_ORIGIN=https://rely-five.vercel.app` to restrict it).
- **Limitations and next steps:** one shared key is not per-user authentication, and the
  Function URL has no rate limiting. Next: Amazon Cognito sign-in for operators,
  `AuthType: AWS_IAM` with SigV4-signed requests for the simulator, and throttling (API
  Gateway usage plans or AWS WAF).

## 5. How each client uses the API
| Client | Calls |
|---|---|
| Driver app (Rute / Drive / Sinyal tabs) | `GET /signals` every 15 s; counts down locally between refreshes and re-fetches (at most every 3 s) when a countdown reaches 0 |
| Operator tab | `POST`, `PUT`, `DELETE` with `x-operator-key`; new records default to `data_source: MANUAL`; a `401` shows "Operator key salah atau belum diisi (401)" |
| Simulator | sends `x-operator-key` from `RELY_OPERATOR_KEY`. Startup: `GET /signals/{id}` → `POST /signals` only if `404`; then `PUT /signals/{id}?if_source=SIMULATOR` on each phase change; `GET /signals` every 60 s to resume released signals |
| Smoke test | every route + error cases on a temporary record it deletes afterwards; with `RELY_OPERATOR_KEY` set it also checks no key → 401, wrong key → 401, read without key → 200 |
