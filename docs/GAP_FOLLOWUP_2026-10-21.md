# Audit gap lanjutan IFINTRACK — 21 Oktober 2026

Audit ini membandingkan source root terbaru dengan `new-gen/app` setelah audit operasional sebelumnya. Semua perubahan implementasi tetap di `new-gen/app`; source, konfigurasi dan referensi gambar aplikasi lama tidak diubah oleh audit ini.

## Graphify dan cakupan pemeriksaan

Graphify dipanggil sesuai permintaan pengguna. `list_workspaces` mengembalikan HTTP 403 dengan `no_workspace`, sehingga graph/index repository tidak dapat dibaca. Tidak ada hasil analisis graph yang diklaim. Perbandingan dilanjutkan memakai source lokal, import/dependensi, seluruh method service API, alur provider → menu → halaman → request, dan pengujian runtime.

Surface API root dan new-gen sama-sama berisi **70 method**, tanpa method yang hilang. Kesamaan nama method bukan bukti kesetaraan perilaku; alur yang berubah diperiksa terpisah. Laporan terstruktur: [../verification/gap-followup.json](../verification/gap-followup.json).

## Gap yang diimplementasikan

| Area                                 | Gap sebelum audit lanjutan                                      | Hasil                                                                                                                                                                                                                                                        |
| ------------------------------------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Permission sesi                      | New-gen belum membaca hak akses sesi seperti root terbaru       | AppProvider membaca authorized permission profiles sesudah login, menggabungkan grants profile/role aktif, dan mengikatnya pada token/host. Loading, error/retry dan tanpa grants punya state tersendiri.                                                    |
| Mapping menu                         | Pembatasan hanya berdasarkan development/production             | Keempat belas mapping function mengikuti source root yang merujuk `Mapping_Menu_GUI_With_Function.xlsx`. View/Initiate/Approve menentukan akses pada semua mode. SettlementInstruction tetap hanya mapping karena root belum menyediakan halaman tersendiri. |
| Menu, quick search, tab dan mounting | Halaman dapat tampil tanpa izin sesi                            | Semua jalur memakai `canRoute`; tab lama tanpa izin berpindah ke halaman pertama yang diizinkan. Menu AI dan Log memakai function masing-masing.                                                                                                             |
| Form dan aksi bisnis                 | Kontrol create/edit/write belum mengikuti level                 | View menyediakan baca/detail/filter; Initiate menyediakan tulis/upload/replay/Trigger/Repeat; Approve menyediakan Force run. Role editor dengan View dapat dibaca namun tidak disimpan.                                                                      |
| Penjagaan request                    | Menyembunyikan tombol belum mencegah pemanggilan klien langsung | Guard memeriksa function/level sebelum request tulis dan lagi sebelum fetch. Replay GET dan Force run ikut diperiksa. Unknown writes ditolak. MCP membutuhkan Initiate AI serta resource. Backend tetap wajib menegakkan otorisasi sebenarnya.               |
| Pergantian sesi                      | Izin berisiko tertinggal ketika token/host berubah              | Grants sesi lama langsung tidak berlaku; saat respons permission baru masih tertunda, menu dan tindakan terlindungi tertutup.                                                                                                                                |
| Login                                | Root terbaru memilih v2; new-gen masih default v1               | Sesi baru default v2. Pilihan mode tersimpan, endpoint v1 dan fallback v2 HTTP 500 → v1 tetap dipertahankan sesuai permintaan sebelumnya. Kedua endpoint publik dikecualikan dari guard sebelum grants tersedia.                                             |
| Pemulihan permission v1              | Login dapat sukses tetapi permission server gagal               | Error/retry tetap terlihat; sesi v1 menyediakan tombol masuk ulang dengan v2. Tombol mengakhiri sesi dan membuka form login, tanpa mengirim kredensial atau request login otomatis.                                                                          |
| Pencarian Users                      | Belum ada filter per field dan role                             | Cari berdasarkan semua field, nama, username, email atau role name. Reset menghapus query dan pilihan field.                                                                                                                                                 |
| Pencarian User Roles                 | Belum bisa mencari assignment pemilik role                      | Cari nama role tanpa membaca Users; pencarian username/email membaca Users hanya jika memiliki UserAccount View. Assignment yang belum diterima ditampilkan sebagai error, bukan hasil kosong palsu.                                                         |
| Tata letak                           | Kolom ID belum mengikuti root; Event ID/Limit berdempetan       | Dukungan class kolom pada DataTable tanpa menghilangkan keyboard; ID terpusat/angka tabular, toolbar pencarian responsif, serta gap audit yang terverifikasi pada 1440/700/390 px.                                                                           |

Identitas IFINTRACK, lima warna `IFINTRACK.jpeg`, prefix `fintrack.*`, dashboard 7/30/90 hari, menu mobile dengan native dialog, angka besar yang bisa digulir, pemuatan halaman terpisah, serta validasi/timeout Finance Agent dipertahankan. Bagian tersebut memang berbeda dari root dan bukan gap yang perlu dihapus.

## Verifikasi

- **106 tes unit/kontrak lulus**, termasuk permission mapping, kombinasi grants, unknown writes, penolakan sebelum fetch, force approval, perubahan policy, payload, login/fallback, Users dan AI.
- **52 skenario browser**: regresi existing, tiga level akses, urutan login → permission → rekening, sesi/token/host baru, direct client calls, form baca-saja, menu chat, jadwal, permission failure/empty grants, pemulihan v1 → login v2, pencarian user/role dan layout audit. Semua tindakan tulis menggunakan fixture.
- Seluruh **52 skenario lulus pada suite gabungan terakhir**; tidak ada retry test yang menyembunyikan kegagalan.
- Build produksi berhasil, bundle utama **476,27 kB / 148,36 kB gzip**; halaman lain dan Finance Agent tetap dimuat terpisah.
- Review 21st: **0 error**, 2 warning autofocus picker/kalender yang terbuka atas tindakan pengguna, 90 saran deklarasi warna/token. Hasil: [../verification/21st-permissions-review.json](../verification/21st-permissions-review.json).

## Backend nyata port 9090

Pembacaan langsung login/rekening/kategori/transaksi/Users/Roles/katalog/audit menghasilkan HTTP 200. Pada awal pemeriksaan v1, endpoint authorized permission profiles sempat HTTP 500. Login v2 berikutnya berhasil dan permission HTTP 200; run ulang ketiga skenario login juga berhasil membaca endpoint tersebut. Ini adalah observasi, bukan klaim bahwa gangguan backend sudah diperbaiki.

Respons permission terbaru untuk akun uji berisi **0 profile, 0 role dan 0 grant**, sehingga **0 menu diizinkan**. UI menampilkan status belum ada akses dan tidak meminta data terlindungi. Pengelola backend perlu memberikan assignment permission profile/function yang sesuai jika akun itu harus mengakses workspace. Tidak ada grants dari user lain atau semua user database yang dipakai sebagai fallback.

Laporan [../verification/login-permissions-live.json](../verification/login-permissions-live.json) memisahkan login sukses, permission status, akses workspace dan hasil penjagaan. `passed` pada pengujian ini berarti perilaku yang diharapkan terverifikasi, termasuk penanganan grants kosong; tidak berarti CRUD nyata atau seluruh menu telah diuji dengan akun berizin. Ringkasan kontrak tanpa data pribadi: [../verification/permission-contract-live.json](../verification/permission-contract-live.json).

Daily Schedule port **9091 masih tidak terjangkau** saat pemeriksaan. Operasi jadwal, replay, upload dan perubahan rekening/transaksi/user/password/role nyata tidak dijalankan. Endpoint permission yang sempat gagal tetap tercatat pada [../verification/api-readonly-live.json](../verification/api-readonly-live.json), terpisah dari run browser berikutnya.

## Deployment

Target tetap project baru **fintrack-new-gen** pada [IFINTRACK](https://fintrack-new-gen.pages.dev). Konfigurasi default API LAN dan seluruh AI Secrets dipertahankan. Cloudflare memerlukan alamat API yang dapat dijangkau infrastrukturnya; IP LAN tetap sesuai pilihan pengguna dan dapat diganti pada form login. Bukti deployment aktif tersedia di [../verification/pages-deployment.json](../verification/pages-deployment.json).

Deployment [fde58176](https://fde58176.fintrack-new-gen.pages.dev) berhasil; URL production menyajikan bundle `index-DTwvIr4q.js`. Smoke test publik lulus untuk brand/palet/favicon, default login v2, SPA fallback, ping dan konfigurasi AI enabled/ready. Project/domain aplikasi lama tidak diperbarui. Finance Agent tetap opsional/nonaktif sampai binding dan target backend yang sesuai tersedia.
