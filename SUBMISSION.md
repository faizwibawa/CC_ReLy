# ReLy — Final submission (Cloud Computing, individual project)

**Student:** Faiz Gymnastiar Wibawa · **NIU:** 537851
**Submission file:** `537851_FaizGymnastiarWibawa_CC.pdf` (or `.zip`)
**Deadline:** Thursday 10 December 2026, 23:59 WIB

## Links

| Item | Link |
|---|---|
| Git repository (public, default branch `main`) | https://github.com/faizwibawa/CC_ReLy |
| README: architecture, AWS services, endpoints, deployment, cleanup | [`README.md`](README.md) |
| Testing evidence | [`evidence/README.md`](evidence/README.md) · runbook: [`evidence/TEST-RUNBOOK.md`](evidence/TEST-RUNBOOK.md) |
| Demo video (3–5 min) | *add link — set to "anyone with the link"* |
| Hosted app | https://rely-five.vercel.app (demo data while no API URL is configured) |

## Package contents vs. requirements

| Requirement | Where |
|---|---|
| 1. Git repo: source, commit history, dependency list, setup/config files | Whole repo; `package.json` / `package-lock.json`, `backend/requirements*.txt`, `simulator/requirements.txt`, `.env.example`, `infrastructure/` |
| 2. README + as-built architecture: diagram, AWS services, API endpoints, deployment and cleanup steps | `README.md` §1–§6, `docs/architecture.md`, `docs/api-specification.md` |
| 3. Testing evidence: API responses, persistence, security, failure/recovery | `evidence/` (items 02–26), local outputs `evidence/local-*.txt` |
| 4. Demo video: working app, AWS Console walkthrough, architecture and trade-offs | Link above; script in `docs/demo-video-script.md` |

## Final checklist

**Code and repository**
- [ ] `feat/figma-redesign-security` merged into `main` and pushed (`main` is what graders and Vercel see)
- [ ] Vercel production build from `main` succeeds
- [ ] Repository visibility is **public**
- [ ] Secrets scan clean (runbook step 21): no access keys, operator key or live Function URL in files or history; `.env` not tracked

**Evidence**
- [ ] Captures 02–26 saved in `evidence/` with the runbook file names, account ID / URL / key hidden
- [ ] `evidence/README.md` statuses updated from *pending* to ✅
- [ ] Scene 2 of the video and the docs agree on the API Gateway reason (runbook step 0)

**Video**
- [ ] 3–5 minutes; shows the app, the AWS Console and the architecture trade-offs
- [ ] Uploaded, access "anyone with the link", tested in a private window
- [ ] Link added to the table above and to the submission file

**AWS cleanup (after evidence and video)**
- [ ] Reserved concurrency removed, simulator stopped
- [ ] `bash infrastructure/destroy.sh` finished with empty lists
- [ ] Console check: no `rely-stack`, no `ReLy-TrafficSignals` table, no `ReLy-SignalHandler`,
      no `rely-artifacts-…` bucket, no `/aws/lambda/ReLy-SignalHandler` log group
- [ ] **End Lab** in Learner Lab
- [ ] Vercel: **remove `VITE_API_BASE_URL` and redeploy**, so graders opening the hosted app
      see demo data. If it still points at the deleted API, the app opens on
      "Tidak bisa terhubung" and only shows data after tapping "Pakai data demo".

**Submission file**
- [ ] Named exactly `537851_FaizGymnastiarWibawa_CC.pdf` (or `.zip`)
- [ ] Contains the repository link, the video link and the written report
- [ ] No credentials anywhere in the file
