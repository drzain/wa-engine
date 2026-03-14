# Review Teknis Aplikasi

## 1. Ringkasan Eksekutif

Secara umum, aplikasi ini sudah memiliki fondasi arsitektur yang baik untuk use case WhatsApp blast:

- modul terpisah per concern
- pipeline async berbasis Kafka
- parsing file tidak memblokir event loop
- ada dashboard, inbox, RBAC, dan reporting

Namun, hasil review kode menunjukkan ada beberapa risiko penting yang perlu ditangani sebelum aplikasi dianggap stabil untuk produksi penuh, terutama di area:

- sinkronisasi schema database
- keamanan akses antar client
- proteksi endpoint sensitif
- keamanan sesi login
- akurasi data dashboard

Dokumen ini memprioritaskan temuan berdasarkan dampak dan kemungkinan masalah.

## 2. Temuan Utama

### 2.1 Kritis: Kode dan migration database belum sinkron

Lokasi terkait:

- [api.js](/c:/laragon/www/engine_wa/api.js#L362)
- [api.js](/c:/laragon/www/engine_wa/api.js#L376)
- [api.js](/c:/laragon/www/engine_wa/api.js#L437)
- [api.js](/c:/laragon/www/engine_wa/api.js#L449)
- [api.js](/c:/laragon/www/engine_wa/api.js#L612)
- [migration.sql](/c:/laragon/www/engine_wa/migration.sql#L21)
- [migration.sql](/c:/laragon/www/engine_wa/migration.sql#L47)
- [migration_campaigns.sql](/c:/laragon/www/engine_wa/migration_campaigns.sql#L7)
- [optimization_migration.sql](/c:/laragon/www/engine_wa/optimization_migration.sql#L11)

Masalah:

- Kode memakai `batch_id` pada `wa_messages` dan `wa_queue`, tetapi migration dasar belum konsisten menambahkan kolom itu.
- Kode memakai status `paused` pada `wa_queue`, tetapi enum di migration dasar hanya mengenal `pending`, `claimed`, `sent`, dan `failed`.
- Endpoint inbox reply menulis kolom `campaign_type` ke `wa_messages`, tetapi migration dasar tabel itu tidak memiliki kolom tersebut.
- Migration optimasi menambahkan index ke kolom yang belum tentu ada di semua environment.

Dampak:

- Instalasi baru bisa gagal saat upload batch
- Inbox reply bisa gagal insert
- Start/stop batch bisa gagal
- Environment antar server bisa memiliki struktur schema berbeda

Rekomendasi:

- Buat satu baseline migration yang benar-benar sesuai dengan kode saat ini
- Hentikan asumsi bahwa semua alter script sudah pernah dijalankan
- Tambahkan validasi startup untuk memastikan schema minimum tersedia

### 2.2 Kritis: Isolasi data antar client belum aman

Lokasi terkait:

- [api.js](/c:/laragon/www/engine_wa/api.js#L433)
- [api.js](/c:/laragon/www/engine_wa/api.js#L445)
- [api.js](/c:/laragon/www/engine_wa/api.js#L556)
- [api.js](/c:/laragon/www/engine_wa/api.js#L575)
- [api.js](/c:/laragon/www/engine_wa/api.js#L601)
- [api.js](/c:/laragon/www/engine_wa/api.js#L634)

Masalah:

- Batch start/stop hanya berdasarkan `batch_id` tanpa verifikasi bahwa batch itu milik client user yang login.
- Modul inbox mengambil semua thread dan semua pesan dari seluruh nomor.
- Reply inbox dan mark-as-read juga tidak difilter berdasarkan tenant/client.

Dampak:

- Admin client A dapat berpotensi melihat atau memanipulasi data client B
- Ini adalah kebocoran data dan pelanggaran boundary multi-tenant

Rekomendasi:

- Terapkan guard tenant di semua endpoint batch dan inbox
- Simpan relasi client pada incoming thread bila belum ada
- Gunakan middleware pembatas client, bukan logika manual per endpoint

### 2.3 Tinggi: Endpoint sensitif di webhook server tidak diproteksi

Lokasi terkait:

- [webhook.js](/c:/laragon/www/engine_wa/webhook.js#L401)
- [webhook.js](/c:/laragon/www/engine_wa/webhook.js#L416)
- [webhook.js](/c:/laragon/www/engine_wa/webhook.js#L614)
- [webhook.js](/c:/laragon/www/engine_wa/webhook.js#L651)
- [webhook.js](/c:/laragon/www/engine_wa/webhook.js#L700)
- [webhook.js](/c:/laragon/www/engine_wa/webhook.js#L436)

Masalah:

- Reporting endpoint di `webhook.js` bisa diakses tanpa autentikasi.
- Endpoint `POST /cron/maintenance` juga terbuka.

Dampak:

- Data reporting dapat diambil pihak yang tidak berwenang
- Maintenance dan archiving bisa dijalankan dari luar jika service terbuka ke jaringan

Rekomendasi:

- Batasi endpoint internal dengan JWT atau API key internal
- Pisahkan endpoint publik Meta webhook dari endpoint internal admin/ops
- Jika memungkinkan, cron maintenance jangan diekspos sebagai HTTP publik

### 2.4 Tinggi: Token login disimpan di cookie yang dapat diakses JavaScript

Lokasi terkait:

- [engine-wa-frontend/src/app/login/page.tsx](/c:/laragon/www/engine_wa/engine-wa-frontend/src/app/login/page.tsx#L25)
- [engine-wa-frontend/src/lib/api.ts](/c:/laragon/www/engine_wa/engine-wa-frontend/src/lib/api.ts)

Masalah:

- Token JWT disimpan menggunakan `js-cookie`
- Cookie tidak di-set sebagai `HttpOnly`
- Tidak terlihat pengaturan `Secure` dan `SameSite`

Dampak:

- Jika terjadi XSS, token dapat dicuri dengan mudah
- Dampaknya adalah takeover session admin

Rekomendasi:

- Pindahkan sesi ke secure `HttpOnly` cookie dari server
- Tambahkan `Secure` dan `SameSite`
- Audit sanitasi input dan potensi XSS di frontend

### 2.5 Menengah: Angka dashboard bisa double count

Lokasi terkait:

- [engine-wa-frontend/src/app/dashboard/page.tsx](/c:/laragon/www/engine_wa/engine-wa-frontend/src/app/dashboard/page.tsx#L53)
- [engine-wa-frontend/src/app/dashboard/page.tsx](/c:/laragon/www/engine_wa/engine-wa-frontend/src/app/dashboard/page.tsx#L61)

Masalah:

- Dashboard menjumlahkan summary historis lalu menambahkan batch live di atasnya.
- Jika summary sudah mencakup hari yang sama, total akan membesar dari nilai sebenarnya.

Dampak:

- KPI dashboard tidak akurat
- Pengguna bisnis bisa salah membaca performa campaign

Rekomendasi:

- Pisahkan metrik historis dan metrik live
- Atau pastikan summary tidak memuat rentang yang sama dengan live batch

### 2.6 Menengah: Buffer webhook belum di-flush saat shutdown

Lokasi terkait:

- [webhook.js](/c:/laragon/www/engine_wa/webhook.js#L41)
- [webhook.js](/c:/laragon/www/engine_wa/webhook.js#L66)
- [webhook.js](/c:/laragon/www/engine_wa/webhook.js#L778)

Masalah:

- Event status webhook disimpan lebih dulu di memory buffer.
- Saat shutdown, service langsung menutup pool tanpa flush final buffer.

Dampak:

- Event terakhir sebelum restart/deploy dapat hilang

Rekomendasi:

- Lakukan `await flushStatusBuffer()` saat graceful shutdown
- Hentikan interval sebelum menutup pool

### 2.7 Menengah: Konsistensi RBAC migration masih bercampur antara model lama dan baru

Lokasi terkait:

- [rbac_migration.sql](/c:/laragon/www/engine_wa/rbac_migration.sql#L29)
- [rbac_phase7.sql](/c:/laragon/www/engine_wa/rbac_phase7.sql#L2)
- [api.js](/c:/laragon/www/engine_wa/api.js#L77)

Masalah:

- Sebagian migration masih memakai `wa_users.role` model lama.
- Kode runtime sudah bergantung pada `role_id` dan tabel `wa_roles`.

Dampak:

- Membingungkan proses deployment baru
- Berpotensi menghasilkan data user yang setengah bermigrasi

Rekomendasi:

- Tetapkan satu model RBAC final
- Hapus migration transisional yang tidak lagi relevan atau beri urutan yang jelas

### 2.8 Menengah: Start/stop batch belum transactional

Lokasi terkait:

- [api.js](/c:/laragon/www/engine_wa/api.js#L433)
- [api.js](/c:/laragon/www/engine_wa/api.js#L445)

Masalah:

- Update `wa_batches` dan `wa_queue` dilakukan dalam dua query terpisah tanpa transaksi.

Dampak:

- Bisa muncul status batch tidak konsisten jika salah satu query gagal

Rekomendasi:

- Gunakan transaksi untuk operasi state change batch

## 3. Kekuatan Aplikasi

Beberapa hal yang sudah baik:

- Pemisahan service backend cukup jelas
- Worker thread untuk parsing Excel adalah keputusan yang tepat
- Consumer sudah punya rate limit dan concurrency control
- Ada retry logic dan audit trail error
- Webhook status dibuffer untuk efisiensi write
- Struktur frontend sudah sesuai modul bisnis

## 4. Risiko Operasional

### Risiko Deployment

- Deployment baru rawan gagal bila migration tidak dijalankan dalam urutan yang tepat
- Tidak ada bukti validasi schema otomatis saat startup

### Risiko Data

- Ada potensi data lintas client terlihat oleh tenant lain
- Ada potensi kehilangan sebagian webhook event saat shutdown

### Risiko Keamanan

- Endpoint internal terbuka tanpa auth
- Token session mudah terekspos jika terjadi XSS

### Risiko Maintainability

- SQL migration bertambah banyak tetapi tidak seluruhnya saling konsisten
- Ada campuran model legacy dan model baru pada RBAC dan campaign flow

## 5. Prioritas Perbaikan

### Prioritas 1

- Sinkronkan schema database dengan kode runtime
- Tutup endpoint internal yang belum diproteksi
- Perbaiki tenant isolation untuk batch dan inbox

### Prioritas 2

- Pindahkan auth token ke secure `HttpOnly` cookie
- Tambahkan flush final untuk buffer webhook
- Jadikan perubahan state batch transactional

### Prioritas 3

- Rapikan dashboard metrics agar tidak double count
- Bersihkan migration legacy yang membingungkan
- Tambahkan test integrasi untuk alur end-to-end

## 6. Saran Uji Setelah Perbaikan

Skenario uji minimal:

1. Login dengan user superadmin dan client admin
2. Upload file batch lalu start/stop batch
3. Pastikan client admin hanya melihat batch miliknya
4. Kirim message sampai sukses dan gagal
5. Simulasikan webhook delivered/read/failed
6. Cek inbox customer dan reply dari dashboard
7. Jalankan maintenance dan verifikasi data agregat

## 7. Catatan Review

Review ini dibuat dari pembacaan kode dan file migration di repositori, belum dari eksekusi test otomatis atau pengujian runtime penuh. Jadi, temuan di sini sangat kuat untuk area desain, konsistensi implementasi, dan risiko struktural, tetapi masih bisa diperluas lagi dengan validasi environment nyata.

