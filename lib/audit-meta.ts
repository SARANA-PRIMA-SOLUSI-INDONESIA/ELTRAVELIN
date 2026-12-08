export const AUDIT_ACTION_OPTIONS = [
  { value: "CREATE", label: "Buat" },
  { value: "UPDATE", label: "Ubah" },
  { value: "DELETE", label: "Hapus" },
  { value: "STATUS_CHANGE", label: "Ubah Status" },
  { value: "LOGIN", label: "Login" },
] as const;

export const AUDIT_ENTITY_OPTIONS = [
  { value: "APP_SETTING", label: "Pengaturan" },
  { value: "BOOKING", label: "Pemesanan" },
  { value: "SCHEDULE", label: "Jadwal Harian" },
  { value: "SCHEDULE_TEMPLATE", label: "Template Jadwal" },
  { value: "ROUTE", label: "Rute" },
  { value: "ROUTE_STOP", label: "Titik Pemberhentian" },
  { value: "ADMIN", label: "Pengguna Admin" },
  { value: "PROMO", label: "Promo" },
  { value: "BANNER", label: "Banner" },
  { value: "VEHICLE", label: "Armada" },
  { value: "DRIVER", label: "Driver" },
  { value: "DRIVER_SCHEDULE", label: "Jadwal Driver" },
  { value: "TOUR_SERVICE", label: "Layanan Tour & Sewa" },
  { value: "TOUR_INQUIRY", label: "Inquiry Tour" },
  { value: "TOUR_QUOTE", label: "Penawaran Tour" },
  { value: "TOUR_BOOKING", label: "Booking Tour" },
  { value: "HOMEPAGE", label: "Homepage CMS" },
] as const;

export const AUDIT_ACTION_LABELS: Record<string, string> = Object.fromEntries(
  AUDIT_ACTION_OPTIONS.map((item) => [item.value, item.label])
);

export const AUDIT_ENTITY_LABELS: Record<string, string> = Object.fromEntries(
  AUDIT_ENTITY_OPTIONS.map((item) => [item.value, item.label])
);

export interface AuditLogFilterParams {
  search?: string;
  entity?: string;
  action?: string;
  actorId?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}
