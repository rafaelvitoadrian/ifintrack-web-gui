/*
 * config.js - Single source of truth untuk UI.
 *
 * TIDAK ADA satu pun endpoint di file ini yang dibuat/diubah.
 * Seluruh path di bawah ini disalin apa adanya dari controller yang sudah ada
 * di akunkeuangan-service-v2:
 *   - SecurityController      -> /api/v1/user/**
 *   - AkunKeuanganController  -> /api/v1/akunkeuangan/**
 *   - CategoryController      -> /api/v1/category/**
 *   - TransaksiKeuanganController -> /api/v1/transaksikeuangan/**
 *   - UserController          -> /api/v2/user/**
 *   - IntegrationController   -> /api/v1/integration
 *   - AuditController         -> /event/evententries
 *   - UploadController        -> /fileupload/**
 */
export const CFG = {
  development: globalThis.window?.__AKUN_RUNTIME__?.appMode === "development",
  /* ---------- Koneksi ----------
   * Satu-satunya sumber default host server. Tampil sebagai nilai awal di
   * form "Server" pada halaman login. Skema (http://) boleh ditulis atau
   * tidak - api.js menormalkan otomatis. */
  defaultHost:
    globalThis.window?.__AKUN_RUNTIME__?.defaultHost || "192.168.100.210:9090",

  // Prefiks yang di-proxy oleh ui/serve.js ke host yang dipilih user.
  // Dipakai hanya kalau halaman dijalankan via `node ui/serve.js`.
  proxyPrefix: "/__akun",
  proxyTargetHeader: "x-akun-target",
  requestTimeoutMs: 30000,

  /* ---------- Timeout untuk operasi tulis ----------
   * Diukur langsung ke server: POST /api/v2/user 42 detik,
   * POST /api/v1/akunkeuangan 63 detik, PUT /api/v1/akunkeuangan 84 detik.
   * Penyebabnya createMasterAndRevision()/validateAndMakeEffective() yang
   * menulis master + revision dan mempublikasikan audit event.
   *
   * Timeout baca (30 detik) TIDAK boleh dipakai untuk POST/PUT/DELETE:
   * request-nya tetap diproses server sampai selesai walau browser sudah
   * menyerah, jadi user akan menekan tombol dua kali dan membuat data
   * ganda. */
  writeTimeoutMs: 240000,

  /* ---------- Login ---------- */
  loginPath: "/api/v1/user/loginv2",
  loginV2Path: "/api/v1/user/loginv2",
  // SecurityController.generateToken() -> plusMinutes(120)
  tokenTtlMinutes: 120,

  /* ---------- Path API ---------- */
  paths: {
    akunList: "/api/v1/akunkeuangan",
    akunById: (id) => `/api/v1/akunkeuangan/${encodeURIComponent(id)}`,
    akunTest: "/api/v1/akunkeuangan/test",
    categoryList: "/api/v1/category/lists",
    categoryDetail: "/api/v1/category/detail",
    categoryBase: "/api/v1/category",
    transaksiList: "/api/v1/transaksikeuangan/lists",
    transaksiDetail: "/api/v1/transaksikeuangan/detail",
    transaksiBase: "/api/v1/transaksikeuangan",
    integrationReplay: "/api/v1/integration",
    userList: "/api/v2/user",
    userById: (id) => `/api/v2/user/${encodeURIComponent(id)}`,
    userRoles: (pattern) =>
      `/api/v2/user/getUserRoles/${encodeURIComponent(pattern)}`,
    allUserRoles: "/api/v2/user/fetchUserRoles",
    authLevels: "/api/v2/user/getAuthLevels",
    accessLevels: "/api/v2/user/getAccessLevels",
    permissionFunctions: "/api/v2/user/getAllPermissionFunctions",
    createUserRole: "/api/v2/user/create-user-role",
    updateUserRole: "/api/v2/user/update-user-role",
    createPermissionProfile: "/api/v2/user/create-permission-profile",
    updatePermissionProfile: "/api/v2/user/update-permission-profile",
    authorizedPermissionProfiles:
      "/api/v2/user/fetchAuthorizedPermissionProfiles",
    changeUserPassword: "/api/v2/user/change-password",
    auditEventEntries: "/event/evententries",
    auditEvents: "/event/events",
    auditEventTypes: "/event/eventtypes",
    auditEventEntryNames: "/event/evententrynames",
    fileUpload: (name) =>
      `/fileupload/${encodeURIComponent(name || "dashboard")}`,
    actuatorHealth: "/actuator/health",

    /* ---------- Daily Schedule ----------
     * Service TERPISAH dari akunkeuangan-service-v2, jadi punya host sendiri
     * (lihat dailySchedule.defaultHost). Jangan digabung ke host utama. */
    dailySchedulePing: "/dailyschedule/ping",
    dailyScheduleEventScheduled: "/dailyschedule/event/scheduled",
    dailyScheduleBusinessServices: "/dailyschedule/business-services",
    dailyScheduleEventActions: "/dailyschedule/daily-schedule-event-actions",
    dailyScheduleEventById: (id) =>
      `/dailyschedule/scheduledEvent/${encodeURIComponent(id)}`,
    dailyScheduleTriggerEvent: "/dailyschedule/scheduledEvent/triggerEvent",
    dailyScheduleForcedRun:
      "/dailyschedule/scheduledEvent/triggerEvent/forcedRun",
    dailyScheduleRepeat: "/dailyschedule/scheduledEvent/repeat",
  },

  /* ---------- Daily Schedule ----------
   * Menu "Daily Schedule" memanggil service dailyschedule (port 9091), bukan
   * akunkeuangan-service-v2. Alurnya: GET /dailyschedule/ping dulu; baru kalau
   * jawabannya 2xx halaman boleh dibuka. Kalau gagal, tampilkan "Service not ready".
   *
   * Filter status mengikuti konvensi <qualifier><columnName> csv-streamer.
   * Filter business service memakai parameter khusus _business_service.
   *
   *   K = LIKE        M = LIKE OR     O = NOT LIKE AND
   *   E = (=)         I = IN           N = NOT IN
   *   L = <           G = >           l = <=        g = >=
   *   _ = (=)  (bawaan, sama dengan E)
   *
   * Jadi `Istatus=AWAITING_TRIGGER,DONE` berarti
   *   status IN ('AWAITING_TRIGGER','DONE')
   * dan `_scheduleday=20250331` berarti
   *   scheduleday = '20250331'
   *
   * Business service adalah parameter khusus API (_business_service), bukan
   * nama kolom berqualifier. Halaman tetap memfilter ulang di browser.
   */
  dailySchedule: {
    // Host service daily schedule. Berbeda dengan defaultHost (akun service).
    // Dipakai lewat opts.host, jadi di mode proxy serve.js request diteruskan ke
    // host ini lewat header x-akun-target, bukan ke host akun.
    defaultHost:
      globalThis.window?.__AKUN_RUNTIME__?.dailyScheduleHost ||
      "http://192.168.100.210:9091",

    // Timeout ping sengaja pendek supaya halaman tidak menggantung saat service mati.
    pingTimeoutMs: 6000,
    // Aksi dapat memulai pekerjaan backend; beri waktu lebih panjang daripada request baca.
    actionTimeoutMs: 240000,

    // Nilai bawaan form, mengikuti URL yang diberikan:
    //   /dailyschedule/event/scheduled?_batch=5&_maxItems=1000&_scheduleday=20250331&Istatus=...
    batch: 5,
    maxItems: 1000,
    scheduleDay: "20250331",

    /* Semua status yang dikenal ScheduledEventStatus (enum di
     * com.nasdaq.ncsd.dailyschedule.messages.ScheduledEventStatus).
     * Dipakai sebagai pilihan pada dropdown multi-select. Semua status
     * tercentang secara bawaan KECUALI DELETED, karena event yang sudah
     * dihapus tidak relevan untuk memantau jalannya jadwal. */
    statuses: [
      {
        value: "AWAITING_TRIGGER",
        label: "AWAITING_TRIGGER",
        tone: "warn",
        def: true,
      },
      { value: "DONE", label: "DONE", tone: "success", def: true },
      {
        value: "PENDING_DEPENDENCIES",
        label: "PENDING_DEPENDENCIES",
        tone: "info",
        def: true,
      },
      { value: "FAILED", label: "FAILED", tone: "danger", def: true },
      {
        value: "IN_PROGRESS",
        label: "IN_PROGRESS",
        tone: "primary",
        def: true,
      },
      { value: "DELETED", label: "DELETED", tone: "muted", def: false },
    ],

    /* Nama kolom yang ditampilkan di header dan form - tanpa garis bawah
     * (_) supaya tidak terlihat seperti nama parameter mentah. */
    labels: {
      scheduleDay: "Tanggal",
      statuses: "Status",
      businessService: "Business service",
      maxItems: "Maksimum item",
    },

    // Form wajib memilih tepat satu business service. Default terverifikasi:
    // id 1 = Core CSD service.
    businessServiceId: 1,
    businessService: "core csd service",

    /* Nama parameter khusus dari API daily schedule. */
    businessServiceParam: "_business_service",

    /* Nama kolom asli pada respons. Dipakai halaman ini supaya nama kolom
     * hanya ditulis di satu tempat. Kolom di sini BUKAN field
     * ScheduledEventMsg di jar: endpoint ini mengembalikan bentuk kolom
     * (baris descriptor + baris nilai), bukan objek message. */
    columns: {
      id: "id",
      name: "name",
      status: "status",
      scheduledTime: "scheduled_time", // UTC, contoh 2025-03-31T02:01Z
      scheduledDateTime: "scheduleddatetime", // waktu lokal, contoh 2025-03-31 09:01
      executionDateTime: "executiondatetime", // kosong berarti belum dieksekusi
      eventAction: "eventaction", // keterangan action
      eventActionBean: "eventactionbean", // nama bean action
      scheduleDay: "scheduleday", // YYYY-MM-DD
      dailyScheduleStatus: "dailyschedulestatus", // CREATED, ...
      businessService: "business_service", // id, integer
      visibleTo: "visible_to", // ALL / CSD
      hasDependencies: "hasdependencies", // 0/1
      isLocked: "islocked", // 0/1
    },

    notes: {
      noAuth:
        "Semua endpoint daily schedule dipanggil TANPA header Authorization. " +
        "Service ini terpisah dari akunkeuangan-service-v2 dan tidak memakai JWT, " +
        "jadi token login tidak dikirim ke sana. Request tetap diawali auth:false " +
        "di api.js supaya tidak ikut membawa token secara tidak sengaja.",
      pingGate:
        "Halaman ini memanggil GET /dailyschedule/ping lebih dulu. Hanya respons 2xx " +
        'yang membuka halaman; sisanya tampil sebagai "Service not ready" lengkap ' +
        "dengan detail kesalahannya.",
      separateHost:
        "Daily Schedule adalah service TERPISAH dari akunkeuangan-service-v2 dan punya " +
        "host sendiri. Kalau halaman UI dibuka dari perangkat lain, isilah host yang " +
        "terjangkau dari perangkat tersebut.",
      textOnly:
        "Endpoint ini HANYA melayani text/plain. Permintaan dengan Accept: application/json " +
        "dijawab HTTP 406 Not Acceptable, jadi jangan pernah menambah header Accept JSON. " +
        "Bentuk respons: baris pertama deskripsi kolom (Name=..;Type=..), baris berikutnya " +
        "data, dipisah TAB. Nilai boleh mengandung koma.",
      batchRequired:
        "_batch itu WAJIB ada. Tanpa _batch server membalas HTTP 400. _maxItems berbeda: " +
        "nilainya membatasi jumlah baris yang dikembalikan.",
      truncatedRow:
        "Jumlah kolom per baris tidak selalu sama - baris yang terpotong hanya mengisi " +
        "sebagian kolom, sisanya kosong. Teks event action juga boleh mengandung koma.",
      businessServicesShape:
        "/dailyschedule/business-service membalas [{ id, displayName }] - nama ada di " +
        "displayName, bukan name. Core CSD service memakai id 1.",
      unknownFilterColumn:
        "Business service dikirim sebagai parameter khusus _business_service. " +
        "UI juga memfilter ulang hasil di browser berdasarkan ID tunggal yang dipilih.",
      browserFilter:
        "Filter business service juga diterapkan ulang di browser. Kalau server ternyata " +
        "sudah menerapkannya, jumlah baris tidak berubah; kalau tidak, halaman ini " +
        "menyebutinya lewat catatan di atas tabel.",
    },
  },

  /* ---------- Enum ---------- *
   * Di backend TIDAK ada enum; nilainya hard-coded sebagai BigDecimal.
   * Sumber kebenaran: messaging/incoming/transaksikeuangan/TransaksiObserver.java
   *   jenis / category_type = 1 -> CREDIT, 2 -> DEBIT
   * Ubah label di sini kalau definisi bisnis di backend berubah.
   */
  direction: [
    {
      value: 1,
      label: "CREDIT",
      short: "Pemasukan",
      tone: "success",
    },
    {
      value: 2,
      label: "DEBIT",
      short: "Pengeluaran",
      tone: "danger",
    },
  ],

  /* ---------- Upload ---------- *
   * application.properties: filetransfer.roles=Administration,Vito_Super
   * UploadController.parseRoles() mem-split dengan ":" (bukan ",")
   */
  uploadRoles: ["Administration", "Vito_Super"],
  uploadDefaultRole: "Administration",

  /* ---------- Format ---------- */
  locale: "id-ID",
  currency: "IDR",

  /* ---------- Catatan penting per endpoint ---------- *
   * transactionDate (TransaksiKeuangan) memakai format ISO, BERBEDA dengan
   * LifecycleEntity yang memakai "yyyy-MM-dd HH:mm:ss". Jangan dicampur. */
  notes: {
    /* Gejala backend yang sudah diverifikasi: diamati langsung di
     * 192.168.100.210:9090, GET /api/v1/akunkeuangan membalas HTTP 500 untuk
     * user "em" (~86 akun) tetapi HTTP 200 untuk "vitos" (7 akun) dan untuk
     * user lain yang tidak punya akun (0 akun). Endpoint lain normal, dan
     * setiap akun milik "em" tetap bisa diambil satu per satu lewat
     * GET /api/v1/akunkeuangan/{id}. Jadi bukan masalah UI, proxy, CORS, atau
     * token - named query FIND_ALL_BY_EMAIL (AkunKeuanganPO) yang gagal, dan
     * hanya untuk himpunan akun besar. Backend tidak boleh diubah dari sisi
     * GUI, jadi penjelasan ini ditampilkan sebagai petunjuk agar 500 itu
     * tidak disalahirahi sebagai bug UI. */
    akunList500:
      "GET /api/v1/akunkeuangan membalas HTTP 500 untuk user ini. Gejala yang sudah " +
      "terverifikasi pada deployment tertentu: endpoint lain normal, dan setiap akun " +
      "masih bisa diambil satu per satu lewat GET /api/v1/akunkeuangan/{id}. Penyebabnya " +
      "ada di named query FIND_ALL_BY_EMAIL (AkunKeuanganPO) yang memfilter berdasarkan " +
      "email pemilik - hanya user dengan jumlah akun banyak yang terpengaruh. Bukan " +
      "masalah UI, proxy, atau token. Perbaikan perlu di sisi backend.",

    saldoOnWrite:
      "AkunKeuanganConverter memaksa saldo = 0 pada create & update. " +
      "Jadi saldo TIDAK bisa diubah lewat REST API - saldo bergerak lewat transaksi.",
    akunRequiredFields:
      "accountType wajib diisi: account number dibentuk sebagai " +
      "AKN01 + 6 char random + accountType (3 digit, zero padded) + 2 digit check digit mod 97.",

    /* ---------- Lifecycle: kunci pembuka semua request tulis ----------
     * AkunKeuangan dan Users sama-sama mengimplementasikan IGetLifecycleEntity,
     * dan LifecycleEntityConverter.mergeWithPersistentOrNew() HANYA membaca
     * lifecycleEntity.identEntity. Field "id"/"ident" di level atas tidak
     * pernah dipakai, jadi mengisinya tidak ada efek apa pun. */
    lifecycleOnWrite:
      "Semua request tulis WAJIB menyertakan lifecycleEntity. LifecycleEntityConverter " +
      "mergeWithPersistentOrNew() hanya membaca lifecycleEntity.identEntity: kalau kosong, " +
      "backend membuat objek tanpa primary key dan update berakhir HTTP 500. " +
      "lifecycleEntity.activationType juga wajib (identActivationType 1/2/4/5) - kalau null, " +
      "revisi tidak bisa dibuat (HTTP 500).",

    akunCreateNote:
      "Nomor rekening dibuat server dari accountType (AKN01 + 6 karakter acak + accountType " +
      "3 digit + 2 digit check digit mod 97). Saldo dipaksa 0 dan pemilik diambil dari user " +
      "yang sedang login, jadi keduanya tidak bisa diisi di sini. " +
      "Proses ini butuh sekitar 60 detik.",

    akunUpdateNote:
      "Backend membuat REVISI baru, bukan mengubah baris lama - identRevision akan bertambah. " +
      "Nomor rekening dan saldo otomatis dipertahankan dari baris tersimpan. " +
      "Activation type wajib dipilih. Proses ini butuh sekitar 85 detik.",

    userCreateNote:
      "Profile individual dan user dibuat bersama dalam satu request dengan role yang dipilih. " +
      "Profile tersimpan juga dapat ditugaskan. Identitas login diisi pada kolom Email; assignment dibaca ulang setelah penyimpanan.",

    /* Bukti: user dibuat dengan password P -> bisa login dengan P (SHA-1 tunggal).
     * Lalu di-update dengan password P -> kolom PWD jadi sha1(sha1(P)) -> login 401.
     * Di-update dengan password kosong -> kolom PWD jadi sha1("") -> login 401.
     *
     * Penyebabnya ada di JPALifecycleEntityPersister.createRevision(): ia memanggil
     * this.create(newRevision), dan UserPersister meng-override create() sehingga
     * password yang SUDAH di-hash oleh updateUsers() di-hash lagi. */
    userUpdateBreaksPassword:
      "Deployment backend lama pernah merusak password saat PUT user. Form edit tidak mengirim password dan mempertahankan permission profile. " +
      "Pastikan backend yang digunakan sudah diperbarui. Gunakan Ubah password untuk endpoint perubahan password khusus.",

    userDeleteNote:
      "UserPersister.deleteUsers() hanya bisa menghapus baris yang berstatus Ready dengan " +
      "revisionEffectiveFrom masih kosong. Baris master selalu gagal dan dibalas HTTP 500 " +
      '("lifecycle.not.allowed.to.delete.revision"), jadi hapus manual di database.',
    categoryImmutables: "Immutable saat update: id, createdDate, updatedDate.",
    transaksiImmutables:
      "Immutable saat update: id, createdDate, updatedDate, externalreference, internalreference.",
    identityIsEmail:
      "Kedua endpoint login mencari user berdasarkan kolom EMAIL " +
      "(UserPersister.findUserByEmail / fetchUserAccountByEmail). " +
      'Isi "Email / Username" dengan identitas login yang tersimpan pada kolom Email, termasuk username seperti CUSTOMER4.',
    integrationReplay:
      "GET /api/v1/integration MENGIRIM ULANG seluruh transaksi yang belum diproses " +
      "ke settlement engine. Efek samping: bisa jadi banyak. " +
      "Endpoint ini butuh token JWT - SecurityConfig hanya permitAll untuk " +
      '"/api/v1/integration/*" (trailing slash), sedangkan path sebenarnya tanpa ' +
      "trailing slash sehingga tanpa token dijawab 403.",
    loginV2Caveat:
      "Login memakai SessionKernel v2. Jika server membalas HTTP 500, periksa service sesi backend lalu coba lagi.",
    createdDateNull:
      "Field createdDate pada akun sering null di sisi server. UI memakai " +
      "revisionEffectiveFrom -> lastUpdateTime sebagai fallback.",
    duplicateAccountNames:
      "Satu user bisa punya banyak akun dengan NAMA YANG SAMA. Karena itu pemilih " +
      "akun di topbar bisa dicari, dan akun bernama kembar dikelompokkan agar " +
      "nomor rekening / id-nya terlihat.",
    userAdminWarning:
      "Backend tidak membedakan role admin vs user biasa pada /api/v2/user/**. " +
      "Halaman ini sebaiknya hanya dipakai user/admin yang memang berhak.",
    fileUploadAuth:
      'Selain JWT, endpoint upload mensyaratkan header "roles" yang nilainya ada di ' +
      'filetransfer.roles, dan header "filter" berformat PARTICIPANT:<nama>.',
  },

  /* ---------- Dokumentasi in-app ---------- */
  apiDocs: [
    {
      group: "Auth",
      items: [
        {
          method: "POST",
          path: "/api/v1/user/login",
          auth: "public",
          desc: "Login memakai EMAIL. Dikirim sebagai application/x-www-form-urlencoded (bukan JSON) karena controller memakai @RequestParam.",
          params: "email, password",
          returns: '{ "token": "<jwt>" } + header Authorization: Bearer <jwt>',
          note: "UserService.authenticateUser -> findUserByEmail(email)",
        },
        {
          method: "POST",
          path: "/api/v1/user/loginv2",
          auth: "public",
          desc: "Login versi SessionKernel. Tetap mencari user berdasarkan email, lalu mengisi ExecutingUserCache.",
          params: "email, password",
          returns: '{ "token": "<jwt>" } + header Authorization: Bearer <jwt>',
        },
      ],
    },
    {
      group: "Akun Keuangan",
      items: [
        {
          method: "GET",
          path: "/api/v1/akunkeuangan",
          auth: "jwt",
          desc: "List akun milik user yang sedang login (Principal).",
          params: "-",
          returns: '{ "data": [AkunKeuanganPO] }',
        },
        {
          method: "GET",
          path: "/api/v1/akunkeuangan/{id}",
          auth: "jwt",
          desc: "Detail satu akun.",
          params: "path: id",
          returns: "AkunKeuanganPO",
        },
        {
          method: "GET",
          path: "/api/v1/akunkeuangan/test",
          auth: "jwt",
          desc: "Echo nama Principal. Dipakai UI untuk memverifikasi token masih hidup.",
          params: "-",
          returns: "text/xml berisi principal.getName()",
        },
        {
          method: "POST",
          path: "/api/v1/akunkeuangan",
          auth: "jwt",
          desc:
            "Buat akun baru. accountNumber digenerate server dari accountType. " +
            "Saldo dipaksa 0 dan idUser diambil dari user yang login.",
          params:
            "body: name, description, accountType, lifecycleEntity:{activationType:{identActivationType}}",
          returns: "AkunKeuanganPO",
          note:
            "WAJIB accountType. JANGAN kirim lifecycleEntity.identEntity - " +
            "createMasterAndRevision() melempar IllegalStateException kalau primary key terisi. " +
            "Butuh ~60 detik.",
          example:
            "{\n" +
            '  "name": "Kas Operasional",\n' +
            '  "description": "Untuk harian",\n' +
            '  "accountType": 85,\n' +
            '  "lifecycleEntity": { "activationType": { "identActivationType": 1 } }\n' +
            "}",
        },
        {
          method: "PUT",
          path: "/api/v1/akunkeuangan",
          auth: "jwt",
          desc:
            "Update akun. Backend membuat REVISI baru; accountNumber & saldo diambil " +
            "ulang dari baris tersimpan.",
          params:
            "body: name, description, lifecycleEntity:{identEntity, identRevision, activationType:{identActivationType}}",
          returns: "AkunKeuanganPO",
          note:
            "WAJIB lifecycleEntity.identEntity - inilah satu-satunya penentu record mana " +
            'yang diubah. Field "id"/"ident" di level atas tidak dibaca backend. ' +
            "WAJIB lifecycleEntity.activationType. Butuh ~85 detik.",
          example:
            "{\n" +
            '  "name": "Kas Operasional 2026",\n' +
            '  "description": "Untuk harian",\n' +
            '  "lifecycleEntity": {\n' +
            '    "identEntity": 140,\n' +
            '    "identRevision": 194,\n' +
            '    "activationType": { "identActivationType": 1 }\n' +
            "  }\n" +
            "}",
        },
      ],
    },
    {
      group: "Kategori",
      items: [
        {
          method: "GET",
          path: "/api/v1/category/lists",
          auth: "jwt",
          desc: "List kategori pada sebuah akun.",
          params: "query: idAkun",
          returns: '{ "IdAkun": <id>, "data": [CategoryPO] }',
        },
        {
          method: "GET",
          path: "/api/v1/category/detail",
          auth: "jwt",
          desc: "Detail satu kategori.",
          params: "query: idAkun, idC",
          returns: "CategoryPO",
        },
        {
          method: "POST",
          path: "/api/v1/category",
          auth: "jwt",
          desc: "Buat kategori.",
          params: "body: category_name, category_type, akunKeuangan:{id}",
          returns: "CategoryPO",
        },
        {
          method: "PUT",
          path: "/api/v1/category",
          auth: "jwt",
          desc: "Update kategori.",
          params: "body: id, category_name, category_type",
          returns: "CategoryPO",
        },
      ],
    },
    {
      group: "Transaksi",
      items: [
        {
          method: "GET",
          path: "/api/v1/transaksikeuangan/lists",
          auth: "jwt",
          desc: "List transaksi pada sebuah akun, urut transactionDate desc.",
          params: "query: idAkun",
          returns: '{ "IdAkun": <id>, "data": [TransaksiKeuanganPO] }',
        },
        {
          method: "GET",
          path: "/api/v1/transaksikeuangan/detail",
          auth: "jwt",
          desc: "Detail satu transaksi.",
          params: "query: idAkun, idTk",
          returns: '{ "IdAkun": <id>, "data": TransaksiKeuanganPO }',
        },
        {
          method: "POST",
          path: "/api/v1/transaksikeuangan",
          auth: "jwt",
          desc: "Buat transaksi. Otomatis mengirim Settlement Instruction lewat JMS.",
          params:
            "body: name, description, jenis, nominal, transactionDate, idAkunKeuangan, category:{id}, externalreference",
          returns: "TransaksiKeuanganPO",
          note: "jenis 1=CREDIT, 2=DEBIT. transactionDate format yyyy-MM-dd'T'HH:mm:ss",
        },
        {
          method: "PUT",
          path: "/api/v1/transaksikeuangan",
          auth: "jwt",
          desc: "Update transaksi.",
          params:
            "body: id, name, description, jenis, nominal, transactionDate, idAkunKeuangan, category:{id}",
          returns: "TransaksiKeuanganPO",
        },
      ],
    },
    {
      group: "Integration",
      items: [
        {
          method: "GET",
          path: "/api/v1/integration",
          auth: "public",
          desc: "Resend/replay seluruh transaksi yang belum masuk settlement engine.",
          params: "-",
          returns: '{ "size": "<jumlah transaksi>" }',
          note: "berpotensi berat - gunakan dengan hati-hati",
        },
      ],
    },
    {
      group: "User (v2)",
      items: [
        {
          method: "GET",
          path: "/api/v2/user/fetchUserRoles",
          auth: "jwt",
          desc: "Daftar seluruh user role untuk menu User Roles.",
          returns: "UserRole[]",
        },
        {
          method: "GET",
          path: "/api/v2/user/getAuthLevels",
          auth: "jwt",
          desc: "Daftar auth level function; berbeda dari access level role.",
          returns: "AuthLevel[]",
        },
        {
          method: "GET",
          path: "/api/v2/user/getAccessLevels",
          auth: "jwt",
          desc: "Pilihan Authorization level role beserta ID dan nama; View digunakan sebagai default.",
          returns: "AccessLevel[]",
        },
        {
          method: "PUT",
          path: "/api/v2/user/update-user-role",
          auth: "jwt",
          encoding: "form",
          desc: "Edit role tersimpan melalui PUT dengan form. Kirim seluruh function yang masih dipilih.",
          params:
            "form: identUserRole, shortname, name, description, activationStatus, applicableForPOA, internal, userRoleFunctions[i].function.identFunction, .accessLevel.identAccessLevel",
          returns: "UserRole",
        },
        {
          method: "GET",
          path: "/api/v2/user/getUserRoles/{shortName}",
          auth: "jwt",
          desc: "Cari role non-internal. Gunakan wildcard * di awal/akhir untuk pencarian sebagian.",
          params: "path: shortName",
          returns: "UserRole[]",
        },
        {
          method: "GET",
          path: "/api/v2/user/getAllPermissionFunctions",
          auth: "jwt",
          desc: "Function untuk menyusun role; default access level View. Auth level function berbeda dari access level role.",
          params: "-",
          returns: "UserRoleFunction[]",
        },
        {
          method: "POST",
          path: "/api/v2/user/create-permission-profile",
          auth: "jwt",
          encoding: "form",
          desc: "Buat shared permission profile sebelum membuat user. Simpan identPermissionProfile hasil respons.",
          params:
            "form: name, userRoles[i].identUserRole, .shortname, .name, .activationStatus",
          returns: "PermissionProfile",
          formExample: {
            name: "AKN/USERNAME",
            "userRoles[0].identUserRole": "ROLE_ID",
            "userRoles[0].shortname": "ROLE_SHORT_NAME",
            "userRoles[0].name": "ROLE_NAME",
            "userRoles[0].activationStatus": "Active",
          },
        },
        {
          method: "GET",
          path: "/api/v2/user/fetchAuthorizedPermissionProfiles",
          auth: "jwt",
          desc: "Profile terotorisasi milik sesi login, termasuk roles, function, dan access level untuk akses GUI serta assignment yang diizinkan.",
          returns: "PermissionProfile[]",
        },
        {
          method: "PUT",
          path: "/api/v2/user/update-permission-profile",
          auth: "jwt",
          encoding: "form",
          desc: "Simpan nama dan roles profile. Pertahankan pemilik profile individual dan sertakan semua role yang masih dipilih.",
          params:
            "form: identPermissionProfile, name, userRoles[i].identUserRole, userAccount.ident (jika individual)",
          returns: "PermissionProfile",
        },
        {
          method: "POST",
          path: "/api/v2/user/create-user-role",
          auth: "jwt",
          encoding: "form",
          desc: "Buat role dengan function terpilih. View=2, Initiate=3, Approve=4; ambil identitas function dan auth level dari API.",
          params:
            "form: shortname, name, description, activationStatus, userRoleFunctions[i].function.identFunction, .accessLevel.identAccessLevel",
          returns: "UserRole",
          formExample: {
            shortname: "ROLE_SHORT_NAME",
            name: "ROLE_NAME",
            activationStatus: "Active",
            "userRoleFunctions[0].function.identFunction": "FUNCTION_ID",
            "userRoleFunctions[0].accessLevel.identAccessLevel":
              "ACCESS_LEVEL_ID",
          },
        },
        {
          method: "POST",
          path: "/api/v2/user/change-password",
          auth: "jwt",
          desc: "Ubah password melalui endpoint khusus tanpa mengganti assignment permission profile.",
          params: "JSON: identUser, newPassword",
          returns: "UserPO",
        },
        {
          method: "GET",
          path: "/api/v2/user",
          auth: "jwt",
          desc: "List semua user (hanya master: identMaster is null).",
          params: "-",
          returns: "Users[]; identitas ada pada lifecycleEntity.identEntity",
        },
        {
          method: "GET",
          path: "/api/v2/user/{id}",
          auth: "jwt",
          desc: "Detail user. id yang tidak ada dibalas 200 dengan body kosong.",
          params: "path: id",
          returns: "Users DTO; identitas ada pada lifecycleEntity.identEntity",
        },
        {
          method: "POST",
          path: "/api/v2/user",
          auth: "jwt",
          desc: "Buat user dan profile individual secara atomik, atau tugasikan profile tersimpan. Verifikasi user dan assignment setelah POST, tanpa PUT otomatis.",
          params:
            "body JSON: email, password, name, username, permissionProfiles:[{identPermissionProfile:0,name,userRoles}] untuk individual baru atau [{identPermissionProfile:ID}] untuk profile tersimpan, lifecycleEntity:{activationType:{identActivationType}}",
          returns: "UserPO",
          note: "Individual baru memakai identPermissionProfile:0 dan role dari katalog. Shared profile memakai ID tersimpan. Verifikasi hasil sebelum mengulang request yang belum terkonfirmasi.",
          example:
            "{\n" +
            '  "name": "Budi",\n' +
            '  "username": "budi",\n' +
            '  "email": "budi@example.com",\n' +
            '  "password": "rahasia123",\n' +
            '  "permissionProfiles": [{ "identPermissionProfile": 123 }],\n' +
            '  "lifecycleEntity": { "activationType": { "identActivationType": 1 } }\n' +
            "}",
        },
        {
          method: "PUT",
          path: "/api/v2/user",
          auth: "jwt",
          desc: "Update user. Backend membuat REVISI baru.",
          params:
            "body: email, name, username, permissionProfiles:[{identPermissionProfile}], lifecycleEntity:{identEntity, identRevision, activationType:{identActivationType}}",
          returns: "UserPO",
          note:
            "WAJIB lifecycleEntity.identEntity (satu-satunya penentu record target) dan " +
            'WAJIB lifecycleEntity.activationType. Field "id" di level atas tidak dibaca. ' +
            "Pertahankan permissionProfiles dari data terbaru. Gunakan endpoint change-password untuk perubahan password. Deployment lama perlu pemeriksaan kompatibilitas.",
          example:
            "{\n" +
            '  "name": "Budi Santoso",\n' +
            '  "username": "budi",\n' +
            '  "email": "budi@example.com",\n' +
            '  "permissionProfiles": [{ "identPermissionProfile": 123 }],\n' +
            '  "lifecycleEntity": {\n' +
            '    "identEntity": 31,\n' +
            '    "identRevision": 62,\n' +
            '    "activationType": { "identActivationType": 1 }\n' +
            "  }\n" +
            "}",
        },
        {
          method: "DELETE",
          path: "/api/v2/user/{id}",
          auth: "jwt",
          desc:
            "Hapus user (lifecycle delete). Hanya menerima revisi Ready dengan " +
            "revisionEffectiveFrom kosong - master selalu gagal HTTP 500.",
          params: "path: id",
          returns: "true",
          note: "Hapus manual di database bila master yang dituju.",
        },
      ],
    },
    {
      group: "Audit",
      items: [
        {
          method: "GET",
          path: "/event/evententries",
          auth: "jwt",
          desc: "Ambil entry audit trail untuk satu event.",
          params: "query: eventId",
          returns: "JSON array hasil Gson (bukan wrapper data)",
        },
      ],
    },
    {
      group: "File",
      items: [
        {
          method: "POST",
          path: "/fileupload/{nama}",
          auth: "jwt + header roles",
          desc: 'Upload file ke folder input. Butuh header "filter" dan "roles".',
          params:
            "multipart: file | header: filter=PARTICIPANT:<nama>, roles=<role>",
          returns: '{ "filename": "<nama file>" }',
          note: "role harus salah satu dari filetransfer.roles",
        },
      ],
    },
    {
      group: "Operasional",
      items: [
        {
          method: "GET",
          path: "/actuator/health",
          auth: "jwt",
          desc: "Health check Spring Boot.",
          params: "-",
          returns: '{ "status": "UP" }',
        },
        {
          method: "GET",
          path: "/admin",
          auth: "jwt",
          desc: "Halaman thymeleaf sederhana (bukan API).",
          params: "query: Path",
          returns: "HTML",
        },
      ],
    },
    {
      group: "Daily Schedule",
      items: [
        {
          method: "GET",
          path: "/dailyschedule/ping",
          auth: "none",
          desc: "Gate halaman Daily Schedule. Hanya respons 2xx yang mengizinkan halaman dibuka. Semua /dailyschedule/** mengirim header user, roles, filter dari user login.",
          params:
            "header: user=<USERNAME uppercase>, roles=ADMIN:USER, filter=Participant:AKN/<USERNAME>,EffectiveUserIdent:<id>,EffectiveUserAccountIdent:<id>,EffectivePermissionProfileIdent:<id>,IsAdmin:false",
          returns: "body bebas (hanya status HTTP yang dipakai)",
        },
        {
          method: "GET",
          path: "/dailyschedule/event/scheduled",
          auth: "none",
          desc: "Daftar scheduled event pada satu hari, difilter status dan business service.",
          params:
            "query: _batch, _maxItems, _scheduleday, Istatus, _business_service (wajib satu ID; default 1)",
          returns: "array ScheduledEventMsg",
          note:
            "Konvensi filter: <qualifier><columnName>. I = IN (nilai dipisah koma), " +
            "E dan _ = sama dengan, K = LIKE, N = NOT IN, L/G/l/g = perbandingan. " +
            "Kolom yang tidak dikenal diabaikan diam-diam tanpa error.",
        },
        {
          method: "GET",
          path: "/dailyschedule/business-services",
          auth: "none",
          desc: "Daftar business service untuk mengisi form filter.",
          params: "-",
          returns: "array BusinessServiceDefMsg { id, name, calendar }",
        },
        {
          method: "GET",
          path: "/dailyschedule/daily-schedule-event-actions",
          auth: "none",
          desc: "Daftar action definition untuk membantu menampilkan metadata event.",
          params: "-",
          returns:
            "array DailyScheduleEventAction { id, name, beanName, needsConfirmation, nonTransactional, triggerName }",
        },
        {
          method: "GET",
          path: "/dailyschedule/scheduledEvent/{id}",
          auth: "none",
          desc: "Mengambil objek ScheduledEvent lengkap sebelum trigger, force run, atau repeat.",
          params: "path: id",
          returns:
            "ScheduledEventMsg lengkap dengan dailySchedule, eventAction, parameters, dependencies",
        },
        {
          method: "POST",
          path: "/dailyschedule/scheduledEvent/triggerEvent",
          auth: "none",
          desc: "Menjalankan event dengan operationType TRIGGER.",
          params: "JSON: ScheduledEventMsg lengkap; operationType=TRIGGER",
          returns: "respons service",
          note: "UI selalu meminta konfirmasi sebelum mengirim aksi.",
        },
        {
          method: "POST",
          path: "/dailyschedule/scheduledEvent/triggerEvent/forcedRun",
          auth: "none",
          desc: "Menjalankan paksa event dengan operationType FORCED_TRIGGER.",
          params:
            "JSON: ScheduledEventMsg lengkap; operationType=FORCED_TRIGGER",
          returns: "respons service",
          note: "Force run dapat melewati dependency; UI menampilkan konfirmasi peringatan.",
        },
        {
          method: "POST",
          path: "/dailyschedule/scheduledEvent/repeat",
          auth: "none",
          desc: "Mengulang event pada scheduledTime baru.",
          params:
            "JSON: ScheduledEventMsg lengkap; operationType=null; scheduledTime ISO date-time",
          returns: "respons service",
          note: "UI meminta waktu pengulangan dan konfirmasi sebelum mengirim.",
        },
      ],
    },
  ],
};
