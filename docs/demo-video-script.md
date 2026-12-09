# ReLy — Demo video script (target ~4:30, limit 3–5 min)

Narration is in Indonesian (with English technical terms); stage directions are in English.
About 550 words of narration ≈ 4:30 at a calm pace (~125 words per minute). Cut dead time (page loads, the 15 s
wait in scene 5) in editing.

**Layout tip:** record the screen at 1920×1080. Put the app in a phone-sized window
(390×844, or Chrome DevTools device mode) next to the AWS console, so scenes 3–5 can show
both without switching.

| # | Time | Scene | Rubric |
|---|---|---|---|
| 1 | 0:00–0:30 | Problem and solution | Demo & Understanding |
| 2 | 0:30–1:30 | Architecture and why each service | Architecture Design |
| 3 | 1:30–2:40 | Live app: Rute → Drive → Sinyal → Operator | Application Functionality |
| 4 | 2:40–3:20 | AWS Console walkthrough | AWS Deployment |
| 5 | 3:20–4:05 | Tests: smoke test, failure and recovery | Security & Testing |
| 6 | 4:05–4:30 | Limitations, future work, closing | Demo & Understanding |

---

## 1 · 0:00–0:30 — Problem and solution

**Screen:** title slide or the app's Rute tab (logo, "Rencanakan rute").

**Narasi:**
> Halo, saya Faiz, NIU [NIU]. Ini ReLy, *Real-Time Traffic Signal Insight*. Saat berkendara
> dengan Google Maps, kita tahu rutenya, tetapi tidak tahu lampu lalu lintas di depan sedang
> merah atau hijau. ReLy menampilkan fase dan sisa waktu setiap lampu di rute, memberi saran
> kecepatan supaya sampai saat hijau, dan menyarankan jalan alternatif kalau lampu berikutnya
> merah dan macet. Semua data lalu lintas di sini disimulasikan.

## 2 · 0:30–1:30 — Architecture

**Screen:** `docs/architecture-diagramv2.png` full screen. Point at each part as it is named
(cursor or zoom).

**Narasi:**
> Arsitekturnya *serverless*. Aplikasi, tab Operator, dan *simulator* Python memanggil satu
> *Lambda Function URL* lewat HTTPS. URL ini menjalankan Lambda `ReLy-SignalHandler`, yang
> membaca dan menulis DynamoDB serta mencatat setiap *request* ke CloudWatch.
>
> Lambda dipilih karena tidak butuh server dan tidak ada biaya saat menganggur. DynamoDB
> *on-demand* cocok karena data diakses lewat `signal_id`, dan *conditional write*-nya
> mencegah *simulator* menimpa data operator. Saya memakai *Function URL*, bukan API Gateway,
> karena [**pick one** — A: "API Gateway ditolak IAM di AWS Academy saat saya merancang" ·
> B: "untuk satu fungsi, *Function URL* sudah cukup"]. Akibatnya tidak ada *throttling*
> bawaan, jadi validasi dan *operator key* dicek di Lambda. Semua *resource* dibuat
> CloudFormation dari CloudShell. Learner Lab tidak mengizinkan *role* baru, jadi Lambda
> memakai `LabRole`, yang lebih luas dari *least privilege*.

## 3 · 1:30–2:40 — Live app

**Screen:** the app on live data (header shows `LIVE · SIMULATOR`), simulator terminal visible
on the side.

| Time | Action |
|---|---|
| 1:30 | **Rute**: scroll the route list (Tugu → Kraton), countdowns ticking |
| 1:40 | **Drive**: speed advice card, next-signal ring, "Setelahnya" card |
| 1:52 | **Operator**: key already saved. Edit `YK-TUGU-01` → **MERAH**, *Sisa waktu* **90**, **Macet**, *Rute alternatif* on, *Sumber data* **Manual** → Simpan |
| 2:08 | **Drive** again: red danger banner + detour card ("Buka di Google Maps"). Simulator window shows `YK-TUGU-01: MANUAL override detected` |
| 2:22 | **Sinyal**: filter "Macet", tap a signal → detail sheet (source, last update, confidence) |
| 2:32 | **Operator**: edit `YK-TUGU-01` → *Sumber data* **Simulator** → Simpan (hands it back) |

**Narasi:**
> Ini aplikasinya, tersambung ke API di AWS. Di tab Rute, lampu ditampilkan sesuai urutan
> rute dari Tugu ke Kraton. Hitung mundurnya dihitung dari `phase_ends_at`, waktu akhir fase
> yang disimpan di database. Jadi angkanya tetap benar walaupun aplikasi hanya mengambil
> data setiap lima belas detik.
>
> Di tab Drive ada saran kecepatan. Kalau lampu di depan masih merah, aplikasi menyarankan
> pelan, supaya kita sampai tepat saat hijau dan tidak perlu berhenti.
>
> Sekarang saya masuk sebagai operator. Saya ubah Simpang Tugu menjadi merah dan macet,
> dengan sumber data manual. Di tab Drive langsung muncul peringatan dan saran jalan
> alternatif lewat Google Maps. Di terminal, *simulator* mendapat respons 409 dan berhenti
> mengubah sinyal ini, karena data manual dari operator selalu diutamakan.
>
> Di tab Sinyal ada pencarian, filter, dan detail setiap sinyal. Terakhir, saya kembalikan
> Simpang Tugu ke *simulator*.

## 4 · 2:40–3:20 — AWS Console

**Screen:** AWS console tabs prepared in advance. Account ID hidden (see checklist).

| Time | Tab |
|---|---|
| 2:40 | CloudFormation → `rely-stack` → Resources |
| 2:48 | Lambda → `ReLy-SignalHandler` → Configuration: runtime, role `LabRole`, Function URL, env var **names** (key value blurred/hidden) |
| 3:00 | DynamoDB → `ReLy-TrafficSignals` → Explore items → refresh once: values change |
| 3:10 | CloudWatch → log group → latest stream: JSON lines, a `401` line visible |

**Narasi:**
> Ini *stack* CloudFormation `rely-stack`. Tabel, fungsi, *Function URL*, *permission*, dan
> *log group* semuanya dibuat dari satu *template*. Fungsi Lambda memakai Python 3.12 dan
> `LabRole`. *Operator key* disimpan sebagai *environment variable* dan dimasukkan lewat
> parameter NoEcho, jadi tidak tampil di konsol CloudFormation.
>
> Di DynamoDB terlihat lima sinyal. Saat saya *refresh*, fasenya berubah karena *simulator*
> terus menulis. Di CloudWatch, setiap *request* tercatat sebagai satu baris JSON berisi
> *method*, *path*, status, dan durasi, termasuk *request* yang ditolak dengan 401.

## 5 · 3:20–4:05 — Tests and failure/recovery

**Screen:** CloudShell (smoke test output prepared above the prompt), then the app.

| Time | Action |
|---|---|
| 3:20 | Show `api_smoke_test.py` result: **14/14 checks passed** (run beforehand, scroll up) |
| 3:32 | Run `aws lambda put-function-concurrency --function-name ReLy-SignalHandler --reserved-concurrent-executions 0` |
| 3:38 | App: yellow banner **"Koneksi terputus"**, last data still shown (cut the wait) |
| 3:48 | Run `aws lambda delete-function-concurrency --function-name ReLy-SignalHandler` |
| 3:55 | App: banner gone, countdowns update on their own |

**Narasi:**
> Untuk pengujian, *smoke test* ini memeriksa semua *endpoint* langsung ke AWS, termasuk tiga
> cek keamanan: tanpa *key* ditolak 401, *key* salah ditolak 401, dan membaca data tetap
> bisa tanpa *key*. Hasilnya empat belas dari empat belas lulus.
>
> Sekarang skenario gangguan. Saya set *reserved concurrency* Lambda menjadi nol, artinya
> API mati. Aplikasi tidak *crash*: muncul peringatan "Koneksi terputus" dan data terakhir
> tetap ditampilkan. Setelah batasnya saya hapus, aplikasi pulih sendiri dalam lima belas
> detik tanpa perlu di-*restart*. Bukti uji lainnya, seperti persistensi data dan *rebuild*
> penuh, ada di folder `evidence` di *repository*.

## 6 · 4:05–4:30 — Limitations and closing

**Screen:** README "Limitations and future work" section, or back to the app.

**Narasi:**
> Keterbatasannya: data masih simulasi, *operator key* masih satu kunci bersama dan belum
> per pengguna, dan tidak ada *rate limiting*. Langkah berikutnya adalah login operator
> dengan Amazon Cognito, data lalu lintas nyata, integrasi Google Maps Platform, dan aplikasi
> Android yang desainnya sudah saya buat di Figma. Terima kasih.

---

## Pre-recording checklist

- [ ] Lab started; `bash infrastructure/deploy.sh` done; health check `HTTP 200`
- [ ] `.env` on the PC has the current `RELY_API_URL`, `RELY_OPERATOR_KEY`, `VITE_API_BASE_URL`
- [ ] Simulator running for a few minutes (5 signals registered, phases changing)
- [ ] App on live data: Vercel `VITE_API_BASE_URL` set and redeployed (or `npm run dev`);
      header shows `LIVE · SIMULATOR`; operator key saved on the Operator tab
- [ ] `YK-TUGU-01` back on **Simulator** before you start (scene 3 changes it)
- [ ] Smoke test already run in CloudShell (14/14) and the two concurrency commands typed
      out in a text file to paste
- [ ] Console tabs open: CloudFormation, Lambda, DynamoDB Explore items, CloudWatch stream
- [ ] **Hide the account ID** (top-right menu) and **the full Function URL**; never show the
      key value (Lambda env vars: blur in editing or scroll past)
- [ ] Browser zoom 110–125 % so text is readable; notifications off; bookmarks bar hidden
- [ ] Scene 2: choose line A or B (the API Gateway check in `evidence/TEST-RUNBOOK.md` §0)
- [ ] Mic check; record a 10-second test

## Post-recording checklist

- [ ] Watch it once: length 3–5 min, no key / account ID / full URL visible
- [ ] Upload (YouTube unlisted or Google Drive) and set access to **anyone with the link**;
      test the link in a private window
- [ ] Put the link in the README / submission notes
- [ ] Reserved concurrency removed (`aws lambda get-function-concurrency` returns nothing)
- [ ] Remaining evidence captured (runbook), then cleanup: stop the simulator,
      `bash infrastructure/destroy.sh`, check the consoles (README §6), **End Lab**
