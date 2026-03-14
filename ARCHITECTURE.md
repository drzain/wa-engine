# Dokumen Arsitektur Aplikasi

## 1. Ringkasan

Repositori ini adalah sistem **WhatsApp Blast Engine** yang terdiri dari:

- Backend API berbasis Node.js + Express
- Frontend admin dashboard berbasis Next.js
- Worker thread untuk parsing file Excel
- Kafka producer dan consumer untuk pipeline pengiriman pesan
- Webhook receiver untuk callback dari Meta WhatsApp
- Database MySQL sebagai sumber data operasional, audit, inbox, dan reporting

Tujuan sistem:

- Mengelola upload data target broadcast
- Menyimpan queue pengiriman pesan
- Mengirim pesan WhatsApp melalui Meta API atau mock API
- Menerima webhook status delivery dan incoming message
- Menyediakan dashboard monitoring, inbox CS, template management, dan RBAC

## 2. Gambaran Arsitektur Tingkat Tinggi

```text
+-------------------+
| Next.js Frontend  |
| Admin Dashboard   |
+---------+---------+
          |
          v
+-------------------+
| REST API          |
| api.js            |
| Auth + RBAC       |
| Upload + Inbox    |
+---------+---------+
          |
          v
+-------------------+        +-------------------+
| MySQL             |<------>| webhook.js        |
| Operational Data  |        | Meta Webhook      |
| Reporting Data    |        | Incoming + Status |
+---------+---------+        +-------------------+
          ^
          |
          v
+-------------------+        +-------------------+        +-------------------+
| producer.js       |------->| Kafka Topic       |------->| consumer.js       |
| Queue Poller      |        | Message Bus       |        | Send to Meta API  |
+-------------------+        +-------------------+        +-------------------+
                                                                  |
                                                                  v
                                                        +-------------------+
                                                        | Meta API / Mock   |
                                                        +-------------------+
```

## 3. Komponen Utama

### 3.1 Frontend

Lokasi:

- [engine-wa-frontend/src/app/login/page.tsx](/c:/laragon/www/engine_wa/engine-wa-frontend/src/app/login/page.tsx)
- [engine-wa-frontend/src/app/dashboard/layout.tsx](/c:/laragon/www/engine_wa/engine-wa-frontend/src/app/dashboard/layout.tsx)
- [engine-wa-frontend/src/app/dashboard/page.tsx](/c:/laragon/www/engine_wa/engine-wa-frontend/src/app/dashboard/page.tsx)
- [engine-wa-frontend/src/app/dashboard/upload/page.tsx](/c:/laragon/www/engine_wa/engine-wa-frontend/src/app/dashboard/upload/page.tsx)
- [engine-wa-frontend/src/app/dashboard/inbox/page.tsx](/c:/laragon/www/engine_wa/engine-wa-frontend/src/app/dashboard/inbox/page.tsx)
- [engine-wa-frontend/src/app/dashboard/templates/page.tsx](/c:/laragon/www/engine_wa/engine-wa-frontend/src/app/dashboard/templates/page.tsx)
- [engine-wa-frontend/src/app/dashboard/users/page.tsx](/c:/laragon/www/engine_wa/engine-wa-frontend/src/app/dashboard/users/page.tsx)
- [engine-wa-frontend/src/app/dashboard/roles/page.tsx](/c:/laragon/www/engine_wa/engine-wa-frontend/src/app/dashboard/roles/page.tsx)
- [engine-wa-frontend/src/lib/api.ts](/c:/laragon/www/engine_wa/engine-wa-frontend/src/lib/api.ts)

Fungsi utama:

- Login pengguna
- Menyimpan token JWT di cookie browser
- Menampilkan modul berdasarkan permission dari token
- Mengakses REST API backend untuk dashboard, upload, inbox, templates, users, dan roles

### 3.2 Backend API

Lokasi:

- [api.js](/c:/laragon/www/engine_wa/api.js)

Tanggung jawab:

- Autentikasi login berbasis JWT
- RBAC berbasis `permissions`
- API dashboard/report summary
- API template management
- API upload file broadcast
- API batch monitoring dan start/stop batch
- API user, role, client
- API inbox dan reply CS

### 3.3 Worker Thread Excel Parser

Lokasi:

- [workers/excelParser.js](/c:/laragon/www/engine_wa/workers/excelParser.js)

Tanggung jawab:

- Parsing file Excel di thread terpisah
- Mengekstrak nomor WA dan parameter pesan
- Membentuk array data siap insert ke `wa_messages` dan `wa_queue`

Tujuan desain:

- Menghindari blocking event loop API saat file besar diproses

### 3.4 Kafka Producer

Lokasi:

- [producer.js](/c:/laragon/www/engine_wa/producer.js)

Tanggung jawab:

- Polling tabel `wa_queue`
- Mengklaim pesan dengan status `pending`
- Mengambil data pesan dari `wa_messages`
- Mengirim batch pesan ke Kafka topic
- Mencatat log producer ke `wa_producer_logs`

### 3.5 Kafka Consumer

Lokasi:

- [consumer.js](/c:/laragon/www/engine_wa/consumer.js)

Tanggung jawab:

- Membaca pesan dari Kafka
- Membangun payload WhatsApp text/template
- Melakukan rate limiting dan concurrency control
- Mengirim ke Meta API atau mock API
- Menulis hasil ke:
  - `wa_sent_log`
  - `wa_error_log`
  - `wa_queue`
  - `wa_batches`

### 3.6 Webhook Receiver

Lokasi:

- [webhook.js](/c:/laragon/www/engine_wa/webhook.js)

Tanggung jawab:

- Verifikasi webhook Meta
- Menerima status delivery message
- Menerima incoming message customer
- Menerima template status update
- Menerima account alert
- Menyimpan raw payload webhook
- Menyediakan endpoint reporting dan maintenance

### 3.7 Database Layer

Lokasi:

- [models/db.js](/c:/laragon/www/engine_wa/models/db.js)

Tanggung jawab:

- Membuat MySQL connection pool
- Menyediakan helper query biasa
- Menyediakan koneksi transaksi

### 3.8 Logging

Lokasi:

- [services/loggerService.js](/c:/laragon/www/engine_wa/services/loggerService.js)

Tanggung jawab:

- Logging ke console
- Rotasi log harian ke folder `logs`

## 4. Alur Bisnis Utama

### 4.1 Login dan Akses Dashboard

1. User login dari frontend.
2. Frontend memanggil `POST /api/auth/login`.
3. Backend memverifikasi user dan password hash.
4. Backend mengembalikan JWT berisi user dan permissions.
5. Frontend menyimpan token dan user di cookie.
6. Dashboard menampilkan menu berdasarkan `permissions`.

### 4.2 Upload Broadcast

1. User mengunggah file Excel/CSV dari halaman upload.
2. API menerima file melalui Multer memory storage.
3. API membuat placeholder batch di `wa_batches` dengan status `uploading`.
4. API langsung mengembalikan HTTP 202 ke frontend.
5. Background process menjalankan worker thread parser.
6. Worker membaca file dan membentuk row pesan.
7. API melakukan bulk insert ke:
   - `wa_messages`
   - `wa_queue`
8. Batch diubah menjadi `paused`.
9. Frontend melakukan polling `GET /api/batches`.

### 4.3 Pengiriman Pesan

1. User menekan start batch.
2. API mengubah batch menjadi `running`.
3. Producer melakukan polling queue berkala.
4. Producer mengklaim pesan `pending`.
5. Producer mengirim payload ke Kafka topic.
6. Consumer membaca pesan dari Kafka.
7. Consumer memanggil Meta API atau mock API.
8. Jika sukses:
   - insert `wa_sent_log`
   - update `wa_queue` menjadi `sent`
   - increment `wa_batches.sent_count`
9. Jika gagal:
   - insert `wa_error_log`
   - retry atau tandai `failed`
   - increment `wa_batches.failed_count` saat gagal permanen

### 4.4 Webhook Delivery Status

1. Meta memanggil `POST /webhook`.
2. Webhook server menyimpan raw payload ke `wa_webhook_log`.
3. Status event dimasukkan ke buffer memory.
4. Buffer di-flush berkala ke `wa_message_status`.
5. Jika status `failed`, `wa_queue` bisa ditandai `failed`.

### 4.5 Incoming Message dan Inbox CS

1. Customer mengirim pesan ke nomor WhatsApp bisnis.
2. Meta mengirim event webhook `messages`.
3. Webhook server menyimpan pesan ke `wa_incoming_message`.
4. Frontend inbox membaca thread dan histori pesan dari API.
5. CS dapat membalas dari dashboard.
6. Balasan dimasukkan ke `wa_messages` dan `wa_queue`, lalu ikut pipeline pengiriman biasa.

### 4.6 Reporting dan Maintenance

1. Job maintenance dijalankan melalui endpoint `/cron/maintenance`.
2. Sistem menghitung agregasi H-1 ke `wa_report_daily`.
3. Sistem memindahkan data lama ke `wa_messages_history`.
4. Dashboard membaca summary dari data agregat.

## 5. Tabel Data Kunci

### Operasional Blast

- `wa_messages`
- `wa_queue`
- `wa_sent_log`
- `wa_error_log`
- `wa_batches`
- `wa_producer_logs`

### Webhook dan Inbox

- `wa_webhook_log`
- `wa_message_status`
- `wa_incoming_message`
- `wa_template_status`
- `wa_account_alert`

### Reporting dan Arsip

- `wa_report_daily`
- `wa_messages_history`

### Akses dan RBAC

- `wa_users`
- `wa_roles`
- `wa_clients`

## 6. Boundary dan Integrasi

### Integrasi Eksternal

- Meta WhatsApp API
- Meta Webhook Callback
- Kafka broker

### Integrasi Internal

- Frontend ke REST API
- API ke MySQL
- Producer ke Kafka
- Consumer ke Meta API
- Webhook ke MySQL

## 7. Karakteristik Desain

### Kelebihan yang Terlihat

- Pemisahan concern cukup jelas antar service
- Upload file dibuat asynchronous
- Parsing Excel dipindah ke worker thread
- Consumer memiliki rate limiter dan concurrency pool
- Webhook status memakai buffer untuk menurunkan beban write
- Logging harian sudah tersedia

### Konsekuensi Desain

- Ada banyak proses terpisah yang harus berjalan bersamaan
- Konsistensi schema database sangat penting
- Monitoring dan observability antar service perlu kuat
- Multi-tenant security perlu disiplin di semua endpoint

## 8. Daftar Proses yang Perlu Dijalankan

Berdasarkan [package.json](/c:/laragon/www/engine_wa/package.json), service yang tersedia:

- `npm run api`
- `npm run webhook`
- `npm run producer`
- `npm run consumer`
- `npm run mock-api`
- `npm run dev:all`

Secara operasional, mode minimal biasanya membutuhkan:

- API server
- Webhook server
- Producer
- Consumer
- Kafka broker
- MySQL

## 9. Risiko Arsitektural Saat Ini

- Ketergantungan antar migration SQL belum konsisten
- Beberapa endpoint sensitif masih terbuka tanpa auth
- Kontrol akses client belum merata di seluruh modul
- Penyimpanan token masih di sisi browser yang bisa diakses JavaScript
- Graceful shutdown webhook belum menjamin flush terakhir buffer

## 10. Rekomendasi Evolusi Arsitektur

### Jangka Pendek

- Sinkronkan seluruh migration dengan implementasi kode
- Tambahkan auth untuk endpoint webhook reporting dan maintenance internal
- Terapkan tenant filter di semua endpoint batch dan inbox
- Perbaiki model status queue agar konsisten dengan schema

### Jangka Menengah

- Pisahkan service reporting dari webhook handler
- Tambahkan job runner terjadwal yang tidak diekspos via HTTP publik
- Tambahkan health check dan metrics per proses
- Tambahkan test integrasi untuk alur upload, send, webhook, dan inbox

### Jangka Panjang

- Pertimbangkan event-driven audit trail yang lebih konsisten
- Pertimbangkan retry queue terpisah
- Tambahkan observability terpusat untuk log dan metrics

