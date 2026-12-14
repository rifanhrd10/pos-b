export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export type ApiAuthType = "bearer" | "session" | "public" | "webhook";

export interface ApiFieldDoc {
  name: string;
  type: string;
  required?: boolean;
  defaultValue?: string;
  description: string;
}

export interface ApiResponseExample {
  status: number;
  label: string;
  body: string;
}

export interface ApiEndpointDoc {
  id: string;
  group: string;
  method: HttpMethod;
  path: string;
  title: string;
  summary: string;
  auth: ApiAuthType;
  contentType?: "application/json" | "multipart/form-data" | "json-or-multipart";
  pathParams?: ApiFieldDoc[];
  queryParams?: ApiFieldDoc[];
  headers?: ApiFieldDoc[];
  bodyFields?: ApiFieldDoc[];
  multipartFields?: { name: string; type: "text" | "file"; required?: boolean; defaultValue?: string; description: string }[];
  requestExample?: string;
  responses: ApiResponseExample[];
}

export const API_GROUPS = [
  {
    id: "auth-device",
    label: "Auth & Device (Android)",
    description: "Autentikasi JWT mobile, aktivasi PIN, refresh token, dan setup perangkat kasir.",
  },
  {
    id: "kasir-public",
    label: "Kasir Publik (Kode Toko)",
    description: "Akses kasir menggunakan kode toko dan PIN kasir tanpa login email.",
  },
  {
    id: "shifts",
    label: "Shift Kasir",
    description: "Buka shift, cek shift berjalan, dan tutup shift kasir.",
  },
  {
    id: "sync",
    label: "Sinkronisasi & Katalog",
    description: "Bootstrap katalog penuh, delta sync pull, dan push transaksi offline.",
  },
  {
    id: "expenses",
    label: "Pengeluaran Harian",
    description: "CRUD pengeluaran operasional harian (es batu, galon, dll) beserta nota.",
  },
  {
    id: "reports",
    label: "Laporan (Android)",
    description: "Laporan harian kasir dan rekap laporan pengeluaran untuk aplikasi mobile.",
  },
  {
    id: "uploads",
    label: "Upload & Media",
    description: "Upload gambar untuk mobile (Bearer) maupun web (Session), serta akses file.",
  },
  {
    id: "web-internal",
    label: "Web Internal, AI & Webhook",
    description: "Endpoint internal dashboard web, fitur AI, data master, dan callback payment gateway.",
  },
] as const;

export const API_ENDPOINTS: ApiEndpointDoc[] = [
  // ─── AUTH & DEVICE ──────────────────────────────────────────────────────────
  {
    id: "v1-auth-login",
    group: "auth-device",
    method: "POST",
    path: "/api/v1/auth/login",
    title: "Login Mobile (Email & Password)",
    summary: "Login akun POS Android dan menerbitkan accessToken JWT serta refreshToken.",
    auth: "public",
    contentType: "application/json",
    bodyFields: [
      { name: "email", type: "string", required: true, defaultValue: "kasir@bayaro.id", description: "Email akun karyawan/owner" },
      { name: "password", type: "string", required: true, defaultValue: "password123", description: "Password akun" },
      { name: "deviceId", type: "string", required: true, defaultValue: "android-pos-001", description: "ID unik perangkat (min. 8 karakter)" },
      { name: "deviceName", type: "string", required: true, defaultValue: "Samsung Tab A9", description: "Nama perangkat kasir" },
    ],
    requestExample: JSON.stringify(
      {
        email: "kasir@bayaro.id",
        password: "password123",
        deviceId: "android-pos-001",
        deviceName: "Samsung Tab A9",
      },
      null,
      2,
    ),
    responses: [
      {
        status: 200,
        label: "Berhasil Login",
        body: JSON.stringify(
          {
            accessToken: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
            refreshToken: "r9f3kL8...",
            user: {
              id: "usr_01",
              businessId: "biz_01",
              name: "Demo Admin",
              email: "kasir@bayaro.id",
              role: "Owner",
              permissions: ["dashboard.view", "pos.access", "reports.view"],
            },
            entitlement: {
              plan: "pro",
              status: "trial",
              isActive: true,
            },
          },
          null,
          2,
        ),
      },
      {
        status: 401,
        label: "Kredensial Salah",
        body: JSON.stringify(
          {
            error: {
              code: "INVALID_CREDENTIALS",
              message: "Email atau password salah",
            },
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-auth-pin",
    group: "auth-device",
    method: "POST",
    path: "/api/v1/auth/pin",
    title: "Switch Kasir dengan PIN",
    summary: "Mengganti kasir aktif di perangkat yang sudah diaktivasi Admin/Owner menggunakan PIN 4-6 digit.",
    auth: "bearer",
    contentType: "application/json",
    bodyFields: [
      { name: "outletId", type: "string", required: true, description: "ID outlet aktif" },
      { name: "employeeId", type: "string", required: true, description: "ID karyawan kasir" },
      { name: "pin", type: "string", required: true, description: "PIN kasir (4-6 digit)" },
      { name: "deviceId", type: "string", required: true, description: "Harus sama dengan deviceId pada token aktif" },
    ],
    requestExample: JSON.stringify(
      {
        outletId: "out_01",
        employeeId: "emp_01",
        pin: "1234",
        deviceId: "android-pos-001",
      },
      null,
      2,
    ),
    responses: [
      {
        status: 200,
        label: "Berhasil Switch Kasir",
        body: JSON.stringify(
          {
            accessToken: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
            refreshToken: "newRefreshToken...",
            user: {
              id: "emp_01",
              businessId: "biz_01",
              name: "Rina Kasir",
              email: "rina@bayaro.id",
              role: "Kasir",
              permissions: ["pos.access", "products.view"],
            },
            entitlement: { plan: "pro", status: "trial", isActive: true },
            offlineCredential: { employeeId: "emp_01", pinHash: "..." },
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-auth-refresh",
    group: "auth-device",
    method: "POST",
    path: "/api/v1/auth/refresh",
    title: "Refresh Access Token",
    summary: "Merotasi refreshToken untuk mendapatkan accessToken dan refreshToken baru.",
    auth: "public",
    contentType: "application/json",
    bodyFields: [
      { name: "refreshToken", type: "string", required: true, description: "Refresh token aktif (min. 32 karakter)" },
      { name: "deviceId", type: "string", required: true, description: "ID perangkat yang sesuai sesi" },
    ],
    requestExample: JSON.stringify(
      {
        refreshToken: "your_refresh_token_here_minimum_32_characters",
        deviceId: "android-pos-001",
      },
      null,
      2,
    ),
    responses: [
      {
        status: 200,
        label: "Token Diperbarui",
        body: JSON.stringify(
          {
            accessToken: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
            refreshToken: "rotated_refresh_token...",
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-auth-logout",
    group: "auth-device",
    method: "POST",
    path: "/api/v1/auth/logout",
    title: "Logout Mobile Session",
    summary: "Mencabut (revoke) sesi perangkat aktif saat ini.",
    auth: "bearer",
    contentType: "application/json",
    requestExample: "{}",
    responses: [
      {
        status: 200,
        label: "Logout Berhasil",
        body: JSON.stringify({ success: true }, null, 2),
      },
    ],
  },
  {
    id: "v1-device-setup",
    group: "auth-device",
    method: "GET",
    path: "/api/v1/device/setup",
    title: "Setup Perangkat & Daftar Kasir",
    summary: "Mengambil info bisnis, daftar outlet aktif, dan kasir yang memiliki PIN (khusus Admin/Owner).",
    auth: "bearer",
    responses: [
      {
        status: 200,
        label: "Data Setup Perangkat",
        body: JSON.stringify(
          {
            business: { id: "biz_01", name: "Bayaro Coffee" },
            outlets: [{ id: "out_01", name: "Outlet Pusat", address: "Jl. Sudirman", isActive: true }],
            cashiers: [
              {
                id: "emp_01",
                name: "Rina Kasir",
                email: "rina@bayaro.id",
                role: "Kasir",
                permissions: ["pos.access"],
                outletIds: ["out_01"],
                hasPin: true,
              },
            ],
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-me",
    group: "auth-device",
    method: "GET",
    path: "/api/v1/me",
    title: "Profil Kasir Aktif",
    summary: "Mengambil profil user/karyawan, permission, dan outlet aktif pada sesi token.",
    auth: "bearer",
    responses: [
      {
        status: 200,
        label: "Profil Kasir",
        body: JSON.stringify(
          {
            id: "usr_01",
            businessId: "biz_01",
            employeeId: "emp_01",
            name: "Demo Admin",
            email: "kasir@bayaro.id",
            role: "Owner",
            permissions: ["dashboard.view", "pos.access", "reports.view"],
            outlets: [{ id: "out_01", name: "Bayaro Sudirman (Pusat)", isActive: true }],
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-subscription-status",
    group: "auth-device",
    method: "GET",
    path: "/api/v1/subscription/status",
    title: "Status Langganan / Entitlement",
    summary: "Mengecek status paket bisnis, trial, dan lisensi offline perangkat.",
    auth: "bearer",
    responses: [
      {
        status: 200,
        label: "Status Langganan",
        body: JSON.stringify(
          {
            plan: "pro",
            displayName: "Pro",
            status: "trial",
            isActive: true,
            licenseToken: "eyJhbGciOi...",
          },
          null,
          2,
        ),
      },
    ],
  },

  // ─── KASIR PUBLIK ───────────────────────────────────────────────────────────
  {
    id: "v1-kasir-store",
    group: "kasir-public",
    method: "POST",
    path: "/api/v1/kasir/store",
    title: "Lookup Toko by Kode Toko",
    summary: "Mencari informasi toko, template struk, dan daftar outlet aktif berdasarkan storeCode.",
    auth: "public",
    contentType: "application/json",
    bodyFields: [
      { name: "code", type: "string", required: true, defaultValue: "BAYARO01", description: "Kode unik toko" },
    ],
    requestExample: JSON.stringify({ code: "BAYARO01" }, null, 2),
    responses: [
      {
        status: 200,
        label: "Toko Ditemukan",
        body: JSON.stringify(
          {
            business: {
              id: "biz_01",
              name: "Bayaro Coffee",
              logo: "/uploads/logo.png",
              phone: "08123456789",
              address: "Jakarta",
              receiptSettings: {
                header1: "Bayaro Coffee",
                footer: "Terima kasih!",
                showLogo: true,
                showKasir: true,
              },
            },
            outlets: [{ id: "out_01", name: "Outlet Pusat", address: "Jakarta", city: "Jakarta", isActive: true }],
            cashiers: [],
          },
          null,
          2,
        ),
      },
      {
        status: 404,
        label: "Kode Toko Tidak Ditemukan",
        body: JSON.stringify(
          {
            error: { code: "STORE_CODE_NOT_FOUND", message: "Kode toko tidak ditemukan" },
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-kasir-pin",
    group: "kasir-public",
    method: "POST",
    path: "/api/v1/kasir/pin",
    title: "Login Kasir via Kode Toko + PIN",
    summary: "Autentikasi langsung kasir menggunakan storeCode, outletId, dan PIN 4-6 digit.",
    auth: "public",
    contentType: "application/json",
    bodyFields: [
      { name: "storeCode", type: "string", required: true, description: "Kode toko" },
      { name: "outletId", type: "string", required: true, description: "ID outlet yang dipilih" },
      { name: "pin", type: "string", required: true, description: "PIN kasir (4-6 digit)" },
      { name: "deviceId", type: "string", required: true, description: "ID perangkat (min. 8 karakter)" },
      { name: "deviceName", type: "string", required: true, description: "Nama perangkat" },
    ],
    requestExample: JSON.stringify(
      {
        storeCode: "BAYARO01",
        outletId: "out_01",
        pin: "1234",
        deviceId: "android-pos-001",
        deviceName: "Tablet Kasir 1",
      },
      null,
      2,
    ),
    responses: [
      {
        status: 200,
        label: "Berhasil Login PIN",
        body: JSON.stringify(
          {
            accessToken: "eyJhbGciOi...",
            refreshToken: "refreshToken...",
            user: {
              id: "emp_01",
              businessId: "biz_01",
              name: "Rina Kasir",
              email: "rina@bayaro.id",
              role: "Kasir",
              permissions: ["pos.access", "products.view"],
            },
            entitlement: { plan: "pro", status: "trial", isActive: true },
            offlineCredential: { employeeId: "emp_01", pinHash: "..." },
          },
          null,
          2,
        ),
      },
    ],
  },

  // ─── SHIFTS ─────────────────────────────────────────────────────────────────
  {
    id: "v1-shifts-current",
    group: "shifts",
    method: "GET",
    path: "/api/v1/shifts/current",
    title: "Cek Shift Aktif",
    summary: "Mengambil sesi shift kasir yang sedang terbuka (atau null jika belum buka shift).",
    auth: "bearer",
    responses: [
      {
        status: 200,
        label: "Shift Aktif",
        body: JSON.stringify(
          {
            activeSession: {
              id: "sess_01",
              outletId: "out_01",
              employeeId: "emp_01",
              openedAt: 1796360000000,
              closedAt: null,
              initialCash: 200000,
              closingCash: null,
              expectedCash: 450000,
              difference: null,
              cashSales: 250000,
              totalRevenue: 450000,
              totalOrders: 12,
              isOpen: true,
              isOverdue: false,
            },
            serverTime: 1796365927000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-shifts-open",
    group: "shifts",
    method: "POST",
    path: "/api/v1/shifts/open",
    title: "Buka Shift Kasir",
    summary: "Membuka sesi shift baru dengan modal kas awal (initialCash).",
    auth: "bearer",
    contentType: "application/json",
    bodyFields: [
      { name: "initialCash", type: "number (int >= 0)", required: true, defaultValue: "200000", description: "Modal kas awal di laci kasir (IDR)" },
      { name: "openedAt", type: "number (epoch ms)", required: false, description: "Opsional timestamp buka shift" },
    ],
    requestExample: JSON.stringify({ initialCash: 200000 }, null, 2),
    responses: [
      {
        status: 201,
        label: "Shift Dibuka",
        body: JSON.stringify(
          {
            activeSession: {
              id: "sess_01",
              outletId: "out_01",
              employeeId: "emp_01",
              initialCash: 200000,
              expectedCash: 200000,
              isOpen: true,
            },
            serverTime: 1796365927000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-shifts-close",
    group: "shifts",
    method: "POST",
    path: "/api/v1/shifts/close",
    title: "Tutup Shift Kasir",
    summary: "Menutup shift kasir aktif dengan jumlah kas akhir aktual (closingCash) dan catatan.",
    auth: "bearer",
    contentType: "application/json",
    bodyFields: [
      { name: "sessionId", type: "string", required: true, description: "ID sesi shift yang sedang aktif" },
      { name: "closingCash", type: "number (int >= 0)", required: true, description: "Total uang tunai aktual saat tutup shift" },
      { name: "note", type: "string", required: false, description: "Catatan tutup shift (maks. 500 karakter)" },
    ],
    requestExample: JSON.stringify(
      {
        sessionId: "sess_01",
        closingCash: 450000,
        note: "Shift pagi aman",
      },
      null,
      2,
    ),
    responses: [
      {
        status: 200,
        label: "Shift Ditutup",
        body: JSON.stringify(
          {
            closedSession: {
              id: "sess_01",
              initialCash: 200000,
              closingCash: 450000,
              expectedCash: 450000,
              difference: 0,
              isOpen: false,
            },
            serverTime: 1796365927000,
          },
          null,
          2,
        ),
      },
    ],
  },

  // ─── SYNC & KATALOG ─────────────────────────────────────────────────────────
  {
    id: "v1-sync-bootstrap",
    group: "sync",
    method: "GET",
    path: "/api/v1/sync/bootstrap",
    title: "Bootstrap Katalog Penuh",
    summary: "Mengunduh seluruh katalog awal (kategori, produk, varian, topping, outlet, meja, pelanggan, metode bayar) beserta sync cursor.",
    auth: "bearer",
    responses: [
      {
        status: 200,
        label: "Snapshot Katalog",
        body: JSON.stringify(
          {
            cursor: "120",
            categories: [{ id: "cat_01", name: "Coffee", sortOrder: 0 }],
            products: [{ id: "prd_01", name: "Es Kopi Susu", basePrice: 22000, stockQuantity: 50 }],
            outlets: [{ id: "out_01", name: "Outlet Pusat", isActive: true }],
            tables: [{ id: "tbl_01", name: "Meja 1", capacity: 4 }],
            customers: [],
            paymentMethods: [{ id: "pm_01", type: "CASH", name: "Cash", isEnabled: true }],
            entitlement: { plan: "pro", status: "trial", isActive: true },
            serverTime: 1796365927000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-sync-pull",
    group: "sync",
    method: "GET",
    path: "/api/v1/sync/pull",
    title: "Pull Delta Sinkronisasi",
    summary: "Mengambil perubahan data katalog secara inkremental setelah cursor terakhir.",
    auth: "bearer",
    queryParams: [
      { name: "cursor", type: "string", required: true, defaultValue: "0", description: "Urutan cursor sinkronisasi terakhir" },
    ],
    responses: [
      {
        status: 200,
        label: "Delta Perubahan",
        body: JSON.stringify(
          {
            cursor: "125",
            categories: [],
            products: [],
            outlets: [],
            tables: [],
            customers: [],
            paymentMethods: [],
            deleted: [],
            entitlement: { plan: "pro", status: "trial", isActive: true },
            serverTime: 1796365927000,
            hasMore: false,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-sync-push",
    group: "sync",
    method: "POST",
    path: "/api/v1/sync/push",
    title: "Push Mutasi Transaksi Offline",
    summary: "Mengirim batch transaksi offline (CREATE order) dari perangkat Android ke server.",
    auth: "bearer",
    contentType: "application/json",
    bodyFields: [
      { name: "licenseToken", type: "string", required: true, description: "Token lisensi offline dari endpoint subscription/status" },
      { name: "mutations", type: "array", required: true, description: "Daftar mutasi order offline (maks. 100 item)" },
    ],
    requestExample: JSON.stringify(
      {
        licenseToken: "eyJhbGciOi...",
        mutations: [
          {
            mutationId: "mut_001",
            entityType: "order",
            entityId: "ord_local_001",
            operation: "CREATE",
            deviceId: "android-pos-001",
            clientCreatedAt: 1796365900000,
            payload: {
              order: {
                id: "ord_local_001",
                orderNumber: "ORD-001",
                orderType: "TAKEAWAY",
                totalAmount: 22000,
              },
            },
          },
        ],
      },
      null,
      2,
    ),
    responses: [
      {
        status: 200,
        label: "Hasil Sinkronisasi",
        body: JSON.stringify(
          {
            acceptedMutationIds: ["mut_001"],
            rejected: [],
            entitlement: { plan: "pro", status: "trial", isActive: true },
          },
          null,
          2,
        ),
      },
    ],
  },

  {
    id: "v1-kasir-promos",
    group: "sync",
    method: "GET",
    path: "/api/v1/kasir/promos",
    title: "Daftar Promo & Diskon Aktif (Android)",
    summary: "Mengambil daftar promo/voucher/bundle/happy-hour yang sedang aktif beserta status eligibility dan estimasi diskon.",
    auth: "bearer",
    queryParams: [
      { name: "subtotal", type: "number", required: false, description: "Subtotal keranjang saat ini untuk menghitung eligibility minOrderAmount & estimasi potongan" },
      { name: "includeIneligible", type: "boolean", required: false, description: "Default true; set false untuk menyaring hanya promo yang memenuhi syarat" },
    ],
    responses: [
      {
        status: 200,
        label: "Daftar Promo Aktif",
        body: JSON.stringify(
          {
            promos: [
              {
                id: "prm_01",
                name: "Diskon Akhir Pekan",
                type: "VOUCHER",
                discountType: "PERCENTAGE",
                discountValue: 10,
                code: "WEEKEND10",
                minOrderAmount: 50000,
                maxDiscount: 20000,
                eligible: true,
                ineligibleReason: null,
                estimatedDiscount: 5000,
              },
            ],
            serverTime: 1764911750000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-kasir-promos-validate",
    group: "sync",
    method: "POST",
    path: "/api/v1/kasir/promos/validate",
    title: "Validasi Kode Voucher / Promo (Android)",
    summary: "Memvalidasi kode voucher atau promoId terhadap subtotal/items keranjang dan mengembalikan nominal potongan diskon resmi.",
    auth: "bearer",
    contentType: "application/json",
    bodyFields: [
      { name: "code", type: "string", required: false, defaultValue: "WEEKEND10", description: "Kode voucher (wajib salah satu: code atau promoId)" },
      { name: "promoId", type: "string", required: false, description: "ID promo yang dipilih dari daftar promo" },
      { name: "subtotal", type: "number", required: true, defaultValue: "75000", description: "Subtotal keranjang sebelum diskon" },
      { name: "items", type: "JSON array", required: false, defaultValue: "[{\"productId\":\"prd_01\",\"quantity\":2}]", description: "Daftar item [{productId, quantity}] (wajib untuk promo BUNDLE)" },
    ],
    requestExample: JSON.stringify(
      {
        code: "WEEKEND10",
        subtotal: 75000,
        items: [{ productId: "prd_01", quantity: 2 }],
      },
      null,
      2,
    ),
    responses: [
      {
        status: 200,
        label: "Promo Valid",
        body: JSON.stringify(
          {
            valid: true,
            promo: { id: "prm_01", name: "Diskon Akhir Pekan", type: "VOUCHER", code: "WEEKEND10" },
            subtotal: 75000,
            discountAmount: 7500,
            netSubtotal: 67500,
            serverTime: 1764911750000,
          },
          null,
          2,
        ),
      },
    ],
  },

  {
    id: "v1-kasir-customers-list",
    group: "sync",
    method: "GET",
    path: "/api/v1/kasir/customers",
    title: "Cari / List Pelanggan Kasir (Android)",
    summary: "Mencari dan mengambil daftar pelanggan aktif bisnis beserta total kunjungan & total belanja.",
    auth: "bearer",
    queryParams: [
      { name: "search", type: "string", required: false, description: "Filter nama, nomor HP, atau email pelanggan" },
      { name: "limit", type: "number", required: false, defaultValue: "30", description: "Maksimal data per halaman (1-100)" },
      { name: "offset", type: "number", required: false, defaultValue: "0", description: "Offset pagination" },
    ],
    responses: [
      {
        status: 200,
        label: "Daftar Pelanggan",
        body: JSON.stringify(
          {
            customers: [
              { id: "cust_01", name: "Budi Santoso", phone: "08123456789", totalVisits: 4, totalSpent: 150000 },
            ],
            pagination: { limit: 30, offset: 0, totalCount: 1, hasMore: false },
            serverTime: 1764911750000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-kasir-customers-create",
    group: "sync",
    method: "POST",
    path: "/api/v1/kasir/customers",
    title: "Tambah Pelanggan Baru dari Kasir (Android)",
    summary: "Menambahkan pelanggan baru dari layar kasir Android (otomatis mencatat syncChange).",
    auth: "bearer",
    contentType: "application/json",
    bodyFields: [
      { name: "name", type: "string", required: true, description: "Nama pelanggan (minimal 2 karakter)" },
      { name: "phone", type: "string", required: false, description: "Nomor HP/WhatsApp (unik per toko)" },
      { name: "email", type: "string", required: false, description: "Email pelanggan (opsional)" },
      { name: "notes", type: "string", required: false, description: "Catatan preferensi pelanggan (opsional)" },
    ],
    requestExample: JSON.stringify(
      {
        name: "Rina Wijaya",
        phone: "081299988877",
        email: "rina@contoh.com",
        notes: "Less sugar",
      },
      null,
      2,
    ),
    responses: [
      {
        status: 201,
        label: "Pelanggan Dibuat",
        body: JSON.stringify(
          {
            customer: { id: "cust_02", name: "Rina Wijaya", phone: "081299988877" },
            serverTime: 1764911750000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-kasir-payment-methods",
    group: "sync",
    method: "GET",
    path: "/api/v1/kasir/payment-methods",
    title: "Metode Pembayaran & Gambar QRIS Statis (Android)",
    summary: "Mengambil metode pembayaran aktif beserta URL lengkap gambar QRIS Statis yang di-upload dari Admin Panel.",
    auth: "bearer",
    queryParams: [
      { name: "includeDisabled", type: "boolean", required: false, defaultValue: "false", description: "Set 'true' untuk menyertakan metode pembayaran yang nonaktif" },
    ],
    responses: [
      {
        status: 200,
        label: "Daftar Metode Pembayaran & QRIS Statis",
        body: JSON.stringify(
          {
            paymentMethods: [
              { id: "pm_cash", type: "CASH", name: "Tunai", isEnabled: true, qrisImage: null, qrisImageUrl: null },
              { id: "pm_qris", type: "QRIS_STATIC", name: "QRIS Statis", isEnabled: true, qrisImage: "/uploads/qris.png", qrisImageUrl: "https://pos.bayaro.id/uploads/qris.png", qrisNote: "Scan lalu klik lunas" },
            ],
            qrisStatic: {
              id: "pm_qris",
              name: "QRIS Statis",
              qrisImage: "/uploads/qris.png",
              qrisImageUrl: "https://pos.bayaro.id/uploads/qris.png",
              qrisNote: "Scan lalu klik lunas",
            },
            serverTime: 1764911750000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-kasir-tables-status",
    group: "sync",
    method: "GET",
    path: "/api/v1/kasir/tables",
    title: "Status Meja & Pesanan Tertahan (Android)",
    summary: "Mengambil status real-time meja outlet (AVAILABLE, OCCUPIED, BILL_REQUESTED) beserta daftar pesanan belum dibayar (heldOrders).",
    auth: "bearer",
    queryParams: [
      { name: "outletId", type: "string", required: false, description: "Opsional ID outlet (default outlet aktif perangkat)" },
    ],
    responses: [
      {
        status: 200,
        label: "Status Meja & Held Orders",
        body: JSON.stringify(
          {
            outletId: "out_01",
            tables: [
              { id: "tbl_01", name: "Meja 1", capacity: 4, status: "OCCUPIED", orderId: "ord_draft_01", orderNumber: "TRX-20261205-0002", itemCount: 2, totalAmount: 55000 },
            ],
            heldOrders: [],
            serverTime: 1764911750000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-kasir-orders-hold-list",
    group: "sync",
    method: "GET",
    path: "/api/v1/kasir/orders/hold",
    title: "Daftar Pesanan Tertahan / Open Bill (Android)",
    summary: "Mengambil daftar pesanan DRAFT/ACTIVE yang tersimpan untuk outlet.",
    auth: "bearer",
    queryParams: [
      { name: "outletId", type: "string", required: false, description: "Opsional ID outlet" },
    ],
    responses: [
      {
        status: 200,
        label: "Daftar Held Orders",
        body: JSON.stringify(
          {
            outletId: "out_01",
            heldOrders: [
              { id: "ord_draft_01", orderNumber: "TRX-20261205-0002", orderType: "DINE_IN", tableName: "Meja 1", itemCount: 2, totalAmount: 55000 },
            ],
            serverTime: 1764911750000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-kasir-orders-hold-save",
    group: "sync",
    method: "POST",
    path: "/api/v1/kasir/orders/hold",
    title: "Simpan / Update Pesanan Tertahan / Open Bill (Android)",
    summary: "Membuat atau memperbarui pesanan DRAFT (Dine-In/Takeaway, item, varian, topping, pelanggan, promo) sekaligus menghitung subtotal/pajak/service/diskon resmi di server.",
    auth: "bearer",
    contentType: "application/json",
    bodyFields: [
      { name: "orderId", type: "string", required: false, description: "Isi jika mengupdate draft order yang sudah ada" },
      { name: "outletId", type: "string", required: false, description: "ID outlet (default outlet aktif perangkat)" },
      { name: "tableId", type: "string", required: false, description: "ID meja (wajib null jika TAKEAWAY)" },
      { name: "orderType", type: "DINE_IN | TAKEAWAY", required: false, defaultValue: "DINE_IN", description: "Tipe pesanan" },
      { name: "customerId", type: "string", required: false, description: "Opsional ID pelanggan" },
      { name: "promoId", type: "string", required: false, description: "Opsional ID promo" },
      { name: "promoCode", type: "string", required: false, description: "Opsional kode voucher promo" },
      { name: "items", type: "JSON array", required: true, defaultValue: "[{\"productId\":\"prd_01\",\"quantity\":1}]", description: "Array item pesanan [{productId, variantId?, variantSelections?, toppingIds?, quantity, notes?}]" },
    ],
    requestExample: JSON.stringify(
      {
        outletId: "out_01",
        tableId: "tbl_01",
        orderType: "DINE_IN",
        customerId: "cust_01",
        promoCode: "WEEKEND10",
        items: [
          { productId: "prd_01", quantity: 2, notes: "Less ice" },
        ],
      },
      null,
      2,
    ),
    responses: [
      {
        status: 201,
        label: "Draft Tersimpan",
        body: JSON.stringify(
          {
            transaction: { id: "ord_draft_01", orderNumber: "TRX-20261205-0002", status: "DRAFT", totalAmount: 55000 },
            serverTime: 1764911750000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-kasir-orders-detail",
    group: "sync",
    method: "GET",
    path: "/api/v1/kasir/orders/{id}",
    title: "Ambil Detail Order (Draft atau Lunas) (Android)",
    summary: "Mengambil detail lengkap order (untuk lanjut edit open bill maupun lihat transaksi lunas).",
    auth: "bearer",
    pathParams: [
      { name: "id", type: "string", required: true, description: "ID order (draft atau lunas)" },
    ],
    responses: [
      {
        status: 200,
        label: "Detail Order",
        body: JSON.stringify({ transaction: { id: "ord_draft_01", status: "DRAFT" }, receipt: {}, serverTime: 1764911750000 }, null, 2),
      },
    ],
  },
  {
    id: "v1-kasir-orders-cancel",
    group: "sync",
    method: "DELETE",
    path: "/api/v1/kasir/orders/{id}",
    title: "Batalkan Pesanan Tertahan / Draft (Android)",
    summary: "Menghapus pesanan DRAFT yang belum dibayar dan mengembalikan kuota promo bila ada.",
    auth: "bearer",
    pathParams: [
      { name: "id", type: "string", required: true, description: "ID draft order yang akan dibatalkan" },
    ],
    responses: [
      {
        status: 200,
        label: "Draft Dibatalkan",
        body: JSON.stringify({ ok: true, deletedOrderId: "ord_draft_01", serverTime: 1764911750000 }, null, 2),
      },
    ],
  },
  {
    id: "v1-kasir-orders-void",
    group: "sync",
    method: "POST",
    path: "/api/v1/kasir/orders/{id}/void",
    title: "Batalkan / Void Transaksi Lunas (Android)",
    summary: "Membatalkan (VOID) transaksi yang sudah PAID atau aktif (khusus Owner/Admin/role berizin pos.void), sekaligus memulihkan stok terlacak, kuota promo, dan omset.",
    auth: "bearer",
    contentType: "application/json",
    pathParams: [
      { name: "id", type: "string", required: true, description: "ID transaksi / order yang akan di-void" },
    ],
    bodyFields: [
      { name: "reason", type: "string", required: true, defaultValue: "Salah input menu", description: "Alasan pembatalan transaksi (minimal 3 karakter)" },
    ],
    requestExample: JSON.stringify({ reason: "Salah input menu" }, null, 2),
    responses: [
      {
        status: 200,
        label: "Transaksi Dibatalkan (VOID)",
        body: JSON.stringify(
          {
            id: "ord_01",
            orderNumber: "TRX-20261214-0001",
            status: "VOID",
            voidReason: "Salah input menu",
            restoredStockQty: 2,
            totalAmount: 55000,
            serverTime: 1764911750000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-kasir-payments-qris",
    group: "sync",
    method: "POST",
    path: "/api/v1/kasir/payments/qris",
    title: "Buat Pembayaran QRIS Dinamis / Statis (Android)",
    summary: "Membuat tagihan QRIS (via gateway Midtrans/Xendit jika aktif, atau QRIS Statis) untuk orderId yang ada atau langsung dari payload draft.",
    auth: "bearer",
    contentType: "application/json",
    bodyFields: [
      { name: "orderId", type: "string", required: false, description: "ID draft order yang sudah dibuat (atau kirim object 'draft')" },
      { name: "paymentMethodId", type: "string", required: false, description: "Opsional ID metode QRIS spesifik (Statis / Dinamis)" },
      { name: "referenceNo", type: "string", required: false, description: "Opsional nomor referensi / catatan pembayaran" },
      { name: "outletId", type: "string", required: false, description: "Opsional ID outlet" },
      { name: "draft", type: "JSON object", required: false, description: "Opsional payload {orderType, tableId?, items:[...]} jika order belum disimpan sebelumnya" },
    ],
    requestExample: JSON.stringify(
      {
        orderId: "ord_draft_01",
      },
      null,
      2,
    ),
    responses: [
      {
        status: 200,
        label: "Tagihan QRIS Dibuat",
        body: JSON.stringify(
          {
            paymentId: "pay_01",
            orderId: "ord_draft_01",
            orderNumber: "TRX-20261205-0002",
            method: "QRIS",
            provider: "MIDTRANS",
            isDynamicGateway: true,
            status: "PENDING",
            totalAmount: 55000,
            qrUrl: "https://...",
            externalId: "TRX-20261205-0002-1764911750000",
            serverTime: 1764911750000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-kasir-payments-status",
    group: "sync",
    method: "GET",
    path: "/api/v1/kasir/payments/{id}/status",
    title: "Cek Status Pembayaran QRIS (Android)",
    summary: "Polling status pembayaran QRIS (PENDING / PAID / FAILED / EXPIRED).",
    auth: "bearer",
    pathParams: [
      { name: "id", type: "string", required: true, description: "ID payment (paymentId)" },
    ],
    responses: [
      {
        status: 200,
        label: "Status Pembayaran",
        body: JSON.stringify(
          {
            paymentId: "pay_01",
            orderId: "ord_draft_01",
            status: "PAID",
            totalAmount: 55000,
            paidAt: 1764911750000,
            serverTime: 1764911750000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-kasir-payments-confirm",
    group: "sync",
    method: "POST",
    path: "/api/v1/kasir/payments/{id}/confirm",
    title: "Konfirmasi Lunas QRIS Statis / Manual (Android)",
    summary: "Menandai pembayaran QRIS PENDING menjadi PAID, memotong stok terlacak, dan mengembalikan data struk lengkap.",
    auth: "bearer",
    pathParams: [
      { name: "id", type: "string", required: true, description: "ID payment (paymentId) yang masih PENDING" },
    ],
    responses: [
      {
        status: 200,
        label: "Pembayaran Lunas",
        body: JSON.stringify(
          {
            transaction: { id: "ord_draft_01", status: "PAID", totalAmount: 55000 },
            receipt: { businessName: "Bayaro Coffee Demo" },
            serverTime: 1764911750000,
          },
          null,
          2,
        ),
      },
    ],
  },

  // ─── PENGELUARAN HARIAN ─────────────────────────────────────────────────────
  {
    id: "v1-expenses-list",
    group: "expenses",
    method: "GET",
    path: "/api/v1/expenses",
    title: "List Pengeluaran Harian",
    summary: "Mengambil daftar pengeluaran (default hari ini di Asia/Jakarta) beserta summary dan pagination.",
    auth: "bearer",
    queryParams: [
      { name: "date", type: "YYYY-MM-DD", required: false, description: "Filter tanggal spesifik (default: hari ini)" },
      { name: "startDate", type: "YYYY-MM-DD", required: false, description: "Tanggal awal periode" },
      { name: "endDate", type: "YYYY-MM-DD", required: false, description: "Tanggal akhir periode" },
      { name: "all", type: "boolean", required: false, description: "Isi 'true' untuk mengambil semua riwayat tanpa filter tanggal" },
      { name: "outletId", type: "string", required: false, description: "Opsional ID outlet (default outlet aktif perangkat)" },
      { name: "search", type: "string", required: false, description: "Cari kata kunci di keterangan" },
      { name: "limit", type: "number", required: false, defaultValue: "50", description: "Maksimal item per halaman (1-200)" },
      { name: "offset", type: "number", required: false, defaultValue: "0", description: "Offset pagination" },
    ],
    responses: [
      {
        status: 200,
        label: "Daftar Pengeluaran",
        body: JSON.stringify(
          {
            items: [
              {
                id: "exp_01",
                businessId: "biz_01",
                outletId: "out_01",
                outletName: "Bayaro Sudirman (Pusat)",
                employeeId: "emp_01",
                employeeName: "Demo Admin",
                description: "Beli es batu 2 kantong",
                amount: 20000,
                receiptUrl: "https://pos.bayaro.id/uploads/1796365000-nota.webp",
                receiptPath: "/uploads/1796365000-nota.webp",
                dateKey: "2026-12-04",
                expenseDate: 1796365000000,
                expenseDateIso: "2026-12-04T06:16:40.000Z",
                createdAt: 1796365000000,
                updatedAt: 1796365000000,
              },
            ],
            summary: {
              totalAmount: 20000,
              totalCount: 1,
              withReceiptCount: 1,
            },
            pagination: { limit: 50, offset: 0, totalCount: 1 },
            filters: {
              outletId: "out_01",
              all: false,
              date: "2026-12-04",
              startDate: null,
              endDate: null,
              search: null,
            },
            serverTime: 1796365927000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-expenses-create",
    group: "expenses",
    method: "POST",
    path: "/api/v1/expenses",
    title: "Tambah Pengeluaran",
    summary: "Mencatat pengeluaran baru. Mendukung payload JSON (dengan receiptUrl dari /api/v1/uploads) atau langsung multipart/form-data dengan file nota.",
    auth: "bearer",
    contentType: "json-or-multipart",
    bodyFields: [
      { name: "description", type: "string", required: true, defaultValue: "Beli galon air mineral", description: "Keterangan pengeluaran (2-255 karakter)" },
      { name: "amount", type: "number (int > 0)", required: true, defaultValue: "20000", description: "Nominal pengeluaran (IDR)" },
      { name: "receiptUrl", type: "string", required: false, description: "URL/path nota hasil dari POST /api/v1/uploads" },
      { name: "outletId", type: "string", required: false, description: "Opsional ID outlet" },
      { name: "expenseDate", type: "string | number", required: false, description: "YYYY-MM-DD, ISO string, atau epoch ms" },
    ],
    multipartFields: [
      { name: "description", type: "text", required: true, defaultValue: "Beli es batu 2 kantong", description: "Keterangan pengeluaran" },
      { name: "amount", type: "text", required: true, defaultValue: "15000", description: "Nominal (angka bulat)" },
      { name: "file", type: "file", required: false, description: "Foto nota terkompresi (JPG/PNG/WEBP, maks 5MB)" },
      { name: "expenseDate", type: "text", required: false, defaultValue: "2026-12-04", description: "Tanggal pengeluaran (YYYY-MM-DD)" },
    ],
    requestExample: JSON.stringify(
      {
        description: "Beli galon air mineral",
        amount: 20000,
        receiptUrl: "/uploads/nota-galon.webp",
        expenseDate: "2026-12-04",
      },
      null,
      2,
    ),
    responses: [
      {
        status: 201,
        label: "Pengeluaran Tersimpan",
        body: JSON.stringify(
          {
            item: {
              id: "exp_02",
              businessId: "biz_01",
              outletId: "out_01",
              outletName: "Bayaro Sudirman (Pusat)",
              employeeName: "Demo Admin",
              description: "Beli galon air mineral",
              amount: 20000,
              receiptUrl: "/uploads/nota-galon.webp",
              receiptPath: "/uploads/nota-galon.webp",
              dateKey: "2026-12-04",
              expenseDate: 1796365927000,
            },
            serverTime: 1796365927000,
          },
          null,
          2,
        ),
      },
      {
        status: 422,
        label: "Validasi Gagal",
        body: JSON.stringify(
          {
            error: {
              code: "VALIDATION_ERROR",
              message: "Nominal harus lebih dari 0",
            },
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-expenses-detail",
    group: "expenses",
    method: "GET",
    path: "/api/v1/expenses/{id}",
    title: "Detail Pengeluaran",
    summary: "Mengambil detail satu catatan pengeluaran berdasarkan ID.",
    auth: "bearer",
    pathParams: [
      { name: "id", type: "string", required: true, defaultValue: "exp_01", description: "ID pengeluaran" },
    ],
    responses: [
      {
        status: 200,
        label: "Detail Pengeluaran",
        body: JSON.stringify(
          {
            item: {
              id: "exp_01",
              description: "Beli es batu",
              amount: 15000,
              receiptUrl: "/uploads/nota.webp",
              dateKey: "2026-12-04",
            },
            serverTime: 1796365927000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-expenses-update",
    group: "expenses",
    method: "PATCH",
    path: "/api/v1/expenses/{id}",
    title: "Update Pengeluaran",
    summary: "Mengubah keterangan, nominal, tanggal, atau foto nota (JSON maupun multipart/form-data; PUT juga didukung).",
    auth: "bearer",
    contentType: "json-or-multipart",
    pathParams: [
      { name: "id", type: "string", required: true, defaultValue: "exp_01", description: "ID pengeluaran" },
    ],
    bodyFields: [
      { name: "description", type: "string", required: false, description: "Keterangan baru" },
      { name: "amount", type: "number", required: false, description: "Nominal baru" },
      { name: "receiptUrl", type: "string | null", required: false, description: "URL nota baru atau null untuk hapus nota" },
      { name: "expenseDate", type: "string | number", required: false, description: "Tanggal pengeluaran baru" },
    ],
    multipartFields: [
      { name: "description", type: "text", required: false, defaultValue: "Beli es batu kristal", description: "Keterangan baru" },
      { name: "amount", type: "text", required: false, defaultValue: "18000", description: "Nominal baru" },
      { name: "file", type: "file", required: false, description: "Ganti foto nota baru" },
    ],
    requestExample: JSON.stringify(
      {
        description: "Beli es batu kristal",
        amount: 18000,
      },
      null,
      2,
    ),
    responses: [
      {
        status: 200,
        label: "Berhasil Diperbarui",
        body: JSON.stringify(
          {
            item: {
              id: "exp_01",
              description: "Beli es batu kristal",
              amount: 18000,
              dateKey: "2026-12-04",
            },
            serverTime: 1796365927000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-expenses-delete",
    group: "expenses",
    method: "DELETE",
    path: "/api/v1/expenses/{id}",
    title: "Hapus Pengeluaran",
    summary: "Menghapus satu data pengeluaran berdasarkan ID.",
    auth: "bearer",
    pathParams: [
      { name: "id", type: "string", required: true, defaultValue: "exp_01", description: "ID pengeluaran" },
    ],
    responses: [
      {
        status: 200,
        label: "Berhasil Dihapus",
        body: JSON.stringify(
          {
            success: true,
            deletedId: "exp_01",
            serverTime: 1796365927000,
          },
          null,
          2,
        ),
      },
    ],
  },

  // ─── REPORTS ────────────────────────────────────────────────────────────────
  {
    id: "v1-kasir-history",
    group: "reports",
    method: "GET",
    path: "/api/v1/kasir/history",
    title: "Riwayat Transaksi Kasir (Android)",
    summary: "Mengambil daftar riwayat transaksi lunas lengkap beserta ringkasan omset, tren per jam, detail item/varian/topping/promo, dan pagination.",
    auth: "bearer",
    queryParams: [
      { name: "scope", type: "SHIFT | TODAY | ALL", required: false, description: "Cakupan transaksi: SHIFT (shift aktif kasir), TODAY (semua kasir outlet hari ini, default), ALL (semua riwayat outlet)" },
      { name: "outletId", type: "string", required: false, description: "Filter ID outlet yang dimiliki kasir/perangkat" },
      { name: "sessionId", type: "string", required: false, description: "ID sesi shift tertentu saat scope=SHIFT" },
      { name: "method", type: "ALL | CASH | QRIS | OTHER", required: false, description: "Filter metode pembayaran (atau nama metode spesifik)" },
      { name: "search", type: "string", required: false, description: "Cari nomor order, customer, kasir, meja, atau nama item" },
      { name: "date", type: "YYYY-MM-DD", required: false, description: "Filter khusus 1 tanggal WIB" },
      { name: "startDate", type: "YYYY-MM-DD", required: false, description: "Tanggal awal filter WIB" },
      { name: "endDate", type: "YYYY-MM-DD", required: false, description: "Tanggal akhir filter WIB" },
      { name: "limit", type: "number", required: false, description: "Jumlah item per halaman (1-200, default 50)" },
      { name: "offset", type: "number", required: false, description: "Offset pagination (default 0)" },
    ],
    responses: [
      {
        status: 200,
        label: "Daftar Riwayat Transaksi Kasir",
        body: JSON.stringify(
          {
            filters: {
              scope: "TODAY",
              outletId: "out_01",
              sessionId: null,
              method: "ALL",
              date: "2026-12-05",
              startDate: null,
              endDate: null,
              search: null,
            },
            summary: {
              totalOrders: 12,
              totalRevenue: 450000,
              cashRevenue: 250000,
              qrisRevenue: 200000,
              otherRevenue: 0,
              averageTransaction: 37500,
              openedAt: null,
            },
            pagination: {
              limit: 50,
              offset: 0,
              totalCount: 12,
              hasMore: false,
            },
            items: [
              {
                id: "ord_01",
                orderNumber: "TRX-20261205-0001",
                orderType: "DINE_IN",
                tableName: "Meja 2",
                kasirName: "Demo Kasir",
                totalAmount: 25300,
                payment: { method: "QRIS", status: "PAID" },
              },
            ],
            serverTime: 1764911750000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-kasir-history-detail",
    group: "reports",
    method: "GET",
    path: "/api/v1/kasir/history/{id}",
    title: "Detail & Struk Transaksi Kasir (Android)",
    summary: "Mengambil detail lengkap satu transaksi (item, varian, topping, promo, pembayaran) beserta pengaturan header/footer struk untuk reprint di Android.",
    auth: "bearer",
    pathParams: [
      { name: "id", type: "string", required: true, description: "ID transaksi / order" },
    ],
    responses: [
      {
        status: 200,
        label: "Detail Transaksi & Konfigurasi Struk",
        body: JSON.stringify(
          {
            transaction: {
              id: "ord_01",
              orderNumber: "TRX-20261205-0001",
              kasirName: "Demo Kasir",
              totalAmount: 25300,
              items: [],
            },
            receipt: {
              businessName: "Bayaro Coffee Demo",
              businessAddress: "Jl. Sudirman No. 1",
              businessPhone: "021-7654321",
              settings: { showLogo: true, thankYou: "Terima kasih!" },
            },
            serverTime: 1764911750000,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-reports-cashier-daily",
    group: "reports",
    method: "GET",
    path: "/api/v1/reports/cashier/daily",
    title: "Laporan Harian Kasir",
    summary: "Rekap transaksi PAID per metode pembayaran (Cash, QRIS, lainnya) dan shift kasir untuk 1 tanggal.",
    auth: "bearer",
    queryParams: [
      { name: "date", type: "YYYY-MM-DD", required: false, description: "Tanggal laporan (default: hari ini WIB)" },
    ],
    responses: [
      {
        status: 200,
        label: "Laporan Kasir Harian",
        body: JSON.stringify(
          {
            date: "2026-12-04",
            outletId: "out_01",
            totalOrders: 15,
            itemCount: 34,
            cashRevenue: 420000,
            qrisRevenue: 310000,
            otherRevenue: 0,
            totalRevenue: 730000,
            shifts: [],
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "v1-reports-expenses",
    group: "reports",
    method: "GET",
    path: "/api/v1/reports/expenses",
    title: "Laporan Pengeluaran (Android)",
    summary: "Rekapitulasi total pengeluaran, rata-rata per hari, breakdown harian, breakdown per outlet, dan rincian item.",
    auth: "bearer",
    queryParams: [
      { name: "date", type: "YYYY-MM-DD", required: false, description: "Jika diisi, laporan khusus 1 tanggal ini" },
      { name: "startDate", type: "YYYY-MM-DD", required: false, description: "Awal periode (default: 7 hari terakhir)" },
      { name: "endDate", type: "YYYY-MM-DD", required: false, description: "Akhir periode (default: hari ini)" },
      { name: "outletId", type: "string", required: false, description: "Filter ID outlet" },
      { name: "search", type: "string", required: false, description: "Filter keterangan" },
    ],
    responses: [
      {
        status: 200,
        label: "Laporan Pengeluaran",
        body: JSON.stringify(
          {
            filters: {
              outletId: "out_01",
              startDate: "2026-11-28",
              endDate: "2026-12-04",
              search: null,
            },
            summary: {
              totalAmount: 100000,
              totalCount: 1,
              withReceiptCount: 1,
              withoutReceiptCount: 0,
              activeDays: 1,
              averagePerDay: 100000,
              averagePerItem: 100000,
              highestAmount: 100000,
              highestDescription: "Testing",
            },
            dailyBreakdown: [{ date: "2026-12-04", totalAmount: 100000, count: 1 }],
            byOutlet: [{ outletId: "out_01", outletName: "Bayaro Sudirman (Pusat)", totalAmount: 100000, count: 1 }],
            items: [],
            serverTime: 1796365927000,
          },
          null,
          2,
        ),
      },
    ],
  },

  // ─── UPLOADS & MEDIA ────────────────────────────────────────────────────────
  {
    id: "v1-uploads",
    group: "uploads",
    method: "POST",
    path: "/api/v1/uploads",
    title: "Upload Gambar / Nota (Android)",
    summary: "Mengunggah foto nota (JPG, PNG, WEBP maks. 5MB) menggunakan Bearer token mobile.",
    auth: "bearer",
    contentType: "multipart/form-data",
    multipartFields: [
      { name: "file", type: "file", required: true, description: "File gambar terkompresi (JPG/PNG/WEBP, maks. 5MB)" },
    ],
    responses: [
      {
        status: 201,
        label: "Upload Berhasil",
        body: JSON.stringify(
          {
            success: true,
            url: "/uploads/1796365000-uuid-nota.webp",
            fullUrl: "https://pos.bayaro.id/uploads/1796365000-uuid-nota.webp",
            filename: "1796365000-uuid-nota.webp",
            size: 142310,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "web-upload",
    group: "uploads",
    method: "POST",
    path: "/api/upload",
    title: "Upload Gambar (Web Session)",
    summary: "Endpoint upload gambar untuk admin dashboard web (logo, produk, QRIS Statis, nota web).",
    auth: "session",
    contentType: "multipart/form-data",
    multipartFields: [
      { name: "file", type: "file", required: true, description: "File gambar (JPG/PNG/WEBP, maks. 5MB)" },
    ],
    responses: [
      {
        status: 200,
        label: "Upload Berhasil",
        body: JSON.stringify(
          {
            success: true,
            url: "/uploads/1796365000-uuid-file.webp",
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "media-get",
    group: "uploads",
    method: "GET",
    path: "/uploads/{filename}",
    title: "Ambil File Gambar Terupload",
    summary: "Menyajikan file gambar (nota, QRIS, foto produk) dengan Cache-Control immutable.",
    auth: "public",
    pathParams: [
      { name: "filename", type: "string", required: true, defaultValue: "example.webp", description: "Nama file hasil upload" },
    ],
    responses: [
      {
        status: 200,
        label: "Binary Image Stream",
        body: "/* Content-Type: image/webp | image/jpeg | image/png */",
      },
    ],
  },

  // ─── WEB INTERNAL, AI & WEBHOOK ─────────────────────────────────────────────
  {
    id: "web-plans",
    group: "web-internal",
    method: "GET",
    path: "/api/plans",
    title: "Daftar Paket Langganan",
    summary: "Mengambil daftar paket langganan beserta batas outlet, batas karyawan, fitur, dan harga.",
    auth: "public",
    responses: [
      {
        status: 200,
        label: "List Plan",
        body: JSON.stringify(
          [
            {
              id: "plan_starter",
              name: "starter",
              displayName: "Starter",
              maxOutlets: 1,
              maxEmployees: 5,
              features: ["dashboard.view", "pos.access"],
              price: 0,
            },
            {
              id: "plan_pro",
              name: "pro",
              displayName: "Pro",
              maxOutlets: 10,
              maxEmployees: 50,
              features: ["dashboard.view", "pos.access", "reports.view"],
              price: 199000,
            },
          ],
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "web-categories",
    group: "web-internal",
    method: "GET",
    path: "/api/categories",
    title: "Kategori Produk (Web Session)",
    summary: "Mengambil daftar kategori produk milik businessId tertentu.",
    auth: "session",
    queryParams: [
      { name: "businessId", type: "string", required: true, description: "ID bisnis aktif" },
    ],
    responses: [
      {
        status: 200,
        label: "List Kategori",
        body: JSON.stringify([{ id: "cat_01", name: "Minuman" }], null, 2),
      },
    ],
  },
  {
    id: "web-outlets",
    group: "web-internal",
    method: "GET",
    path: "/api/data/outlets",
    title: "Daftar Outlet Owner (Web Session)",
    summary: "Mengambil daftar outlet milik owner yang sedang login di dashboard web.",
    auth: "session",
    responses: [
      {
        status: 200,
        label: "List Outlet",
        body: JSON.stringify([{ id: "out_01", name: "Bayaro Sudirman (Pusat)" }], null, 2),
      },
    ],
  },
  {
    id: "web-roles",
    group: "web-internal",
    method: "GET",
    path: "/api/data/roles",
    title: "Daftar Role Owner (Web Session)",
    summary: "Mengambil daftar role karyawan milik owner yang sedang login.",
    auth: "session",
    responses: [
      {
        status: 200,
        label: "List Role",
        body: JSON.stringify(
          [
            { id: "role_owner", name: "Owner" },
            { id: "role_cashier", name: "Kasir" },
          ],
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "web-recent-transactions",
    group: "web-internal",
    method: "GET",
    path: "/api/dashboard/recent-transactions",
    title: "10 Transaksi Terakhir",
    summary: "Mengambil 10 order berstatus PAID terbaru untuk widget dashboard.",
    auth: "public",
    queryParams: [
      { name: "businessId", type: "string", required: true, description: "ID bisnis" },
    ],
    responses: [
      {
        status: 200,
        label: "Daftar Transaksi Terbaru",
        body: JSON.stringify(
          [
            {
              id: "ord_01",
              orderNumber: "ORD-20261204-001",
              outletName: "Bayaro Sudirman (Pusat)",
              employeeName: "Rina",
              method: "CASH",
              totalAmount: 45000,
              createdAt: "2026-12-04T06:00:00.000Z",
            },
          ],
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "web-onboarding-summary",
    group: "web-internal",
    method: "GET",
    path: "/api/onboarding/summary",
    title: "Ringkasan Onboarding Bisnis",
    summary: "Mengambil ringkasan profil bisnis, paket trial, outlet, dan jam operasional setelah onboarding.",
    auth: "session",
    responses: [
      {
        status: 200,
        label: "Ringkasan Onboarding",
        body: JSON.stringify(
          {
            businessName: "Bayaro Coffee",
            businessType: "Coffee Shop",
            planName: "Pro",
            trialEndsAt: "1 Januari 2100",
            outletCount: 1,
            outletNames: ["Pusat"],
            openTime: "08:00",
            closeTime: "22:00",
            hasShift: true,
            shiftCount: 2,
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "web-ai-recommend",
    group: "web-internal",
    method: "GET",
    path: "/api/ai/recommend",
    title: "Rekomendasi Bisnis AI",
    summary: "Menghasilkan insight & rekomendasi penjualan berbasis AI dari data transaksi bisnis aktif.",
    auth: "session",
    responses: [
      {
        status: 200,
        label: "Hasil Rekomendasi AI",
        body: JSON.stringify(
          {
            recommendations: [
              { title: "Bundling Kopi & Snack", impact: "Tinggi", detail: "..." },
            ],
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "web-ai-scan-menu",
    group: "web-internal",
    method: "POST",
    path: "/api/ai/scan-menu",
    title: "Scan Foto Menu AI (OCR)",
    summary: "Membaca foto daftar menu menggunakan Gemini AI untuk membuat draft produk otomatis.",
    auth: "session",
    contentType: "multipart/form-data",
    multipartFields: [
      { name: "file", type: "file", required: true, description: "Foto daftar menu restoran/kafe" },
    ],
    responses: [
      {
        status: 200,
        label: "Draft Menu Terdeteksi",
        body: JSON.stringify(
          {
            items: [{ name: "Es Kopi Susu", price: 22000, category: "Coffee" }],
          },
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "webhook-midtrans",
    group: "web-internal",
    method: "POST",
    path: "/api/payment/midtrans/callback",
    title: "Webhook Midtrans Callback",
    summary: "Menerima notifikasi status pembayaran dari Midtrans dengan verifikasi SHA512 signature_key.",
    auth: "webhook",
    contentType: "application/json",
    bodyFields: [
      { name: "order_id", type: "string", required: true, description: "External ID transaksi" },
      { name: "transaction_status", type: "string", required: true, description: "settlement | capture | expire | cancel | deny" },
      { name: "status_code", type: "string", required: false, description: "Kode status Midtrans (mis. 200)" },
      { name: "gross_amount", type: "string", required: false, description: "Total nominal tagihan" },
      { name: "signature_key", type: "string", required: true, description: "Signature key Midtrans" },
    ],
    requestExample: JSON.stringify(
      {
        order_id: "EXT-ORDER-001",
        transaction_status: "settlement",
        status_code: "200",
        gross_amount: "50000",
        signature_key: "sha512_signature_here",
      },
      null,
      2,
    ),
    responses: [
      {
        status: 200,
        label: "Callback Diterima",
        body: JSON.stringify({ ok: true }, null, 2),
      },
    ],
  },
  {
    id: "webhook-xendit",
    group: "web-internal",
    method: "POST",
    path: "/api/payment/xendit/callback",
    title: "Webhook Xendit Callback",
    summary: "Menerima notifikasi pembayaran Xendit dengan validasi header x-callback-token.",
    auth: "webhook",
    contentType: "application/json",
    headers: [
      { name: "x-callback-token", type: "string", required: true, description: "Verification token Xendit milik outlet/bisnis" },
    ],
    bodyFields: [
      { name: "external_id", type: "string", required: true, description: "External ID transaksi" },
      { name: "status", type: "string", required: true, description: "PAID | SETTLED | EXPIRED" },
    ],
    requestExample: JSON.stringify(
      {
        external_id: "EXT-ORDER-001",
        status: "PAID",
      },
      null,
      2,
    ),
    responses: [
      {
        status: 200,
        label: "Callback Diterima",
        body: JSON.stringify({ ok: true }, null, 2),
      },
    ],
  },
];
