import "server-only";
import { Prisma } from "@prisma/client";
import type { AuditLogFilterParams } from "@/lib/audit-meta";

function parseWibDayStart(dateStr?: string): Date | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const parsed = new Date(`${dateStr}T00:00:00.000+07:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseWibDayEnd(dateStr?: string): Date | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const parsed = new Date(`${dateStr}T23:59:59.999+07:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function buildAuditLogWhere(filters: AuditLogFilterParams): Prisma.AuditLogWhereInput {
  const where: Prisma.AuditLogWhereInput = {};

  const search = filters.search?.trim();
  if (search) {
    where.OR = [
      { summary: { contains: search } },
      { entityId: { contains: search } },
      { actorEmail: { contains: search } },
      { actorName: { contains: search } },
      { ipAddress: { contains: search } },
    ];
  }

  if (filters.entity && filters.entity !== "ALL") {
    where.entity = filters.entity;
  }

  if (filters.action && filters.action !== "ALL") {
    where.action = filters.action;
  }

  if (filters.actorId && filters.actorId !== "ALL") {
    if (filters.actorId === "__SYSTEM__") {
      where.actorId = null;
    } else {
      where.actorId = filters.actorId;
    }
  }

  const fromDate = parseWibDayStart(filters.dateFrom);
  const toDate = parseWibDayEnd(filters.dateTo);
  if (fromDate || toDate) {
    where.createdAt = {
      ...(fromDate ? { gte: fromDate } : {}),
      ...(toDate ? { lte: toDate } : {}),
    };
  }

  return where;
}
