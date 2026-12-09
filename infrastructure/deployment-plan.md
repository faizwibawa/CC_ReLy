# ReLy — Deployment Plan

Target: **AWS Academy Learner Lab** (us-east-1). The backend is fully defined as code, so it
can be rebuilt with one command whenever the lab environment no longer has it.

## 1. Resource inventory
| Resource | Name | Created by | Notes |
|---|---|---|---|
| CloudFormation stack | `rely-stack` | `deploy.sh` | Executed as `LabRole` |
| DynamoDB table | `ReLy-TrafficSignals` | stack | PK `signal_id` (S), on-demand |
| Lambda function | `ReLy-SignalHandler` | stack | Python 3.12, 128 MB, role `LabRole` |
| Lambda Function URL | (generated) | stack | `AuthType NONE`, CORS incl. `x-operator-key` |
| Operator key | `OperatorKey` parameter → env `OPERATOR_KEY` | `deploy.sh` | `NoEcho`; printed once; kept in `.env` |
| Lambda permissions | 2 | stack | `InvokeFunctionUrl` + `InvokeFunction` (URL only) |
| Log group | `/aws/lambda/ReLy-SignalHandler` | stack | 7-day retention |
| S3 bucket | `rely-artifacts-<account>-<region>` | `deploy.sh` | Private; Lambda zip |

## 2. Prerequisites (each session)
1. Canvas → the course's **AWS Academy Learner Lab** → **Launch AWS Academy Learner Lab** →
   **Start Lab**; wait until the indicator is green; click **AWS** to open the console.
2. Region selector must show **N. Virginia (us-east-1)**.
3. Open **CloudShell** (terminal icon in the console's top bar).

## 3. Deployment sequence
```bash
# in CloudShell
git clone https://github.com/faizwibawa/CC_ReLy.git   # or: cd CC_ReLy && git pull
cd CC_ReLy
bash infrastructure/deploy.sh             # ~2 min; prints RELY_API_URL, RELY_OPERATOR_KEY, health check
export RELY_API_URL=<printed URL> RELY_OPERATOR_KEY=<printed key>
python3 backend/tests/api_smoke_test.py   # expect 14/14 PASS
```
On your own computer: put `RELY_API_URL`, `RELY_OPERATOR_KEY` and `VITE_API_BASE_URL` in
`.env`, then `python simulator/simulator.py` and open the app (paste the key on the Operator tab).

Keep the same key across redeploys: `RELY_OPERATOR_KEY=<key> bash infrastructure/deploy.sh`.
Restrict CORS to the hosted app:
`RELY_ALLOWED_ORIGIN=https://rely-five.vercel.app bash infrastructure/deploy.sh`.

## 4. Verification checklist
- [ ] `deploy.sh` ends with `HTTP 200` from `GET /`
- [ ] CloudFormation console: `rely-stack` = `CREATE_COMPLETE` / `UPDATE_COMPLETE`
- [ ] DynamoDB console: table `ReLy-TrafficSignals` is **Active**; items appear after the simulator runs
- [ ] Lambda console: `ReLy-SignalHandler`, role `LabRole`, Function URL shown
- [ ] CloudWatch → Log groups → `/aws/lambda/ReLy-SignalHandler` shows JSON request lines
- [ ] Smoke test 14/14 PASS (incl. the 3 operator-key checks)

## 5. Updating code
Edit `backend/src/*`, run unit tests locally, commit, `git pull` in CloudShell, rerun
`deploy.sh` (it uploads a new zip with a unique key, so CloudFormation updates the function).

## 6. Rollback
- **Bad code:** `git checkout <previous-commit>` in CloudShell and rerun `deploy.sh`.
- **Failed stack update:** CloudFormation rolls back automatically to the last good state;
  check *Events* tab for the failing resource.
- **Stack stuck in `ROLLBACK_COMPLETE` on first create:** `bash infrastructure/destroy.sh`, then redeploy.

## 7. Cleanup
`bash infrastructure/destroy.sh` deletes the stack and the artifact bucket and lists any
remaining `ReLy*` tables/functions (expected: none). Then check the consoles (see README §6)
and **End Lab**.

## 8. Known risks
| Risk | Mitigation |
|---|---|
| Session ends mid-demo | Deploy at the start of a fresh session; capture evidence immediately |
| Lab policy changes | Re-check permissions with the IAM policy simulator (see `docs/architecture.md` §3) |
| Operator key leaked | Redeploy without `RELY_OPERATOR_KEY` to rotate it |
| Table name already used (e.g., old test stack) | Delete the other stack first |
| Public URL abused | Simulated data only; redeploy gives a new URL; future: auth + throttling |
