"use server";

import { prisma } from "@/lib/prisma";
import { requireSuperAdminSession } from "@/lib/audit";
import { buildAuditLogWhere } from "@/lib/audit-query";
import type { AuditLogFilterParams } from "@/lib/audit-meta";

export interface AuditLogRow {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  actorName: string | null;
  actorRole: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  summary: string;
  beforeJson: string | null;
  afterJson: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface AuditLogsResponse {
  items: AuditLogRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AuditActorOption {
  id: string;
  label: string;
  email: string | null;
  role: string | null;
}

export async function getAuditLogs(
  filters: AuditLogFilterParams = {}
): Promise<AuditLogsResponse> {
  await requireSuperAdminSession();

  const pageSize = filters.pageSize === 50 ? 50 : 25;
  const page = Math.max(1, Number(filters.page) || 1);
  const where = buildAuditLogWhere(filters);

  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return {
    items: rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
    total,
    page: Math.min(page, totalPages),
    pageSize,
    totalPages,
  };
}

export async function getAuditActorOptions(): Promise<AuditActorOption[]> {
  await requireSuperAdminSession();

  const [admins, loggedActors] = await Promise.all([
    prisma.admin.findMany({
      select: { id: true, name: true, email: true, role: true },
      orderBy: { name: "asc" },
    }),
    prisma.auditLog.findMany({
      where: { actorId: { not: null } },
      distinct: ["actorId"],
      select: { actorId: true, actorName: true, actorEmail: true, actorRole: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);

  const map = new Map<string, AuditActorOption>();

  for (const admin of admins) {
    map.set(admin.id, {
      id: admin.id,
      label: admin.name ? `${admin.name} (${admin.email})` : admin.email,
      email: admin.email,
      role: admin.role,
    });
  }

  for (const log of loggedActors) {
    if (!log.actorId || map.has(log.actorId)) continue;
    const label = log.actorName
      ? `${log.actorName} (${log.actorEmail || "dihapus"})`
      : log.actorEmail || log.actorId;
    map.set(log.actorId, {
      id: log.actorId,
      label: `${label} [nonaktif]`,
      email: log.actorEmail,
      role: log.actorRole,
    });
  }

  return Array.from(map.values());
}
