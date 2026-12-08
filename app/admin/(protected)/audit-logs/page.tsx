import { redirect } from "next/navigation";
import { requireSuperAdminSession } from "@/lib/audit";
import { getAuditActorOptions, getAuditLogs } from "@/app/actions/admin-audit";
import AuditLogsClient from "@/components/admin/AuditLogsClient";

export const dynamic = "force-dynamic";

function getDefaultDateRange() {
  const now = new Date();
  const wibFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const dateTo = wibFormatter.format(now);
  const fromDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const dateFrom = wibFormatter.format(fromDate);
  return { dateFrom, dateTo };
}

export default async function AdminAuditLogsPage() {
  try {
    await requireSuperAdminSession();
  } catch {
    redirect("/admin");
  }

  const { dateFrom, dateTo } = getDefaultDateRange();

  const [initialData, actorOptions] = await Promise.all([
    getAuditLogs({ dateFrom, dateTo, page: 1, pageSize: 25 }),
    getAuditActorOptions(),
  ]);

  return (
    <AuditLogsClient
      initialData={initialData}
      actorOptions={actorOptions}
      defaultDateFrom={dateFrom}
      defaultDateTo={dateTo}
    />
  );
}
