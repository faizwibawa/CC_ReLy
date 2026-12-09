# ReLy — Test runbook (AWS Academy Learner Lab)

Step-by-step script for capturing the evidence listed in [`README.md`](README.md). Each step
gives the command, the expected result and the file name to save the capture as. Run the
sections in order in **one lab session** (about 1–1.5 hours). Section F deletes the data, so
it comes last.

**Where things run**
- **CloudShell** (bash): deployment, `curl`, smoke test, AWS CLI checks.
- **Your PC** (PowerShell): simulator and the web app. The simulator reads `.env` itself.
- **Browser**: AWS console and the app (https://rely-five.vercel.app or `npm run dev`).

**Before every screenshot:** crop or blur the **account ID**, the **full Function URL**
(leave `https://…lambda-url.us-east-1.on.aws` at most) and the **operator key**. Never commit
`.env`.

---

## 0. Setup (≈10 min)

1. Canvas → **AWS Academy Learner Lab** → **Start Lab** → wait for green → **AWS**.
   Region **us-east-1**. Open **CloudShell**.
2. *(Optional, 1 min)* Check whether API Gateway is allowed in Learner Lab, so the docs state
   the Function URL trade-off correctly. Read-only:
   ```bash
   ACCT=$(aws sts get-caller-identity --query Account --output text)
   ME=$(aws sts get-caller-identity --query Arn --output text | cut -d/ -f2)
   for R in "$ME" LabRole; do
     echo "== $R"
     aws iam simulate-principal-policy --policy-source-arn "arn:aws:iam::$ACCT:role/$R" \
       --action-names apigateway:POST lambda:CreateFunctionUrlConfig dynamodb:CreateTable iam:CreateRole \
       --query 'EvaluationResults[].[EvalActionName,EvalDecision]' --output table
   done
   ```
   Tell me the result. If `apigateway:POST` is `allowed`, I'll update the trade-off wording.
   (If the simulator call itself is denied, use IAM console → Policy simulator instead.)
3. Get the code and deploy:
   ```bash
   git clone https://github.com/faizwibawa/CC_ReLy.git && cd CC_ReLy   # or: cd CC_ReLy && git pull
   bash infrastructure/deploy.sh
   ```
   **📸 `02-deploy-output.png`** — the end of the output: `HTTP 200` from the health check
   and the "ReLy backend deployed" block. **Blur the key and the URL id.**
4. Keep the two printed values for this session (and copy them into your PC's `.env` as
   `RELY_API_URL`, `RELY_OPERATOR_KEY`, `VITE_API_BASE_URL`):
   ```bash
   export RELY_API_URL=<printed URL> RELY_OPERATOR_KEY=<printed key>
   U=$RELY_API_URL; K=$RELY_OPERATOR_KEY; H='content-type: application/json'
   req(){ echo "\$ $1 $2"; curl -s -X "$1" "$U$2" "${@:3}" -w '\n-> HTTP %{http_code}\n\n'; }
   ```
5. On your PC start the simulator and leave it running (it will register the 5 signals):
   ```powershell
   python simulator/simulator.py
   ```
6. App: for the hosted app, set `VITE_API_BASE_URL` in Vercel → Project → Settings →
   Environment Variables, then **Redeploy**. Or locally: `npm run dev` (uses `.env`).
   Open the **Operator** tab and paste the key.

## A. Deployment and console (≈15 min)

| # | Where | Do | Expect | Save as |
|---|---|---|---|---|
| 03 | CloudFormation → `rely-stack` | Stack info + **Resources** tab | `CREATE_COMPLETE`/`UPDATE_COMPLETE`; table, function, URL, 2 permissions, log group | `03-cloudformation-stack.png` |
| 04 | CloudFormation → `rely-stack` → **Parameters** | Look at `OperatorKey` | Value shown as `****` (NoEcho) | `04-cloudformation-noecho.png` |
| 05 | CloudShell | command below | Runtime `python3.12`, 128 MB, 10 s, role `LabRole`, env **names** only | `05-lambda-config.png` |
| 06 | CloudShell | command below | `AuthType: NONE`, CORS methods, headers incl. `x-operator-key` | `06-lambda-function-url.png` |
| 07 | DynamoDB → Tables → `ReLy-TrafficSignals` | Overview | Active, on-demand, partition key `signal_id` (String) | `07-dynamodb-table.png` |
| 08 | DynamoDB → **Explore items** | Run scan | 5 `YK-…` items with `data_source = SIMULATOR`, `phase_ends_at` changing on refresh | `08-dynamodb-items.png` |
| 09 | CloudWatch → Log groups → `/aws/lambda/ReLy-SignalHandler` | Open the latest stream (or the CLI below) | JSON lines: `method`, `path`, `status`, `duration_ms` | `09-cloudwatch-logs.png` |

```bash
# 05 — config without showing the key's value
aws lambda get-function-configuration --function-name ReLy-SignalHandler \
  --query '{Runtime:Runtime,MemoryMB:MemorySize,TimeoutS:Timeout,Role:Role,EnvVarNames:keys(Environment.Variables)}'
# 06 — Function URL settings without the URL itself
aws lambda get-function-url-config --function-name ReLy-SignalHandler --query '{AuthType:AuthType,Cors:Cors}'
# 09 — last 10 minutes of request logs (take this after section D to include 401s)
aws logs tail /aws/lambda/ReLy-SignalHandler --since 10m | grep '"status"' | tail -20
```
In the Lambda console, the Configuration → Environment variables page shows the key's value:
blur it or use the CLI output above.

## B. Functional tests (≈10 min)

**10 — smoke test** (CloudShell):
```bash
python3 backend/tests/api_smoke_test.py
```
Expect a table ending in **`14/14 checks passed`**. 📸 `10-smoke-test-live.png`

**11 — individual responses** (CloudShell):
```bash
B='{"signal_id":"YK-TEST-99","location":"Simpang Uji","latitude":-7.80,"longitude":110.36,"current_phase":"RED","remaining_seconds":30,"confidence_score":0.9,"data_source":"MANUAL"}'
req GET  /                                                  # 200
req POST /signals -H "$H" -H "x-operator-key: $K" -d "$B"   # 201
req POST /signals -H "$H" -H "x-operator-key: $K" -d "$B"   # 409 ALREADY_EXISTS
req GET  /signals/YK-TEST-99                                # 200, remaining_seconds counting down
req GET  /signals/NOPE-00                                   # 404 NOT_FOUND
req DELETE /signals/YK-TEST-99 -H "x-operator-key: $K"      # 200 {"deleted": ...}
```
📸 `11-curl-responses.png`

**12 — simulator** (PC terminal): scroll so the capture shows `registered` /
`already registered`, phase lines such as `YK-NOLKM-03: RED  45s congestion=HEAVY <-- RED + HEAVY`.
Leave room to add the 409 line from step 19. 📸 `12-simulator-output.png`

**13 — app on live data** (phone or 390-px browser window): the header shows
`LIVE · SIMULATOR`. Capture **Rute**, **Drive** (speed advice, RED + Macet banner when it
happens), **Sinyal** (open one detail sheet) and **Operator**. Put the four in one image.
📸 `13-app-live.png`

## C. Persistence (≈10 min)

**14 — create and read back** (CloudShell):
```bash
P='{"signal_id":"YK-PERSIST-01","location":"Uji Persistensi","latitude":-7.79,"longitude":110.37,"current_phase":"GREEN","remaining_seconds":120,"confidence_score":0.8,"data_source":"MANUAL"}'
req POST /signals -H "$H" -H "x-operator-key: $K" -d "$P"    # 201
req GET  /signals/YK-PERSIST-01                              # 200, note updated_at
```
📸 `14-persist-create.png`

**15 — survives a new Lambda execution environment.** Redeploying with the **same key**
uploads a new code package, so Lambda discards its old execution environments:
```bash
RELY_OPERATOR_KEY=$K bash infrastructure/deploy.sh
aws lambda get-function-configuration --function-name ReLy-SignalHandler --query LastModified
req GET /signals/YK-PERSIST-01                               # still 200, same updated_at
```
Expect `LastModified` = just now, and the record unchanged. In CloudWatch a **new log
stream** appears. 📸 `15-persist-new-env.png` (deploy end + LastModified + the GET)

**16 — other device:** open the app on a second browser or your phone (hosted app) →
**Sinyal** → search `PERSIST` → the record is there. Closing and reopening the app shows it
too. 📸 `16-persist-other-device.png`

**17 — DynamoDB console:** Explore items → `YK-PERSIST-01` with `data_source = MANUAL`.
📸 `17-persist-dynamodb.png`

Keep `YK-PERSIST-01` until section F.

## D. Security (≈10 min)

**18 — operator key** (CloudShell):
```bash
S='{"signal_id":"YK-SEC-01","location":"Uji Keamanan","latitude":-7.80,"longitude":110.36,"current_phase":"RED","remaining_seconds":20,"confidence_score":0.9,"data_source":"MANUAL"}'
req POST /signals -H "$H" -d "$S"                                          # 401 UNAUTHORIZED
req POST /signals -H "$H" -H "x-operator-key: wrong-key-1234567890" -d "$S" # 401 UNAUTHORIZED
req POST /signals -H "$H" -H "x-operator-key: $K" -d "$S"                  # 201
req GET  /signals/YK-SEC-01                                                # 200 (reads are public)
req DELETE /signals/YK-SEC-01                                              # 401
req DELETE /signals/YK-SEC-01 -H "x-operator-key: $K"                      # 200
```
📸 `18-security-operator-key.png`

**19 — validation and manual override:**
```bash
req POST /signals -H "$H" -H "x-operator-key: $K" \
  -d '{"signal_id":"bad id!","latitude":999,"current_phase":"BLUE","hacker":1}'   # 400 with details list
# Take one simulator signal under manual control:
req PUT /signals/YK-GDMN-04 -H "$H" -H "x-operator-key: $K" -d '{"data_source":"MANUAL","current_phase":"RED","remaining_seconds":90}'
# What the simulator does next (same request it sends):
req PUT "/signals/YK-GDMN-04?if_source=SIMULATOR" -H "$H" -H "x-operator-key: $K" -d '{"current_phase":"GREEN"}'  # 409 SOURCE_CONFLICT
```
In the simulator window: `YK-GDMN-04: MANUAL override detected - skipping until switched back`.
Then hand it back and, within ~60 s, see `YK-GDMN-04: back under SIMULATOR control`:
```bash
req PUT /signals/YK-GDMN-04 -H "$H" -H "x-operator-key: $K" -d '{"data_source":"SIMULATOR"}'
```
📸 `19-security-validation.png` (CloudShell + simulator lines)

**20 — app without a key:** Operator tab → **Keluar** (forget key) → **Tambah sinyal** →
fill ID and name → **Tambah**. Expect the red message
"Operator key salah atau belum diisi (401). Isi di tab Operator." 📸 `20-security-app-401.png`
Paste the key again afterwards.

**21 — no secrets in the repo** (PC, PowerShell, repo root):
```powershell
git grep -nE "AKIA[0-9A-Z]{16}|aws_secret|[a-z0-9]{20,}\.lambda-url" ; if (-not $?) { "no matches in working tree" }
git log -p --all | Select-String -Pattern "AKIA[0-9A-Z]{16}|aws_secret_access_key|[a-z0-9]{20,}\.lambda-url" | Select-Object -First 5
git check-ignore -v .env
git ls-files .env
```
Expect: `no matches in working tree`; from the history search only
`os.environ.setdefault("AWS_SECRET_ACCESS_KEY", "testing")` (the fake credential the moto
unit test sets — not a real key); `.gitignore:7:.env  .env`; and empty output for the last
command (`.env` is not tracked).
📸 `21-security-secrets-scan.png`

Now take **09** (CloudWatch logs) if you skipped it — it will include the 401 lines.

## E. Failure and recovery (≈15 min)

**22/23 — API outage (Lambda throttled).** Keep the app open on **Rute** and the simulator
running.
```bash
aws lambda put-function-concurrency --function-name ReLy-SignalHandler --reserved-concurrent-executions 0
req GET /signals                                         # 429 / throttled
```
Within 15 s the app shows the yellow banner **"Koneksi terputus — Menampilkan data
terakhir…"** (or "Tidak bisa terhubung" on a fresh load); the simulator prints
`API error …` or `network error …` lines. 📸 `22-failure-throttle.png` (app + simulator + CLI)

Recover:
```bash
aws lambda delete-function-concurrency --function-name ReLy-SignalHandler
req GET /                                                # 200
```
Within ~15 s the banner disappears and countdowns update by themselves; the simulator's
next phase change succeeds. No restart of anything. 📸 `23-recovery-throttle.png`

**24/25 — simulator crash.** Press **Ctrl+C** in the simulator window (or close it).
The app keeps showing the last data and keeps counting down from `phase_ends_at`; once a
phase ends the countdown sits at 0 and the signal's "update … lalu" age keeps growing; after
5 minutes Drive shows "Belum ada saran" (data stale). 📸 `24-failure-simulator-crash.png`

Restart it:
```powershell
python simulator/simulator.py
```
Expect `already registered (source=SIMULATOR)` for each signal (no duplicates, no 409 on
create), then normal phase lines; the app updates within 15 s. 📸 `25-recovery-simulator.png`

## F. Full rebuild from code (≈10 min) — do this last

Shows that infrastructure as code recreates everything, and that data in the table is lost
on purpose (the table has `DeletionPolicy: Delete`).
```bash
bash infrastructure/destroy.sh                    # ends with empty lists = removed
RELY_OPERATOR_KEY=$K bash infrastructure/deploy.sh # new stack; prints a NEW Function URL
export RELY_API_URL=<new URL>; U=$RELY_API_URL
req GET /signals                                   # 200, count 0 (YK-PERSIST-01 is gone)
```
Update `RELY_API_URL`/`VITE_API_BASE_URL` in `.env` (and Vercel), restart the simulator →
it registers the 5 signals again → `req GET /signals` shows `count: 5`.
📸 `26-rebuild.png` (destroy end, deploy end, the two GETs)

To keep data across a rebuild in production: `DeletionPolicy: Retain` + point-in-time
recovery (or on-demand backups) on the table.

## G. Finish

1. Record the demo video while everything is still running (see `docs/demo-video-script.md`).
2. Cleanup (README §6): stop the simulator, `bash infrastructure/destroy.sh`, check the
   consoles, remove the Vercel variable if the URL is dead, **End Lab**.
3. Copy the captures into `evidence/` with the names above and tell me — I'll mark them
   ✅ in `evidence/README.md`.

**Already have screenshots in `D:\Dumps III\CC Dumps`?** Reuse any that match a step above
(same content, from the current code), renamed to that step's file name.
