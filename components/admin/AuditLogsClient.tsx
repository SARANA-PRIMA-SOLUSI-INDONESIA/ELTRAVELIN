"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  getAuditLogs,
  type AuditActorOption,
  type AuditLogRow,
  type AuditLogsResponse,
} from "@/app/actions/admin-audit";
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ACTION_OPTIONS,
  AUDIT_ENTITY_LABELS,
  AUDIT_ENTITY_OPTIONS,
} from "@/lib/audit-meta";

interface AuditLogsClientProps {
  initialData: AuditLogsResponse;
  actorOptions: AuditActorOption[];
  defaultDateFrom: string;
  defaultDateTo: string;
}

const ACTION_BADGE_STYLES: Record<string, string> = {
  CREATE: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  UPDATE: "bg-sky-50 text-sky-700 border border-sky-200",
  DELETE: "bg-red-50 text-red-700 border border-red-200",
  STATUS_CHANGE: "bg-amber-50 text-amber-800 border border-amber-200",
  LOGIN: "bg-navy-deep/10 text-navy-deep border border-navy-deep/20",
};

const ROLE_BADGE_STYLES: Record<string, string> = {
  SUPER_ADMIN: "bg-navy-deep text-white",
  ADMIN: "bg-gold-soft text-navy-deep",
  CS: "bg-surface-medium text-foreground/70",
};

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: "Super Admin",
  ADMIN: "Admin",
  CS: "CS",
};

function formatWib(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
  const time = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(d);
  return { date, time: `${time} WIB` };
}

function safeParseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function formatDiffValue(val: unknown): string {
  if (val === undefined) return "—";
  if (val === null) return "null";
  if (typeof val === "string") return val === "" ? '""' : val;
  if (typeof val === "boolean") return val ? "Ya (true)" : "Tidak (false)";
  if (typeof val === "number") return String(val);
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}

interface DiffEntry {
  key: string;
  before: unknown;
  after: unknown;
  status: "added" | "removed" | "changed" | "unchanged";
}

function computeObjectDiff(
  beforeObj: Record<string, unknown> | null,
  afterObj: Record<string, unknown> | null
): DiffEntry[] {
  const keys = new Set<string>([
    ...Object.keys(beforeObj ?? {}),
    ...Object.keys(afterObj ?? {}),
  ]);

  const entries: DiffEntry[] = [];
  for (const key of keys) {
    const hasBefore = beforeObj !== null && key in beforeObj;
    const hasAfter = afterObj !== null && key in afterObj;
    const beforeVal = hasBefore ? beforeObj[key] : undefined;
    const afterVal = hasAfter ? afterObj[key] : undefined;

    let status: DiffEntry["status"] = "unchanged";
    if (!hasBefore && hasAfter) {
      status = "added";
    } else if (hasBefore && !hasAfter) {
      status = "removed";
    } else if (JSON.stringify(beforeVal) !== JSON.stringify(afterVal)) {
      status = "changed";
    }

    entries.push({ key, before: beforeVal, after: afterVal, status });
  }

  return entries;
}

export default function AuditLogsClient({
  initialData,
  actorOptions,
  defaultDateFrom,
  defaultDateTo,
}: AuditLogsClientProps) {
  const [data, setData] = useState<AuditLogsResponse>(initialData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [search, setSearch] = useState("");
  const [entity, setEntity] = useState("ALL");
  const [action, setAction] = useState("ALL");
  const [actorId, setActorId] = useState("ALL");
  const [dateFrom, setDateFrom] = useState(defaultDateFrom);
  const [dateTo, setDateTo] = useState(defaultDateTo);
  const [page, setPage] = useState(initialData.page);
  const [pageSize, setPageSize] = useState<25 | 50>(25);

  const [selectedLog, setSelectedLog] = useState<AuditLogRow | null>(null);
  const [diffMode, setDiffMode] = useState<"changed" | "all" | "raw">("changed");

  const fetchLogs = useCallback(
    async (overrides?: {
      search?: string;
      entity?: string;
      action?: string;
      actorId?: string;
      dateFrom?: string;
      dateTo?: string;
      page?: number;
      pageSize?: 25 | 50;
    }) => {
      setLoading(true);
      setError("");
      try {
        const res = await getAuditLogs({
          search: overrides?.search ?? search,
          entity: overrides?.entity ?? entity,
          action: overrides?.action ?? action,
          actorId: overrides?.actorId ?? actorId,
          dateFrom: overrides?.dateFrom ?? dateFrom,
          dateTo: overrides?.dateTo ?? dateTo,
          page: overrides?.page ?? page,
          pageSize: overrides?.pageSize ?? pageSize,
        });
        setData(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Gagal memuat audit log.");
      } finally {
        setLoading(false);
      }
    },
    [search, entity, action, actorId, dateFrom, dateTo, page, pageSize]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedLog(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    void fetchLogs({ page: 1 });
  };

  const handleResetFilters = () => {
    setSearch("");
    setEntity("ALL");
    setAction("ALL");
    setActorId("ALL");
    setDateFrom(defaultDateFrom);
    setDateTo(defaultDateTo);
    setPage(1);
    void fetchLogs({
      search: "",
      entity: "ALL",
      action: "ALL",
      actorId: "ALL",
      dateFrom: defaultDateFrom,
      dateTo: defaultDateTo,
      page: 1,
    });
  };

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    void fetchLogs({ page: nextPage });
  };

  const handlePageSizeChange = (nextSize: 25 | 50) => {
    setPageSize(nextSize);
    setPage(1);
    void fetchLogs({ page: 1, pageSize: nextSize });
  };

  const exportUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (entity !== "ALL") params.set("entity", entity);
    if (action !== "ALL") params.set("action", action);
    if (actorId !== "ALL") params.set("actorId", actorId);
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    const qs = params.toString();
    return qs ? `/api/admin/audit-logs/export?${qs}` : "/api/admin/audit-logs/export";
  }, [search, entity, action, actorId, dateFrom, dateTo]);

  const parsedDetail = useMemo(() => {
    if (!selectedLog) return null;
    const before = safeParseJson(selectedLog.beforeJson);
    const after = safeParseJson(selectedLog.afterJson);
    const canStructuredDiff =
      (before === null || isPlainObject(before)) &&
      (after === null || isPlainObject(after)) &&
      (before !== null || after !== null);

    const diffEntries = canStructuredDiff
      ? computeObjectDiff(
          isPlainObject(before) ? before : null,
          isPlainObject(after) ? after : null
        )
      : [];

    const changedCount = diffEntries.filter((d) => d.status !== "unchanged").length;

    return {
      before,
      after,
      canStructuredDiff,
      diffEntries,
      changedCount,
    };
  }, [selectedLog]);

  return (
    <div className="flex flex-col gap-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="text-4xl font-display font-bold text-navy-deep">Audit Log</h1>
          <p className="text-foreground/60">
            Riwayat aktivitas perubahan data, konfigurasi, dan login admin secara terpusat.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void fetchLogs()}
            disabled={loading}
            className="min-h-11 px-5 py-2.5 rounded-xl border border-outline-ghost bg-white text-navy-deep text-xs font-bold hover:bg-surface-low transition-all flex items-center gap-2 disabled:opacity-50"
          >
            <i className={`ri-refresh-line ${loading ? "animate-spin" : ""}`}></i>
            Muat Ulang
          </button>
          <a
            href={exportUrl}
            className="min-h-11 bg-navy-deep text-white px-6 py-2.5 rounded-xl text-xs font-bold hover:bg-navy-deep/90 transition-all flex items-center gap-2"
          >
            <i className="ri-download-2-line"></i>
            Export CSV
          </a>
        </div>
      </div>

      {/* Filter Bar */}
      <form
        onSubmit={handleApplyFilters}
        className="bg-white p-6 rounded-[2rem] shadow-sm border border-outline-ghost flex flex-col gap-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
          <div className="lg:col-span-2 flex flex-col gap-1.5">
            <label
              htmlFor="audit-search"
              className="text-[11px] font-bold text-foreground/50 uppercase tracking-wider"
            >
              Pencarian
            </label>
            <div className="relative">
              <i className="ri-search-line absolute left-3.5 top-1/2 -translate-y-1/2 text-foreground/40"></i>
              <input
                id="audit-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Ringkasan, ID target, email, IP..."
                className="w-full min-h-11 pl-10 pr-4 py-2.5 rounded-xl border border-outline-ghost text-sm font-medium focus:outline-none focus:border-navy-deep"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="audit-entity"
              className="text-[11px] font-bold text-foreground/50 uppercase tracking-wider"
            >
              Modul
            </label>
            <select
              id="audit-entity"
              value={entity}
              onChange={(e) => setEntity(e.target.value)}
              className="min-h-11 px-3.5 py-2.5 rounded-xl border border-outline-ghost text-sm font-medium bg-white focus:outline-none focus:border-navy-deep cursor-pointer"
            >
              <option value="ALL">Semua Modul</option>
              {AUDIT_ENTITY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="audit-action"
              className="text-[11px] font-bold text-foreground/50 uppercase tracking-wider"
            >
              Aksi
            </label>
            <select
              id="audit-action"
              value={action}
              onChange={(e) => setAction(e.target.value)}
              className="min-h-11 px-3.5 py-2.5 rounded-xl border border-outline-ghost text-sm font-medium bg-white focus:outline-none focus:border-navy-deep cursor-pointer"
            >
              <option value="ALL">Semua Aksi</option>
              {AUDIT_ACTION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="audit-date-from"
              className="text-[11px] font-bold text-foreground/50 uppercase tracking-wider"
            >
              Dari Tanggal
            </label>
            <input
              id="audit-date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="min-h-11 px-3.5 py-2.5 rounded-xl border border-outline-ghost text-sm font-medium focus:outline-none focus:border-navy-deep"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="audit-date-to"
              className="text-[11px] font-bold text-foreground/50 uppercase tracking-wider"
            >
              Sampai Tanggal
            </label>
            <input
              id="audit-date-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="min-h-11 px-3.5 py-2.5 rounded-xl border border-outline-ghost text-sm font-medium focus:outline-none focus:border-navy-deep"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-end justify-between gap-4 pt-2 border-t border-outline-ghost/70">
          <div className="flex flex-col gap-1.5 sm:w-80">
            <label
              htmlFor="audit-actor"
              className="text-[11px] font-bold text-foreground/50 uppercase tracking-wider"
            >
              Admin / Aktor
            </label>
            <select
              id="audit-actor"
              value={actorId}
              onChange={(e) => setActorId(e.target.value)}
              className="min-h-11 px-3.5 py-2.5 rounded-xl border border-outline-ghost text-sm font-medium bg-white focus:outline-none focus:border-navy-deep cursor-pointer"
            >
              <option value="ALL">Semua Aktor</option>
              <option value="__SYSTEM__">Sistem / Tanpa Sesi</option>
              {actorOptions.map((actor) => (
                <option key={actor.id} value={actor.id}>
                  {actor.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-3 justify-end">
            <button
              type="button"
              onClick={handleResetFilters}
              className="min-h-11 px-5 py-2.5 rounded-xl text-xs font-bold text-foreground/60 hover:bg-surface-low transition-all"
            >
              Reset Filter
            </button>
            <button
              type="submit"
              disabled={loading}
              className="min-h-11 bg-navy-deep text-white px-6 py-2.5 rounded-xl text-xs font-bold hover:bg-navy-deep/90 transition-all flex items-center gap-2 disabled:opacity-50"
            >
              <i className="ri-filter-3-line"></i>
              Terapkan Filter
            </button>
          </div>
        </div>
      </form>

      {error && (
        <div className="bg-red-50 text-red-700 border border-red-200 p-4 rounded-2xl text-sm font-medium">
          {error}
        </div>
      )}

      {/* Table Card */}
      <div className="bg-white rounded-[2.5rem] shadow-sm border border-outline-ghost overflow-hidden">
        <div className="px-8 py-4 bg-surface-low border-b border-outline-ghost flex flex-wrap items-center justify-between gap-4">
          <span className="text-xs font-bold text-navy-deep/60 uppercase tracking-widest">
            {data.total.toLocaleString("id-ID")} Log Ditemukan
          </span>
          <div className="flex items-center gap-2 text-xs font-medium text-foreground/60">
            <span>Tampilkan:</span>
            <select
              aria-label="Baris per halaman"
              value={pageSize}
              onChange={(e) => handlePageSizeChange(Number(e.target.value) as 25 | 50)}
              className="px-3 py-1.5 rounded-lg border border-outline-ghost bg-white text-navy-deep font-bold cursor-pointer focus:outline-none focus:border-navy-deep"
            >
              <option value={25}>25 baris</option>
              <option value={50}>50 baris</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-surface-low/60 border-b border-outline-ghost">
                <th className="px-4 py-5 text-[11px] font-bold text-navy-deep uppercase tracking-wider pl-8 whitespace-nowrap">
                  Waktu (WIB)
                </th>
                <th className="px-4 py-5 text-[11px] font-bold text-navy-deep uppercase tracking-wider whitespace-nowrap">
                  Admin
                </th>
                <th className="px-4 py-5 text-[11px] font-bold text-navy-deep uppercase tracking-wider whitespace-nowrap">
                  Aksi
                </th>
                <th className="px-4 py-5 text-[11px] font-bold text-navy-deep uppercase tracking-wider whitespace-nowrap">
                  Modul & Target
                </th>
                <th className="px-4 py-5 text-[11px] font-bold text-navy-deep uppercase tracking-wider">
                  Ringkasan
                </th>
                <th className="px-4 py-5 text-[11px] font-bold text-navy-deep uppercase tracking-wider pr-8 text-center whitespace-nowrap">
                  Detail
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-ghost">
              {loading && data.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-8 py-20 text-center">
                    <div className="inline-block w-8 h-8 border-4 border-navy-deep/20 border-t-navy-deep rounded-full animate-spin"></div>
                  </td>
                </tr>
              ) : data.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-8 py-20 text-center text-sm text-foreground/50">
                    Tidak ada catatan audit untuk filter yang dipilih.
                  </td>
                </tr>
              ) : (
                data.items.map((row) => {
                  const ts = formatWib(row.createdAt);
                  return (
                    <tr
                      key={row.id}
                      className="hover:bg-surface-low/40 transition-colors align-top"
                    >
                      <td className="px-4 py-4 pl-8 whitespace-nowrap">
                        <div className="text-xs font-bold text-navy-deep tabular-nums">
                          {ts.date}
                        </div>
                        <div className="text-[11px] text-foreground/50 tabular-nums mt-0.5">
                          {ts.time}
                        </div>
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-navy-deep">
                            {row.actorName || (row.actorId ? "Admin" : "Sistem")}
                          </span>
                          {row.actorRole && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                ROLE_BADGE_STYLES[row.actorRole] ||
                                "bg-surface-medium text-foreground/70"
                              }`}
                            >
                              {ROLE_LABELS[row.actorRole] || row.actorRole}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-foreground/50 mt-0.5">
                          {row.actorEmail || (row.actorId ? row.actorId : "Otomatis / Publik")}
                        </div>
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap">
                        <span
                          className={`inline-block px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                            ACTION_BADGE_STYLES[row.action] ||
                            "bg-surface-medium text-foreground/70"
                          }`}
                        >
                          {AUDIT_ACTION_LABELS[row.action] || row.action}
                        </span>
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap">
                        <div className="text-xs font-bold text-navy-deep">
                          {AUDIT_ENTITY_LABELS[row.entity] || row.entity}
                        </div>
                        {row.entityId && (
                          <div
                            className="text-[11px] font-mono text-foreground/55 mt-0.5 max-w-[180px] truncate"
                            title={row.entityId}
                          >
                            {row.entityId}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-4 max-w-md">
                        <p className="text-sm text-foreground/80 leading-relaxed break-words">
                          {row.summary}
                        </p>
                      </td>

                      <td className="px-4 py-4 pr-8 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLog(row);
                            setDiffMode(row.beforeJson && row.afterJson ? "changed" : "all");
                          }}
                          className="min-h-11 min-w-11 px-3.5 py-2 rounded-xl bg-surface-low hover:bg-navy-deep hover:text-white text-navy-deep text-xs font-bold transition-all inline-flex items-center justify-center gap-1.5"
                          aria-label={`Lihat detail log ${row.id}`}
                        >
                          <i className="ri-eye-line"></i>
                          Detail
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-8 py-5 bg-surface-low/60 border-t border-outline-ghost flex flex-col sm:flex-row items-center justify-between gap-4">
          <span className="text-xs font-medium text-foreground/60">
            Halaman <strong className="text-navy-deep">{data.page}</strong> dari{" "}
            <strong className="text-navy-deep">{data.totalPages}</strong> (total{" "}
            {data.total.toLocaleString("id-ID")} entri)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handlePageChange(data.page - 1)}
              disabled={data.page <= 1 || loading}
              className="min-h-11 px-4 py-2 rounded-xl border border-outline-ghost bg-white text-xs font-bold text-navy-deep hover:bg-surface-low disabled:opacity-40 disabled:cursor-not-allowed transition-all"
            >
              <i className="ri-arrow-left-s-line mr-1"></i>
              Sebelumnya
            </button>
            <button
              type="button"
              onClick={() => handlePageChange(data.page + 1)}
              disabled={data.page >= data.totalPages || loading}
              className="min-h-11 px-4 py-2 rounded-xl border border-outline-ghost bg-white text-xs font-bold text-navy-deep hover:bg-surface-low disabled:opacity-40 disabled:cursor-not-allowed transition-all"
            >
              Berikutnya
              <i className="ri-arrow-right-s-line ml-1"></i>
            </button>
          </div>
        </div>
      </div>

      {/* Detail Slide-over Drawer */}
      {selectedLog && parsedDetail && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-navy-deep/40 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-detail-title"
          onClick={() => setSelectedLog(null)}
        >
          <div
            className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="px-6 py-5 border-b border-outline-ghost flex items-start justify-between gap-4 bg-surface-low/60">
              <div className="flex flex-col gap-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                      ACTION_BADGE_STYLES[selectedLog.action] ||
                      "bg-surface-medium text-foreground/70"
                    }`}
                  >
                    {AUDIT_ACTION_LABELS[selectedLog.action] || selectedLog.action}
                  </span>
                  <span className="text-xs font-bold text-navy-deep">
                    {AUDIT_ENTITY_LABELS[selectedLog.entity] || selectedLog.entity}
                  </span>
                  {selectedLog.entityId && (
                    <span className="text-xs font-mono text-foreground/60 bg-white px-2 py-0.5 rounded border border-outline-ghost">
                      {selectedLog.entityId}
                    </span>
                  )}
                </div>
                <h2
                  id="audit-detail-title"
                  className="text-lg font-display font-bold text-navy-deep leading-snug"
                >
                  {selectedLog.summary}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                aria-label="Tutup detail"
                className="min-h-11 min-w-11 rounded-xl bg-white border border-outline-ghost hover:bg-navy-deep hover:text-white text-navy-deep transition-all flex items-center justify-center shrink-0"
              >
                <i className="ri-close-line text-lg"></i>
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-6">
              {/* Metadata Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-2xl bg-surface-low border border-outline-ghost text-xs">
                <div>
                  <div className="text-[10px] font-bold text-foreground/45 uppercase tracking-wider">
                    Waktu (WIB)
                  </div>
                  <div className="font-bold text-navy-deep mt-1 tabular-nums">
                    {formatWib(selectedLog.createdAt).date} •{" "}
                    {formatWib(selectedLog.createdAt).time}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-foreground/45 uppercase tracking-wider">
                    Admin / Aktor
                  </div>
                  <div className="font-bold text-navy-deep mt-1">
                    {selectedLog.actorName || (selectedLog.actorId ? "Admin" : "Sistem")}
                    {selectedLog.actorRole ? ` (${ROLE_LABELS[selectedLog.actorRole] || selectedLog.actorRole})` : ""}
                  </div>
                  <div className="text-foreground/60 mt-0.5">
                    {selectedLog.actorEmail || "-"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-foreground/45 uppercase tracking-wider">
                    IP Address
                  </div>
                  <div className="font-mono text-navy-deep mt-1">
                    {selectedLog.ipAddress || "-"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-foreground/45 uppercase tracking-wider">
                    Log ID
                  </div>
                  <div className="font-mono text-foreground/70 mt-1 break-all">
                    {selectedLog.id}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <div className="text-[10px] font-bold text-foreground/45 uppercase tracking-wider">
                    User Agent
                  </div>
                  <div className="font-mono text-[11px] text-foreground/70 mt-1 break-all">
                    {selectedLog.userAgent || "-"}
                  </div>
                </div>
              </div>

              {/* Before vs After Section */}
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-display font-bold text-navy-deep">
                    Snapshot Perubahan (Before vs After)
                  </h3>
                  {(selectedLog.beforeJson || selectedLog.afterJson) && (
                    <div className="inline-flex rounded-xl border border-outline-ghost bg-surface-low p-1 text-[11px] font-bold">
                      {parsedDetail.canStructuredDiff && selectedLog.beforeJson && selectedLog.afterJson && (
                        <button
                          type="button"
                          onClick={() => setDiffMode("changed")}
                          className={`px-3 py-1.5 rounded-lg transition-all ${
                            diffMode === "changed"
                              ? "bg-navy-deep text-white"
                              : "text-foreground/60 hover:text-navy-deep"
                          }`}
                        >
                          Berubah ({parsedDetail.changedCount})
                        </button>
                      )}
                      {parsedDetail.canStructuredDiff && (
                        <button
                          type="button"
                          onClick={() => setDiffMode("all")}
                          className={`px-3 py-1.5 rounded-lg transition-all ${
                            diffMode === "all"
                              ? "bg-navy-deep text-white"
                              : "text-foreground/60 hover:text-navy-deep"
                          }`}
                        >
                          Semua Field
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDiffMode("raw")}
                        className={`px-3 py-1.5 rounded-lg transition-all ${
                          diffMode === "raw"
                            ? "bg-navy-deep text-white"
                            : "text-foreground/60 hover:text-navy-deep"
                        }`}
                      >
                        JSON Mentah
                      </button>
                    </div>
                  )}
                </div>

                {!selectedLog.beforeJson && !selectedLog.afterJson ? (
                  <div className="p-6 rounded-2xl border border-dashed border-outline-ghost text-center text-xs text-foreground/50">
                    Tidak ada payload snapshot untuk entri ini.
                  </div>
                ) : parsedDetail.canStructuredDiff && diffMode !== "raw" ? (
                  <div className="border border-outline-ghost rounded-2xl overflow-hidden divide-y divide-outline-ghost">
                    {(() => {
                      const visible =
                        diffMode === "changed"
                          ? parsedDetail.diffEntries.filter((e) => e.status !== "unchanged")
                          : parsedDetail.diffEntries;

                      if (visible.length === 0) {
                        return (
                          <div className="p-6 text-center text-xs text-foreground/50">
                            Tidak ada perbedaan field terdeteksi antara Before dan After.
                          </div>
                        );
                      }

                      return visible.map((entry) => {
                        const rowBg =
                          entry.status === "changed"
                            ? "bg-amber-50/40"
                            : entry.status === "added"
                            ? "bg-emerald-50/40"
                            : entry.status === "removed"
                            ? "bg-red-50/40"
                            : "bg-white";

                        return (
                          <div key={entry.key} className={`p-3.5 ${rowBg}`}>
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <span className="font-mono text-xs font-bold text-navy-deep">
                                {entry.key}
                              </span>
                              {entry.status !== "unchanged" && (
                                <span
                                  className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                                    entry.status === "added"
                                      ? "bg-emerald-100 text-emerald-800"
                                      : entry.status === "removed"
                                      ? "bg-red-100 text-red-800"
                                      : "bg-amber-100 text-amber-800"
                                  }`}
                                >
                                  {entry.status === "added"
                                    ? "Ditambah"
                                    : entry.status === "removed"
                                    ? "Dihapus"
                                    : "Diubah"}
                                </span>
                              )}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                              <div className="p-2.5 rounded-xl bg-white border border-outline-ghost">
                                <div className="text-[10px] font-bold text-foreground/40 uppercase mb-1">
                                  Before
                                </div>
                                <pre className="font-mono text-[11px] text-foreground/75 whitespace-pre-wrap break-all">
                                  {formatDiffValue(entry.before)}
                                </pre>
                              </div>
                              <div className="p-2.5 rounded-xl bg-white border border-outline-ghost">
                                <div className="text-[10px] font-bold text-foreground/40 uppercase mb-1">
                                  After
                                </div>
                                <pre className="font-mono text-[11px] text-navy-deep whitespace-pre-wrap break-all">
                                  {formatDiffValue(entry.after)}
                                </pre>
                              </div>
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4">
                    {selectedLog.beforeJson && (
                      <div className="rounded-2xl border border-outline-ghost overflow-hidden">
                        <div className="px-4 py-2 bg-surface-low border-b border-outline-ghost text-[11px] font-bold uppercase tracking-wider text-foreground/60">
                          Before
                        </div>
                        <pre className="p-4 text-xs font-mono text-foreground/80 overflow-x-auto whitespace-pre-wrap break-all bg-white">
                          {JSON.stringify(parsedDetail.before, null, 2)}
                        </pre>
                      </div>
                    )}
                    {selectedLog.afterJson && (
                      <div className="rounded-2xl border border-outline-ghost overflow-hidden">
                        <div className="px-4 py-2 bg-surface-low border-b border-outline-ghost text-[11px] font-bold uppercase tracking-wider text-foreground/60">
                          After
                        </div>
                        <pre className="p-4 text-xs font-mono text-navy-deep overflow-x-auto whitespace-pre-wrap break-all bg-white">
                          {JSON.stringify(parsedDetail.after, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
