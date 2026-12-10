# ReLy — Informasi Lampu Lalu Lintas Real-Time

ReLy adalah aplikasi web untuk ponsel yang dipakai pengemudi bersama Google Maps. Aplikasi ini
menampilkan:

- **fase dan hitung mundur** setiap lampu lalu lintas di sepanjang rute;
- **peringatan** jika lampu berikutnya **MERAH dan jalan MACET**, lengkap dengan tombol jalan
  alternatif yang membuka Google Maps;
- **saran kecepatan (GLOSA)** agar pengemudi tiba di lampu saat hijau.

Backend dibangun secara serverless di AWS (Lambda Function URL → Lambda → DynamoDB) dan
di-deploy dengan CloudFormation di **AWS Academy Learner Lab**. Sebuah simulator Python
mengirim perubahan fase untuk rute demo Tugu → Kraton, Yogyakarta.

> **Semua data lalu lintas adalah hasil simulasi.** Tidak ada sistem lampu lalu lintas, sistem
> pemerintah kota, atau data lalu lintas langsung yang terhubung. Waktu fase, tingkat kemacetan,
> dan koordinat hanya perkiraan.

**Aplikasi online:** https://cc-re-ly.vercel.app (menampilkan data demo jika URL API belum
diatur; backend AWS hanya menyala selama sesi lab) · **Mata kuliah:** Komputasi Awan, proyek
individu · **Track:** C — Serverless

---

## 1. Arsitektur (as-built)

![Arsitektur ReLy](docs/architecture-diagram.png)

Sumber diagram: [`docs/architecture-diagram-id.drawio`](docs/architecture-diagram-id.drawio)
(dapat dibuka di app.diagrams.net).

Cara kerjanya secara singkat:

1. Tiga klien memanggil satu alamat HTTPS publik, yaitu **Lambda Function URL**.
2. Function URL menjalankan fungsi Lambda **`ReLy-SignalHandler`**.
3. Lambda membaca dan menulis data ke tabel DynamoDB **`ReLy-TrafficSignals`** dengan izin dari
   IAM role `LabRole`.
4. Setiap request dicatat sebagai satu baris log JSON di **CloudWatch Logs**.
5. Semua resource dibuat oleh satu stack **CloudFormation** (`rely-stack`). Stack ini dijalankan
   dari **CloudShell** melalui `infrastructure/deploy.sh`, yang terlebih dahulu mengunggah zip
   kode ke bucket **S3** privat.

| Klien | Fungsinya |
|---|---|
| Aplikasi pengemudi (tab Rute / Drive / Sinyal) | Memanggil `GET /signals` setiap 15 detik, lalu menghitung mundur sendiri dari `phase_ends_at` |
| Tab Operator (di aplikasi yang sama) | Menambah, mengubah, dan menghapus sinyal dengan operator key; data yang dibuat di sini bertanda `MANUAL` |
| Simulator Python (di laptop) | Mendaftarkan 5 sinyal demo, lalu mengirim `PUT ?if_source=SIMULATOR` setiap kali fase berganti |

Keputusan desain utama:

- **Yang disimpan adalah `phase_ends_at` (waktu fase berakhir), bukan sisa detik.** Setiap kali
  data dibaca, Lambda menghitung `remaining_seconds = max(0, ceil(phase_ends_at − sekarang))`.
  Dengan begitu, hitung mundur selalu tepat walaupun data sudah lama ditulis.
- **Penulisan bersyarat (conditional write) di DynamoDB.** `POST` hanya berhasil jika
  `signal_id` belum ada (tidak ada duplikat). `PUT` dari simulator hanya berhasil jika data
  masih bersumber dari `SIMULATOR`. Artinya, perubahan manual dari operator selalu menang:
  simulator menerima `409 SOURCE_CONFLICT` dan melewati sinyal tersebut.
- **Tanpa VPC.** Lambda, DynamoDB, S3, dan CloudWatch adalah layanan regional yang dikelola
  AWS. Satu-satunya pintu masuk publik adalah Function URL (HTTPS).

Penjelasan lebih lengkap: [`docs/architecture.md`](docs/architecture.md) · design brief:
[`docs/design-brief.md`](docs/design-brief.md)

## 2. Layanan AWS yang digunakan

| Layanan | Dipakai untuk | Alasan dan trade-off |
|---|---|---|
| **AWS Lambda** (Python 3.12, 128 MB, 10 detik) | Seluruh logika API: routing, validasi, cek operator key, CRUD, logging | Tidak perlu mengelola server dan tidak ada biaya saat tidak dipakai; lalu lintas request kecil dan datang sesekali. Dibanding **EC2**: ada cold start dan batas waktu 10 detik, tetapi API ini tidak pernah mendekati batas itu. |
| **Lambda Function URL** (`AuthType NONE`, CORS) | Alamat HTTPS publik | Satu fungsi cukup dengan satu URL, tanpa layanan atau biaya tambahan. API Gateway ditolak di lingkungan AWS Academy tempat desain ini pertama dibuat (IAM policy simulator, 26 Nov 2026). Dibanding **API Gateway**: tidak ada usage plan, throttling, validasi request, atau authorizer bawaan, sehingga autentikasi dan validasi ditangani di dalam Lambda. |
| **Amazon DynamoDB** (on-demand, PK `signal_id`) | Menyimpan data `TrafficSignal` | Data diakses berdasarkan id, jadi cocok dengan key-value. Mode on-demand membuat biaya hampir nol saat tidak dipakai. Conditional write menjamin aturan "tidak ada duplikat" dan "simulator tidak boleh menimpa data manual". Dibanding **RDS**: tidak ada SQL join atau query bebas, dan `GET /signals` memakai Scan (masih wajar untuk puluhan data). |
| **Amazon CloudWatch Logs** (retensi 7 hari) | Satu baris JSON per request (method, path, status, durasi, request id) | Sudah terintegrasi dengan Lambda; dipakai untuk debugging dan bukti pengujian. Retensi pendek menjaga biaya mendekati nol. |
| **Amazon S3** (bucket privat `rely-artifacts-<account>-<region>`) | Menyimpan zip kode Lambda saat deployment | CloudFormation membutuhkan paket kode di S3. Akses publik diblokir. |
| **AWS CloudFormation** (`rely-stack`) | Membuat tabel, fungsi, URL, izin, dan log group | Infrastructure as code: seluruh backend bisa dibangun ulang dengan satu perintah dalam ±2 menit. |
| **AWS IAM — `LabRole`** | Execution role Lambda dan service role CloudFormation | Learner Lab tidak mengizinkan pembuatan IAM role baru, jadi dipakai `LabRole` bawaan. **Keterbatasan:** izinnya lebih luas dari prinsip least privilege; kebijakan ideal yang lebih sempit dijelaskan di `docs/architecture.md` §3. |
| **AWS CloudShell** | Menjalankan `deploy.sh`, `destroy.sh`, dan smoke test | Sudah login sebagai pengguna lab, jadi tidak perlu menyimpan access key di laptop. |

Di luar AWS: **Vercel** meng-hosting hasil build frontend; **Google Maps** hanya dibuka lewat
deep link (tanpa API key Maps).

Biaya pada skala prototipe praktis nol: tidak ada server, tabel on-demand, dan hanya beberapa
ribu request per sesi.

## 3. Endpoint API

Base URL adalah Function URL yang dicetak oleh `deploy.sh`. URL ini disimpan di file `.env`
yang tidak masuk Git dan tidak pernah di-commit. Format data JSON melalui HTTPS. Spesifikasi
lengkap: [`docs/api-specification.md`](docs/api-specification.md).

| Method & path | Akses | Fungsi | Respons |
|---|---|---|---|
| `GET /` | publik | Cek kesehatan layanan | `200 {service, status, time}` |
| `GET /signals` | publik | Daftar semua sinyal | `200 {items, count, generated_at}` |
| `GET /signals/{id}` | publik | Membaca satu sinyal | `200` · `400` · `404` |
| `POST /signals` | `x-operator-key` | Menambah sinyal | `201` · `400` · `401` · `409 ALREADY_EXISTS` |
| `PUT /signals/{id}[?if_source=MANUAL\|SIMULATOR]` | `x-operator-key` | Mengubah sebagian data; opsional dengan syarat sumber data | `200` · `400` · `401` · `404` · `409 SOURCE_CONFLICT` |
| `DELETE /signals/{id}` | `x-operator-key` | Menghapus sinyal | `200 {deleted}` · `400` · `401` · `404` |

Semua error memakai satu format: `{"error": {"code", "message", "details"}}`. Error `500`
hanya menampilkan request id; detailnya dicatat di CloudWatch.

## 4. Keamanan

- **Mengubah data wajib memakai operator key.** Untuk `POST`, `PUT`, dan `DELETE`, header
  `x-operator-key` dibandingkan dengan `OPERATOR_KEY` milik Lambda (perbandingan constant-time).
  Jika key kosong atau salah, server membalas `401 UNAUTHORIZED`. Membaca data tetap publik
  karena isinya data simulasi untuk pengemudi.
- **Tempat penyimpanan key:** key dibuat oleh `deploy.sh` (`openssl rand -hex 24`) atau diambil
  dari `RELY_OPERATOR_KEY`, lalu dikirim ke CloudFormation sebagai parameter `NoEcho` sehingga
  tidak tampil di console. Di komputer lokal, key hanya ada di `.env` yang tidak masuk Git
  (dipakai simulator dan smoke test). Di aplikasi web, operator mengetik key di tab Operator;
  key disimpan di `sessionStorage` dan tidak pernah masuk ke bundle JavaScript.
- **Tidak ada kredensial AWS di klien mana pun.** Hanya Lambda yang mengakses DynamoDB, melalui
  `LabRole`.
- **Validasi input:** tipe data, rentang nilai, enum, format id, dan field yang tidak dikenal
  dicek; jika salah, server membalas `400` beserta detailnya.
- **Lambda hanya bisa dipanggil lewat URL-nya** (`InvokedViaFunctionUrl: true`) dan hanya
  melalui HTTPS.
- **Rahasia tidak pernah di-commit:** `.env`, `.env.*`, key, dan output deployment tercantum di
  `.gitignore`.

Keterbatasan yang perlu diakui: satu key bersama bukan autentikasi per pengguna, dan tanpa API
Gateway tidak ada pembatasan jumlah request (rate limiting). Langkah lanjutannya adalah login
operator dengan Amazon Cognito, `AuthType: AWS_IAM` dengan request bertanda tangan SigV4 untuk
simulator, dan throttling.

## 5. Deployment (AWS Academy Learner Lab)

1. Buka Canvas → **AWS Academy Learner Lab** pada mata kuliah → **Launch AWS Academy Learner
   Lab** → **Start Lab**. Setelah indikator berwarna hijau, klik **AWS** untuk membuka console.
2. Pastikan region **N. Virginia (us-east-1)**, lalu buka **CloudShell**.
3. Ambil kode dan jalankan deployment:
   ```bash
   git clone https://github.com/faizwibawa/CC_ReLy.git   # atau: cd CC_ReLy && git pull
   cd CC_ReLy
   bash infrastructure/deploy.sh
   ```
   Script ini mencari `LabRole`, membuat bucket artefak privat, membuat zip `backend/src`,
   men-deploy `infrastructure/template.yaml` sebagai `rely-stack`, menjalankan health check
   (`HTTP 200`), lalu mencetak dua baris:
   ```
   RELY_API_URL=https://<url-id>.lambda-url.us-east-1.on.aws
   RELY_OPERATOR_KEY=<48 karakter hex>
   ```
   Agar key tetap sama setiap deploy ulang, jalankan
   `RELY_OPERATOR_KEY=<key Anda> bash infrastructure/deploy.sh`; jika tidak, key baru dibuat
   setiap kali. Opsional: `RELY_ALLOWED_ORIGIN=https://cc-re-ly.vercel.app` membatasi CORS
   hanya untuk aplikasi yang di-hosting.
4. Smoke test (di CloudShell atau di PC):
   ```bash
   export RELY_API_URL=... RELY_OPERATOR_KEY=...
   python3 backend/tests/api_smoke_test.py      # hasil yang diharapkan: 14/14 PASS
   ```
5. Di PC: salin `.env.example` menjadi `.env`, lalu isi `RELY_API_URL`, `RELY_OPERATOR_KEY`,
   dan `VITE_API_BASE_URL` (URL yang sama). Jalankan simulator:
   ```bash
   python simulator/simulator.py
   ```
6. Frontend: jalankan `npm run dev` di lokal, atau isi `VITE_API_BASE_URL` di environment
   variable proyek Vercel lalu redeploy. Buka tab **Operator** dan tempel operator key agar
   bisa mengubah data.

Membangun ulang dari awal (`destroy.sh` lalu `deploy.sh`) menghasilkan Function URL **baru**,
jadi perbarui `.env` dan variabel di Vercel setelahnya.

## 6. Cleanup (menghapus resource)

Jalankan di CloudShell setelah bukti pengujian dan video demo selesai direkam:

```bash
bash infrastructure/destroy.sh
```

Script ini menghapus stack CloudFormation `rely-stack` (beserta tabel DynamoDB, fungsi Lambda,
Function URL, kedua izin invoke, dan log group), lalu mengosongkan dan menghapus bucket
`rely-artifacts-<account>-us-east-1`. Terakhir, script menampilkan tabel dan fungsi `ReLy*`
yang masih tersisa (output kosong berarti sudah bersih).

Lalu periksa di console:
- [ ] CloudFormation: `rely-stack` sudah hilang (atau berstatus `DELETE_COMPLETE`)
- [ ] DynamoDB: tidak ada tabel `ReLy-TrafficSignals`
- [ ] Lambda: tidak ada `ReLy-SignalHandler`
- [ ] S3: tidak ada bucket `rely-artifacts-…`
- [ ] CloudWatch → Log groups: tidak ada `/aws/lambda/ReLy-SignalHandler` (hapus manual jika
      Lambda membuatnya lagi setelah stack dihapus)
- [ ] Hentikan simulator, hapus `VITE_API_BASE_URL` dari Vercel lalu redeploy (aplikasi kembali
      menampilkan data demo), dan klik **End Lab** di Learner Lab.

Tabel memakai `DeletionPolicy: Delete`, sehingga datanya ikut terhapus bersama stack. Ini
pilihan yang disengaja untuk prototipe; untuk produksi sebaiknya memakai
`DeletionPolicy: Retain` dan point-in-time recovery.

## 7. Pengujian

| Pengujian | Cara | Bukti |
|---|---|---|
| Unit test (24) | `python -m unittest discover -s backend/tests -p "test_*.py"`, termasuk tes DynamoDB dengan moto | [`evidence/`](evidence/) |
| Smoke test API live (14 pengecekan) | `backend/tests/api_smoke_test.py` terhadap Function URL | [`evidence/`](evidence/) |
| Fungsionalitas, persistensi, keamanan, kegagalan/pemulihan | Langkah demi langkah di [`evidence/TEST-RUNBOOK.md`](evidence/TEST-RUNBOOK.md) | [`evidence/README.md`](evidence/README.md) |

## 8. Pengembangan lokal

```bash
npm install
npm run dev              # http://localhost:5173 (data demo jika VITE_API_BASE_URL belum diatur)
npm run build            # tsc -b + build produksi
```

Backend tanpa AWS — handler Lambda yang sama dengan penyimpanan di memori:

```bash
OPERATOR_KEY=<minimal 16 karakter> python backend/local_server.py   # http://127.0.0.1:8787
RELY_API_URL=http://127.0.0.1:8787 RELY_OPERATOR_KEY=<key yang sama> python simulator/simulator.py
```

Kosongkan `OPERATOR_KEY` agar penulisan data tidak memerlukan key selama pengembangan lokal.
Arahkan aplikasi ke API lokal dengan `VITE_API_BASE_URL=http://127.0.0.1:8787` di `.env.local`.

Menjalankan tes:

```bash
pip install -r backend/requirements-dev.txt     # boto3 + moto[dynamodb]
python -m unittest discover -s backend/tests -p "test_*.py"
```

## 9. Fitur aplikasi

- **Rute** — rute demo Tugu → Kraton; sinyal ditampilkan sesuai urutan rute beserta fase,
  hitung mundur, dan tingkat kemacetan; tombol "Mulai Drive" dan "Buka di Google Maps".
- **Drive** — kartu saran kecepatan (misalnya "Pelankan ke 43 km/h"), lampu berikutnya dengan
  cincin hitung mundur, jarak dan tingkat keyakinan, pratinjau "Setelahnya", banner bahaya dan
  jalan alternatif saat MERAH + Macet, serta umpan balik suara dan getar.
- **Sinyal** — pencarian dan chip filter; ketuk sinyal untuk melihat detailnya.
- **Operator** — operator key, sakelar data demo, tambah / ubah / hapus sinyal.

Tampilan mengikuti desain Figma "ReLy Android Ver" (awalnya dibuat dengan Figma Make). Teks
aplikasi berbahasa Indonesia dengan istilah teknis berbahasa Inggris.

## 10. Struktur proyek

```
src/                     React 18 + TypeScript + Vite 6 + Tailwind 3
  App.tsx                Layar (Rute, Drive, Sinyal, Operator) dan state aplikasi
  components/ui.tsx      Chip, lampu lalu lintas, cincin hitung mundur, sheet, sakelar, …
  components/Logo.tsx    Logo ReLy
  api/signals.ts         Klien REST (mengirim x-operator-key saat menulis data)
  lib/glosa.ts           Saran kecepatan dan perhitungan jarak
  lib/feedback.ts        Suara (id-ID) dan getar
  lib/maps.ts            Deep link Google Maps
  mockData.ts            Data demo untuk mode offline
backend/
  src/handler.py         Entry point Lambda: routing, autentikasi, error, log JSON
  src/repository.py      Repository DynamoDB + repository di memori (pengembangan lokal)
  src/validation.py      Validasi input
  tests/                 Unit test, tes DynamoDB dengan moto, smoke test live
  local_server.py        Menjalankan handler di lokal pada port 8787
simulator/
  simulator.py           Simulator perubahan fase berbasis event (hanya pustaka standar)
  signals_seed.json      5 sinyal di Yogyakarta dan urutan rutenya
infrastructure/
  template.yaml          CloudFormation: DynamoDB, Lambda, Function URL, izin, log
  deploy.sh / destroy.sh Deploy dan cleanup dari CloudShell
  deployment-plan.md     Daftar resource, checklist, rollback
docs/                    Spesifikasi API, arsitektur, design brief, diagram
evidence/                Bukti pengujian dan test runbook
```

## 11. Keterbatasan dan pengembangan selanjutnya

- **Hanya data simulasi**; data nyata memerlukan feed lalu lintas kota atau koneksi ke
  pengendali lampu.
- **Ringkasan rute masih teks demo** (waktu, jarak, "Via Jl. Malioboro"); belum ada mesin
  routing atau Maps API. Jarak memakai nilai demo tetap jika GPS tidak berada di sekitar
  Yogyakarta.
- **Satu operator key bersama**, bukan autentikasi per pengguna; **tidak ada rate limiting**
  tanpa API Gateway.
- **Izin `LabRole` terlalu luas** (Learner Lab tidak mengizinkan pembuatan role).
- **`GET /signals` memakai Scan**; untuk skala besar perlu pagination dan indeks lokasi
  (misalnya GSI per area).
- **Data hilang saat `destroy.sh`** dijalankan (tabel ikut terhapus bersama stack).
- Rencana: klien Android (sudah didesain di Figma), login dengan Cognito, data lalu lintas
  nyata, dan integrasi Google Maps Platform.
