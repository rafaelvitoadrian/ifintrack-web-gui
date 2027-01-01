# Cloudflare Pages — IFINTRACK baru

## Konfigurasi produksi

- Frontend di https://fintrack-new-gen.pages.dev menggunakan Pages Functions. Setel `AKUN_API_HOST` ke `https://api-ifintrack.rafaelvito.online`. Alamat ini juga menjadi nilai awal jika variabel kosong atau masih menunjuk ke LAN lama.
- Situs hanya meneruskan permintaan ke backend produksi, `AKUN_API_HOST`, dan `AKUN_DAILY_SCHEDULE_HOST`. Untuk mengizinkan backend lain, isi `AKUN_ALLOWED_BACKENDS` dengan alamat lengkap yang dipisahkan koma, misalnya `https://dev-ifintrack.rafaelvito.online`. Alamat di luar daftar ditolak dengan status 403, termasuk untuk chat lama dan MCP. Hanya backend tepercaya yang boleh memeriksa token sebelum kunci AI dipakai.
- Halaman dikirim dengan Content-Security-Policy, HSTS, dan larangan tampil di dalam situs lain. Skrip inline di `index.html` diberi nonce otomatis; skrip atau sambungan ke domain lain perlu ditambahkan di `server/security-headers.js`. Jawaban API dan Tebby yang diteruskan situs juga diberi kebijakan `sandbox`, supaya tidak pernah berjalan sebagai halaman situs ini.
- Aktifkan `AKUN_MASTRA_ENABLED=true`. Tebby memakai server sendiri di `https://ai-ifintrack.rafaelvito.online`. Untuk alamat HTTPS lain, isi `AKUN_AGENT_PROXY`. Untuk kembali ke Worker Cloudflare `akunkeuangan-finance-agent`, isi `AKUN_AGENT_PROXY=binding` dan pertahankan binding `FINANCE_AGENT`. Riwayat chat kedua server terpisah.
- Daftar `AGENT_ALLOWED_BACKENDS` di server Tebby harus mencakup origin API yang dipilih saat login. Permintaan diteruskan dari server situs, jadi `AGENT_ALLOWED_ORIGINS` tidak perlu diisi.
- Cek `/__ping`, `/__akun/agent/config`, dan `/__akun/health/ready` dengan header `x-akun-target` berisi origin API. Endpoint terakhir mengembalikan status UP jika PostgreSQL siap.
- Setelah pergantian server atau kredensial, pengguna perlu masuk kembali. Periksa hak akses AkunKeuangan, Category, Transaction dan AI Chatbot di database. UserAccount saja tidak mengaktifkan menu keuangan.
- Gunakan `APP_UTC_OFFSET_MINUTES=420` di backend untuk waktu transaksi WIB. Audit Trail menampilkan semua filter dan daftar event dari API Rust. Menunya muncul dengan izin AuditTrail; datanya hanya dibuka untuk UserAccount tingkat Approve.
- Unggah lampiran Tebby hanya setelah pengguna menekan tombol kirim. PDF harus berisi teks. Kirim halaman pindai dalam format JPG atau PNG. Setiap usulan perubahan memerlukan persetujuan pengguna.

## Catatan historis deployment sebelumnya

Pembaruan 29 Oktober 2026: Mastra kini aktif melalui binding `FINANCE_AGENT` ke service aplikasi utama, termasuk konfigurasi provider, Secrets, D1 dan allowlist yang sama. Deployment terbaru: https://460de85f.fintrack-new-gen.pages.dev. Uji streaming, autentikasi dan histori lulus. Gunakan backend publik `https://api-fintrack.rafaelvito.online` untuk Mastra cloud; default LAN tetap dipertahankan. Chat lama tetap tersedia untuk tindakan tulis dan gambar. Lihat [laporan parity Mastra](docs/MASTRA_PARITY_2026-10-29.md); keterangan nonaktif di catatan deployment lama di bawah merupakan riwayat.

Project khusus versi ini: **fintrack-new-gen**. Nama ini berbeda dari aplikasi lama `akunkeuangan-web-react`; tidak memakai custom domain atau route deployment lama.

URL aktif: **https://fintrack-new-gen.pages.dev**. Deployment production terbaru: [5ae59fe8](https://5ae59fe8.fintrack-new-gen.pages.dev), branch `main`. Verifikasi publik pada 23 Oktober 2026: halaman utama dan `/__akun/ai/config` HTTP 200; bundle baru `index-D-zecmsB.js`. AI standar tetap enabled/ready dan Finance Agent tidak aktif. Laporan: `verification/pages-deployment.json`.

Konfigurasi: `wrangler.jsonc`. Frontend `dist` disertai Pages Functions di `functions/` untuk proxy API dan menjaga kunci AI di server. AI standar menggunakan provider dan Secrets yang sudah terpasang; tidak ada service Worker terpisah atau Finance Agent yang dijalankan. Semua import deployment berada dalam `new-gen/app`; source root tidak diubah.

Deploy dari folder ini:

```powershell
npm ci
npm run deploy:pages
```

Perintah tersebut selalu menargetkan `--project-name fintrack-new-gen --branch main`. Build frontend tidak mengubah `dist` aplikasi lama.

Versi lama memakai alamat LAN sebagai default. Ubah alamat Server API pada login untuk memakai backend lain. Permintaan API dari domain Pages diproses Cloudflare; gunakan alamat backend yang dapat dijangkau Cloudflare ketika ingin login dari deployment publik.

Seluruh 15 variabel dari `../../etc/ai.env` telah dipindahkan ke Cloudflare Secrets khusus project baru. File asli tetap di tempatnya; tidak ada salinan nilai rahasia di source, bundle frontend, argumen proses atau file sementara. `ai.*` dipetakan ke `AKUN_AI_*`; titik menjadi satu underscore dan tanda hubung menjadi dua underscore.

AI aktif, provider custom siap dan API key terpasang. Konfigurasi publik sudah dibandingkan dengan env lokal, termasuk endpoint/model, retry dan batas transaksi; respons publik tidak memuat API key. Chat ujung ke ujung tetap bergantung pada URL backend yang dapat dijangkau Cloudflare.

"Chat lama" hanya melayani pengguna dengan izin **AI Chatbot** tingkat Initiate, paling banyak 200 pertanyaan per hari. Ubah batasnya dengan `AKUN_AI_DAILY__LIMIT` (`0` = tanpa batas). Hitungannya disimpan di cache Cloudflare per lokasi server, jadi angkanya perkiraan; untuk batas biaya yang pasti, atur juga kuota di penyedia AI.

Menu Daily Schedule memerlukan layanan jadwal tersendiri. Isi alamatnya di `AKUN_DAILY_SCHEDULE_HOST`; selama kosong, halamannya menjelaskan bahwa layanan belum terhubung.

Untuk sinkronisasi ulang setelah mengubah env lokal:

```powershell
npm run sync:ai:pages
npm run deploy:pages
```

Skrip hanya mengirim nilai melalui stdin ke `wrangler pages secret bulk --project-name fintrack-new-gen`. Jangan tambahkan `AKUN_AI_ENABLED=false` atau nilai AI lain ke `vars` di Wrangler karena konfigurasi AI dikelola sebagai Secrets. `AKUN_AI_ENV_FILE` dapat dipakai untuk memilih file sumber lain.

Verifikasi deployment: `/` menyajikan IFINTRACK, `/__ping` mengembalikan status proxy, dan `/__akun/ai/config` mengembalikan konfigurasi publik tanpa secret. Fallback login v2 ke v1 sudah termasuk dalam bundle frontend.

Audit gap 21 Oktober 2026 mencakup audit event/detail, operasional jadwal/Gantt, checkpoint password Users, perbaikan mobile/keyboard dan pemisahan bundle halaman. Audit lanjutan menambahkan permission sesi pada menu/tab/pencarian/halaman/request tulis, pencarian user/role per field dan default login v2 dengan fallback v1. Hak akses sesi berlaku pada semua mode. Laporan terbaru: [docs/GAP_FOLLOWUP_2026-10-21.md](docs/GAP_FOLLOWUP_2026-10-21.md).

Finance Agent baru bersifat opsional. Pages memerlukan flag `AKUN_MASTRA_ENABLED=true` serta service binding `FINANCE_AGENT`; layanan agent juga harus mengizinkan backend yang dipilih. Flag belum diaktifkan untuk target LAN 9090. Chat AI existing tetap aktif menggunakan Secrets yang sudah tersedia. Respons chat nyata tidak diuji pada run ini; konfigurasi publiknya terverifikasi enabled/ready.

## Gateway checks and client address

The gateway refuses `POST`/`PUT /__akun/api/v1/transaksikeuangan` unless `nominal` is greater than 0. This protects the website only: the backend is reachable directly and must enforce the same rule itself.

Set the Pages secret `AKUN_GATEWAY_SECRET` (a long random value, also configured on the backend) to have the gateway send these headers to the default backend:

- `x-akun-client-ip`: the visitor's address (`CF-Connecting-IP`).
- `x-akun-gateway-secret`: the shared secret.

The backend must use `x-akun-client-ip` for rate limiting only when the secret matches; otherwise it must ignore the header. Without the secret the gateway sends neither, and any values sent by a browser are removed.
