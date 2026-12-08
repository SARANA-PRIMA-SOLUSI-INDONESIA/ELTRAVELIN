import "server-only";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export type AuditAction =
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "STATUS_CHANGE"
  | "LOGIN";

export type AuditEntity =
  | "APP_SETTING"
  | "BOOKING"
  | "SCHEDULE"
  | "SCHEDULE_TEMPLATE"
  | "ROUTE"
  | "ROUTE_STOP"
  | "ADMIN"
  | "PROMO"
  | "BANNER"
  | "VEHICLE"
  | "DRIVER"
  | "DRIVER_SCHEDULE"
  | "TOUR_SERVICE"
  | "TOUR_INQUIRY"
  | "TOUR_QUOTE"
  | "TOUR_BOOKING"
  | "HOMEPAGE";

export interface AuditActorOverride {
  id?: string | null;
  email?: string | null;
  name?: string | null;
  role?: string | null;
}

export interface LogAuditInput {
  action: AuditAction;
  entity: AuditEntity;
  entityId?: string | null;
  summary: string;
  before?: unknown;
  after?: unknown;
  actor?: AuditActorOverride;
  requestHeaders?: Headers;
}

const SENSITIVE_KEY_PATTERNS = [
  "password",
  "snaptoken",
  "token",
  "secret",
  "authorization",
  "cookie",
  "apikey",
  "privatekey",
];

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  return SENSITIVE_KEY_PATTERNS.some((pattern) => lower.includes(pattern));
}

function sanitizeValue(value: unknown, seen = new WeakSet<object>(), depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 8) return "[MAX_DEPTH]";

  if (typeof value === "bigint") {
    return value.toString();
  }

  if (typeof value === "string") {
    if (value.startsWith("data:image/") && value.length > 200) {
      return `[DATA_URL length=${value.length}]`;
    }
    if (value.length > 4000) {
      return `${value.slice(0, 4000)}... [truncated]`;
    }
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value !== "object") {
    return value;
  }

  if (seen.has(value as object)) {
    return "[CIRCULAR]";
  }
  seen.add(value as object);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, seen, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === undefined) continue;
    if (isSensitiveKey(k)) {
      out[k] = "[REDACTED]";
    } else {
      out[k] = sanitizeValue(v, seen, depth + 1);
    }
  }
  return out;
}

function safeSerialize(value: unknown): string | null {
  if (value === undefined) return null;
  try {
    return JSON.stringify(sanitizeValue(value));
  } catch {
    return null;
  }
}

function extractIp(hdrs: Headers | null): string | null {
  if (!hdrs) return null;
  const forwarded = hdrs.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 190);
  }
  const realIp = hdrs.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 190);
  return null;
}

function extractUserAgent(hdrs: Headers | null): string | null {
  if (!hdrs) return null;
  const ua = hdrs.get("user-agent")?.trim();
  if (!ua) return null;
  return ua.slice(0, 490);
}

export async function requireSuperAdminSession() {
  const session = await getSession();
  if (!session?.adminId) {
    throw new Error("Akses ditolak: sesi tidak ditemukan.");
  }

  let role: string | undefined = session.role;
  if (!role) {
    const admin = await prisma.admin.findUnique({
      where: { id: String(session.adminId) },
      select: { role: true },
    });
    role = admin?.role;
  }

  if (role !== "SUPER_ADMIN") {
    throw new Error("Akses ditolak: khusus Super Admin.");
  }

  return {
    adminId: String(session.adminId),
    email: session.email ? String(session.email) : null,
    name: session.name ? String(session.name) : null,
    role: "SUPER_ADMIN" as const,
  };
}

export async function logAudit(input: LogAuditInput): Promise<void> {
  try {
    let actorId: string | null = input.actor?.id ?? null;
    let actorEmail: string | null = input.actor?.email ?? null;
    let actorName: string | null = input.actor?.name ?? null;
    let actorRole: string | null = input.actor?.role ?? null;

    if (!input.actor) {
      try {
        const session = await getSession();
        if (session) {
          actorId = session.adminId ? String(session.adminId) : null;
          actorEmail = session.email ? String(session.email) : null;
          actorName = session.name ? String(session.name) : null;
          actorRole = session.role ? String(session.role) : null;
        }
      } catch {
        // Session unavailable (e.g. background/public context)
      }
    }

    let hdrs: Headers | null = input.requestHeaders ?? null;
    if (!hdrs) {
      try {
        hdrs = await headers();
      } catch {
        hdrs = null;
      }
    }

    await prisma.auditLog.create({
      data: {
        actorId,
        actorEmail,
        actorName,
        actorRole,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId ? String(input.entityId).slice(0, 190) : null,
        summary: input.summary.slice(0, 490),
        beforeJson: safeSerialize(input.before),
        afterJson: safeSerialize(input.after),
        ipAddress: extractIp(hdrs),
        userAgent: extractUserAgent(hdrs),
      },
    });
  } catch (err) {
    console.error("[AuditLog] Failed to write audit log:", err);
  }
}
