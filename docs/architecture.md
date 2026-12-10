# ReLy — Arsitektur (Track C · Serverless, as-built)

![Arsitektur ReLy](architecture-diagram.png)

*Semua data lalu lintas adalah hasil simulasi.*

## Status saat ini (10 Desember 2026)

| Bagian | Status |
|---|---|
| Kode backend (Lambda), template CloudFormation, script deploy/destroy | Selesai |
| Unit test (24) dan smoke test API (14 pengecekan) | Lulus saat dijalankan di lokal terhadap handler yang sama |
| Aplikasi web di Vercel (https://cc-re-ly.vercel.app) | Online; menampilkan data demo selama URL API belum diatur |
| Deployment ke AWS Academy Learner Lab | Dijalankan saat sesi pengujian dengan [`evidence/TEST-RUNBOOK.md`](../evidence/TEST-RUNBOOK.md) |
| Bukti pengujian di AWS | Dicatat di [`evidence/README.md`](../evidence/README.md) |
| Resource AWS | Dihapus dengan `destroy.sh` setelah bukti dan video demo selesai |

Diagram di atas sudah sesuai dengan sistem yang dibangun: tab Operator dan header
`x-operator-key` untuk menulis data sudah tergambar di dalamnya.

## 1. Komponen

| Komponen | Lokasi | Tanggung jawab |
|---|---|---|
| Aplikasi web ReLy | Ponsel pengemudi (browser), di-hosting di Vercel | Tab Rute / Drive / Sinyal; memanggil `GET /signals` setiap 15 detik, menghitung mundur sendiri, memberi saran kecepatan, memberi peringatan saat MERAH + MACET, dan membuka jalan alternatif lewat deep link Google Maps |
| Tab Operator | Di aplikasi yang sama | Menambah, mengubah, dan menghapus sinyal secara manual dengan operator key; data baru bertanda `data_source = MANUAL` |
| Simulator Python | PC developer | Mendaftarkan 5 sinyal demo sekali, lalu mengirim `PUT` setiap kali fase berganti (dengan operator key) |
| **Lambda Function URL** | AWS | Alamat HTTPS publik + CORS (dipakai sebagai pengganti API Gateway, lihat §5) |
| **AWS Lambda `ReLy-SignalHandler`** | AWS | Routing, cek operator key, validasi input, format error, menghitung `remaining_seconds` dari `phase_ends_at`, log JSON |
| **Amazon DynamoDB `ReLy-TrafficSignals`** | AWS | Menyimpan data `TrafficSignal`; partition key `signal_id`; mode on-demand; penulisan bersyarat |
| **IAM `LabRole`** | AWS | Execution role untuk Lambda dan service role untuk CloudFormation; memberi akses ke DynamoDB dan Logs |
| **Amazon CloudWatch Logs** | AWS | Log group `/aws/lambda/ReLy-SignalHandler`, retensi 7 hari |
| Amazon S3 (privat) | AWS | Menyimpan paket kode Lambda saat deployment |
| AWS CloudFormation `rely-stack` | AWS | Membuat semua resource dari `infrastructure/template.yaml` |
| AWS CloudShell | AWS | Menjalankan `deploy.sh` / `destroy.sh` dengan kredensial pengguna lab |
| Google Maps | Di luar AWS | Hanya dibuka lewat deep link; tidak memakai Maps API |

## 2. Alur request dan data

```mermaid
sequenceDiagram
    participant App as Aplikasi pengemudi / Tab Operator
    participant Sim as Simulator (lokal)
    participant URL as Lambda Function URL
    participant L as Lambda ReLy-SignalHandler
    participant DB as DynamoDB ReLy-TrafficSignals
    participant CW as CloudWatch Logs
    App->>URL: GET /signals (tiap 15 detik, tanpa key)
    URL->>L: invoke (event 2.0)
    L->>DB: Scan
    DB-->>L: items
    L->>CW: log request (JSON)
    L-->>App: 200 {items}, remaining_seconds dihitung saat itu
    App->>URL: POST/PUT/DELETE + x-operator-key (tab Operator)
    URL->>L: invoke
    L-->>App: 401 jika key kosong/salah, selain itu penulisan bersyarat → 201/200
    Sim->>URL: GET /signals/{id} → 404 → POST /signals (hanya saat pertama kali)
    Sim->>URL: PUT /signals/{id}?if_source=SIMULATOR + x-operator-key
    URL->>L: invoke
    L->>DB: UpdateItem JIKA data_source = SIMULATOR
    DB-->>L: berhasil / ConditionalCheckFailed
    L-->>Sim: 200, atau 409 SOURCE_CONFLICT (diubah operator → simulator melewatinya)
```

Ringkasnya:

1. Aplikasi membaca semua sinyal setiap 15 detik tanpa key.
2. Lambda tidak menyimpan sisa detik. Yang disimpan adalah `phase_ends_at` (waktu fase
   berakhir), dan sisa detik dihitung ulang setiap kali data dibaca, jadi hitung mundur
   selalu tepat.
3. Operator dan simulator hanya bisa mengubah data jika membawa operator key yang benar.
4. Jika operator sudah mengubah sebuah sinyal secara manual, simulator tidak bisa menimpanya.
   Simulator menerima `409 SOURCE_CONFLICT` dan melewati sinyal itu.

## 3. Desain IAM dan keamanan

- **Dua identitas.** Identitas console pengguna lab (`voclabs`) dipakai untuk deploy dari
  CloudShell. Execution role Lambda (`LabRole`) dipakai untuk membaca dan menulis data. Klien
  tidak pernah memegang access key AWS.
- **Bukti izin (IAM policy simulator, 26 Nov 2026, di lingkungan AWS Academy tempat desain ini
  dimulai):** identitas console *ditolak* untuk `dynamodb:CreateTable/PutItem` dan
  `apigateway:POST`. `LabRole` *diizinkan* membuat, membaca, dan menulis DynamoDB serta Logs,
  tetapi juga ditolak untuk `apigateway:POST`. CloudFormation tercantum di trust policy
  `LabRole`, sehingga stack di-deploy dengan `--role-arn LabRole`.
- **Least privilege — keterbatasan yang diakui.** Learner Lab tidak mengizinkan pembuatan IAM
  role, sehingga Lambda tidak bisa diberi role yang hanya mengakses satu tabel. Di akun AWS
  biasa, kebijakan idealnya adalah `dynamodb:GetItem, PutItem, UpdateItem, DeleteItem, Scan`
  pada ARN tabel ini saja, dan `logs:CreateLogStream, PutLogEvents` pada log group fungsi ini
  saja.
- **Perlindungan endpoint:**
  - Membaca data (`GET`) bersifat publik karena datanya simulasi dan ditujukan untuk
    pengemudi.
  - Mengubah data (`POST`/`PUT`/`DELETE` pada `/signals…`) wajib menyertakan header
    `x-operator-key`. Lambda membandingkannya dengan `OPERATOR_KEY` memakai
    `hmac.compare_digest` dan langsung membalas `401 UNAUTHORIZED` sebelum validasi atau akses
    database.
  - Key adalah parameter CloudFormation `NoEcho` (`OperatorKey`, minimal 16 karakter) yang
    dibuat oleh `deploy.sh`. Di komputer lokal, key hanya disimpan di `.env` yang tidak masuk
    Git. Operator mengetik key di aplikasi, dan aplikasi menyimpannya di `sessionStorage`
    (tidak pernah masuk ke bundle JavaScript).
  - Lainnya: validasi input yang ketat, penulisan bersyarat yang atomik, Lambda hanya bisa
    dipanggil lewat URL-nya (`InvokedViaFunctionUrl`), hanya HTTPS, CORS dibatasi pada
    `GET/POST/PUT/DELETE` + header `content-type, x-operator-key`, dan bucket kode yang privat.
- **Trade-off:** satu key bersama bukan autentikasi per pengguna, dan tidak ada rate limiting.
  Langkah berikutnya: login operator dengan Amazon Cognito, `AuthType: AWS_IAM` dengan SigV4
  untuk simulator, serta throttling melalui usage plan API Gateway atau AWS WAF.

## 4. Pertimbangan jaringan

- Tidak perlu VPC, subnet, security group, atau NAT. Lambda, DynamoDB, S3, dan CloudWatch
  adalah layanan regional yang dikelola AWS, dan Lambda mengakses DynamoDB melalui jaringan
  internal AWS.
- Satu-satunya pintu masuk publik adalah Function URL (HTTPS/TLS). Tidak ada port terbuka yang
  menunggu koneksi.
- Region dikunci di `us-east-1`.

## 5. Pilihan layanan dan trade-off

| Kebutuhan | Dipilih | Alternatif | Alasan |
|---|---|---|---|
| API HTTPS | Lambda Function URL | API Gateway | API Gateway ditolak oleh IAM policy simulator di lingkungan awal desain; Function URL sudah cukup untuk satu fungsi dan tanpa biaya tambahan. Yang hilang: throttling, usage plan, authorizer, dan validasi request bawaan. |
| Komputasi | Lambda | EC2 / container (ECR juga ditolak) | Tidak ada server yang perlu di-patch, tidak ada biaya saat menganggur, dan otomatis menyesuaikan jumlah request. Yang hilang: proses berdurasi panjang (tidak dibutuhkan). |
| Database | DynamoDB on-demand | RDS | Akses key-value berdasarkan `signal_id`, penulisan bersyarat yang atomik, biaya hampir nol saat menganggur, tanpa VPC. Yang hilang: query SQL; `GET /signals` memakai Scan. |
| Deployment | CloudFormation dari CloudShell | Klik manual di console | Bisa diulang: seluruh backend dibangun ulang dalam ±2 menit. |
| Identitas | `LabRole` | Role khusus dengan izin sempit | Learner Lab tidak mengizinkan pembuatan role. |

## 6. Keterbatasan

- Membangun ulang dari awal (`destroy.sh` + `deploy.sh`) menghasilkan Function URL baru dan
  tabel kosong; simulator akan mendaftarkan ulang 5 sinyal demo.
- Tanpa API Gateway, tidak ada usage plan atau throttling; autentikasi memakai satu operator
  key bersama, bukan per pengguna.
- Belum ada data lalu lintas nyata, mesin routing, atau integrasi Google Maps Platform
  (rencana pengembangan).

## 7. Biaya dan kompleksitas

| Item | Perkiraan (skala prototipe) |
|---|---|
| Lambda | ±10–20 request/menit saat simulator berjalan → < US$0,01 per sesi |
| DynamoDB on-demand | beberapa ribu baca/tulis kecil per sesi → < US$0,01 |
| CloudWatch Logs, S3 | data berukuran KB–MB → dapat diabaikan |
| Biaya saat menganggur | ±0 (tanpa server; tabel on-demand) |

Kompleksitasnya rendah: satu fungsi, satu tabel, satu template; tanpa server, VPC, atau
container.
