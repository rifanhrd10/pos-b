import {
  BarChart2,
  Clock,
  LayoutDashboard,
  Printer,
  Settings,
  Shield,
  ShoppingBag,
  Store,
  Tag,
  Users,
  SlidersHorizontal,
  ClipboardCheck,
  Building2,
  Percent,
  ReceiptText,
  Wallet,
  UserCog,
  Package,
  LayoutGrid,
  Armchair,
  Receipt,
  TrendingDown,
} from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: string;
  permission?: string;
};

export type NavSection = {
  label: string;
  description: string;
  items: string[];
};

export const navItems: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, permission: "dashboard.view" },
  { href: "/pos", label: "POS Kasir", icon: Store, permission: "pos.access" },
  { href: "/reports/sales/transactions", label: "Riwayat Transaksi", icon: ReceiptText, permission: "reports.view" },
  { href: "/shifts", label: "Shift Kasir", icon: Clock, permission: "pos.close_shift" },
  { href: "/expenses", label: "Pengeluaran Harian", icon: Receipt, permission: "pos.access" },
  { href: "/products", label: "Daftar Produk", icon: LayoutGrid, permission: "products.view" },
  { href: "/categories", label: "Kategori", icon: Tag, permission: "products.view" },
  { href: "/master-variants", label: "Master Varian", icon: SlidersHorizontal, permission: "products.manage" },
  { href: "/master-toppings", label: "Master Topping", icon: Tag, permission: "products.manage" },
  { href: "/products/new", label: "Tambah Produk", icon: ShoppingBag, permission: "products.manage" },
  { href: "/inventory/opname", label: "Stok Opname", icon: ClipboardCheck, permission: "inventory.manage" },
  { href: "/customers", label: "Pelanggan", icon: Users, permission: "customers.view" },
  { href: "/promos", label: "Promo & Diskon", icon: Tag, permission: "promos.view" },
  { href: "/reports/sales", label: "Penjualan", icon: BarChart2, permission: "reports.view" },
  { href: "/reports/products", label: "Produk Terlaris", icon: ShoppingBag, permission: "reports.view" },
  { href: "/reports/cashier", label: "Per Kasir", icon: Users, permission: "reports.view" },
  { href: "/reports/inventory", label: "Laporan Stock", icon: Package, permission: "reports.view" },
  { href: "/reports/expenses", label: "Pengeluaran", icon: TrendingDown, permission: "reports.view" },
  { href: "/employees", label: "Karyawan", icon: Users, permission: "employees.view" },
  { href: "/outlets", label: "Outlet", icon: Store, permission: "settings.manage" },
  { href: "/tables", label: "Master Meja", icon: Armchair, permission: "outlets.manage" },
  { href: "/roles", label: "Role & Akses", icon: Shield, permission: "settings.roles" },
  { href: "/settings/business", label: "Profil Bisnis", icon: Building2, permission: "settings.manage" },
  { href: "/settings/tax", label: "Pajak & Service", icon: Percent, permission: "settings.manage" },
  { href: "/settings/receipt", label: "Template Struk", icon: ReceiptText, permission: "settings.manage" },
  { href: "/settings/payment", label: "Metode Bayar", icon: Wallet, permission: "settings.manage" },
  { href: "/settings/printer", label: "Printer", icon: Printer, permission: "settings.manage" },
  { href: "/settings", label: "Pengaturan", icon: Settings, permission: "settings.manage" },
  { href: "/settings/account", label: "Pengaturan Akun", icon: UserCog, permission: "settings.manage" },
];

export const navSections: NavSection[] = [
  {
    label: "Ringkasan",
    description: "Overview dan statistik utama.",
    items: ["/dashboard"],
  },
  {
    label: "POS Kasir",
    description: "Transaksi dan shift kasir.",
    items: ["/pos", "/reports/sales/transactions", "/shifts", "/expenses"],
  },
  {
    label: "Produk",
    description: "Kelola produk dan kategori.",
    items: ["/products", "/categories", "/master-variants", "/master-toppings"],
  },
  {
    label: "Inventori",
    description: "Kelola stok opname.",
    items: ["/inventory/opname"],
  },
  {
    label: "Pelanggan & Promo",
    description: "CRM dan promo diskon.",
    items: ["/customers", "/promos"],
  },
  {
    label: "Laporan",
    description: "Laporan penjualan dan analitik.",
    items: [
      "/reports/sales",
      "/reports/products",
      "/reports/cashier",
      "/reports/inventory",
      "/reports/expenses",
    ],
  },
  {
    label: "Operasional",
    description: "Kelola karyawan, outlet, dan peran.",
    items: ["/employees", "/outlets", "/tables", "/roles"],
  },
  {
    label: "Pengaturan",
    description: "Konfigurasi bisnis dan sistem.",
    items: [
      "/settings/business",
      "/settings/tax",
      "/settings/receipt",
      "/settings/payment",
      "/settings/printer",
    ],
  },
  {
    label: "Akun",
    description: "Akun dan keamanan.",
    items: ["/settings/account"],
  },
];
