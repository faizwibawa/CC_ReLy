# Test evidence

Every file here is a genuine capture from AWS Academy (Learner Lab, or the earlier AWS Academy
environment for item 01) or a real local test run. Account IDs, the full Function URL and the
operator key are cropped or masked.

How each capture is produced: [`TEST-RUNBOOK.md`](TEST-RUNBOOK.md).

## Local runs (no AWS)

| File | What it shows |
|---|---|
| `local-unit-tests.txt` | 24 backend unit tests pass, including the DynamoDB repository test with moto and 5 operator-key tests |
| `local-smoke-test.txt` | 14/14 smoke-test checks against `backend/local_server.py` (same handler, in-memory store, `OPERATOR_KEY` set), incl. no key → 401, wrong key → 401, public read → 200 |
| `local-app-integration.png` | Earlier UI build in API mode against the local server while the simulator runs |

## AWS deployment and console

| # | File | What it shows | Status |
|---|---|---|---|
| 01 | `01-connectivity-test-cloudshell.png` | CloudShell, 26 Nov 2026: HTTP 200 from a test Function URL that wrote and read back a record in DynamoDB `ReLy-TrafficSignals` | ✅ captured |
| 02 | `02-deploy-output.png` | `deploy.sh` output: stack deployed, health check HTTP 200 (key and URL masked) | pending |
| 03 | `03-cloudformation-stack.png` | `rely-stack` `CREATE/UPDATE_COMPLETE` and its Resources tab | pending |
| 04 | `04-cloudformation-noecho.png` | Parameters tab: `OperatorKey` shown as `****` | pending |
| 05 | `05-lambda-config.png` | `ReLy-SignalHandler`: Python 3.12, 128 MB, 10 s, role `LabRole`, env var names (values masked) | pending |
| 06 | `06-lambda-function-url.png` | Function URL, auth type NONE, CORS (methods, `x-operator-key` header) | pending |
| 07 | `07-dynamodb-table.png` | `ReLy-TrafficSignals`: Active, on-demand, PK `signal_id` | pending |
| 08 | `08-dynamodb-items.png` | Explore items: the 5 simulator records (+ a MANUAL one) | pending |
| 09 | `09-cloudwatch-logs.png` | Log group `/aws/lambda/ReLy-SignalHandler` with JSON request lines (incl. a 401) | pending |

## Functional tests

| # | File | What it shows | Status |
|---|---|---|---|
| 10 | `10-smoke-test-live.png` | `api_smoke_test.py` against the live URL: 14/14 PASS | pending |
| 11 | `11-curl-responses.png` | `curl` calls showing 201 / 200 / 400 / 404 / 409 | pending |
| 12 | `12-simulator-output.png` | Simulator terminal: registration, phase changes, a 409 skip for a MANUAL signal | pending |
| 13 | `13-app-live.png` | App (hosted or local) on live data: Rute, Drive, Sinyal, Operator | pending |

## Persistence

| # | File | What it shows | Status |
|---|---|---|---|
| 14 | `14-persist-create.png` | A MANUAL signal created and read back | pending |
| 15 | `15-persist-new-env.png` | After a redeploy (new Lambda execution environment) the record is still there | pending |
| 16 | `16-persist-other-device.png` | Same data on a second browser/device | pending |
| 17 | `17-persist-dynamodb.png` | The record in DynamoDB "Explore items" | pending |

## Security

| # | File | What it shows | Status |
|---|---|---|---|
| 18 | `18-security-operator-key.png` | No key → 401, wrong key → 401, right key → 201, read without key → 200 | pending |
| 19 | `19-security-validation.png` | Bad input → 400 with details; simulator overwrite of MANUAL → 409 | pending |
| 20 | `20-security-app-401.png` | Operator tab without a key shows the 401 message | pending |
| 21 | `21-security-secrets-scan.png` | `git grep` finds no keys or live URL; `.env` is gitignored | pending |

## Failure and recovery

| # | File | What it shows | Status |
|---|---|---|---|
| 22 | `22-failure-throttle.png` | Reserved concurrency 0: app shows the offline state, simulator logs errors | pending |
| 23 | `23-recovery-throttle.png` | Limit removed: app and simulator recover on their own | pending |
| 24 | `24-failure-simulator-crash.png` | Simulator stopped: app keeps last data, then data goes stale | pending |
| 25 | `25-recovery-simulator.png` | Simulator restarted: re-syncs without duplicates | pending |
| 26 | `26-rebuild.png` | `destroy.sh` then `deploy.sh` + re-seed: stack recreated in ~2 min | pending |
