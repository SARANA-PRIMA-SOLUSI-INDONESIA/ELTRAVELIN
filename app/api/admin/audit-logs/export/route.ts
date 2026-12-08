import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSuperAdminSession } from "@/lib/audit";
import { buildAuditLogWhere } from "@/lib/audit-query";
import { AUDIT_ACTION_LABELS, AUDIT_ENTITY_LABELS } from "@/lib/audit-meta";

const MAX_EXPORT_ROWS = 5000;

function escapeCsvCell(value: string | null | undefined): string {
  const raw = value ?? "";
  // Neutralize spreadsheet formula injection when opened in Excel/Sheets
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function formatWibDateTime(date: Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

export async function GET(request: NextRequest) {
  try {
    await requireSuperAdminSession();
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = request.nextUrl;
  const where = buildAuditLogWhere({
    search: searchParams.get("search") ?? undefined,
    entity: searchParams.get("entity") ?? undefined,
    action: searchParams.get("action") ?? undefined,
    actorId: searchParams.get("actorId") ?? undefined,
    dateFrom: searchParams.get("dateFrom") ?? undefined,
    dateTo: searchParams.get("dateTo") ?? undefined,
  });

  const rows = await prisma.auditLog.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: MAX_EXPORT_ROWS,
  });

  const headers = [
    "ID",
    "Waktu (WIB)",
    "Admin Nama",
    "Admin Email",
    "Role",
    "Aksi",
    "Modul",
    "Target ID",
    "Ringkasan",
    "IP Address",
    "User Agent",
    "Before JSON",
    "After JSON",
  ];

  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) =>
      [
        row.id,
        formatWibDateTime(row.createdAt),
        row.actorName || (row.actorId ? "-" : "Sistem"),
        row.actorEmail || "-",
        row.actorRole || "-",
        AUDIT_ACTION_LABELS[row.action] || row.action,
        AUDIT_ENTITY_LABELS[row.entity] || row.entity,
        row.entityId || "-",
        row.summary,
        row.ipAddress || "-",
        row.userAgent || "-",
        row.beforeJson || "",
        row.afterJson || "",
      ]
        .map(escapeCsvCell)
        .join(",")
    ),
  ];

  const csvBody = "\uFEFF" + lines.join("\r\n");
  const stamp = new Date().toISOString().slice(0, 10);

  return new NextResponse(csvBody, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="audit-logs-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
