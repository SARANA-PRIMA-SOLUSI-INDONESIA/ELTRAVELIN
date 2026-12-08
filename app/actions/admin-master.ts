"use server";

import { prisma } from "@/lib/prisma";
import { ensureSchedulesForDate, DRIVER_PLANNING_DAYS, dateKeysFromToday, wibTodayStart } from "@/lib/on-demand-schedules";
import { revalidatePath } from "next/cache";
import { logAudit } from "@/lib/audit";

export async function createRoute(origin: string, destination: string) {
  const originClean = origin.trim();
  const destClean = destination.trim();

  const existing = await prisma.route.findFirst({
    where: {
      origin: originClean,
      destination: destClean,
      isDeleted: false
    }
  });

  if (existing) {
    throw new Error("Rute dengan asal dan tujuan tersebut sudah terdaftar!");
  }

  const route = await prisma.route.create({
    data: { origin: originClean, destination: destClean }
  });
  await logAudit({
    action: "CREATE",
    entity: "ROUTE",
    entityId: route.id,
    summary: `Menambahkan rute ${route.origin} → ${route.destination}`,
    after: { id: route.id, origin: route.origin, destination: route.destination },
  });
  revalidatePath("/admin/master");
  revalidatePath("/");
  revalidatePath("/routes");
  return route;
}

export async function deleteRoute(id: string) {
  const route = await prisma.route.findUnique({ where: { id } });
  if (!route) throw new Error("Rute tidak ditemukan.");

  const schedules = await prisma.schedule.findMany({
    where: { routeId: id },
    select: { id: true }
  });

  if (schedules.length > 0) {
    const activeBookings = await prisma.booking.count({
      where: {
        scheduleId: { in: schedules.map(s => s.id) },
        status: { notIn: ['CANCELLED'] }
      }
    });

    if (activeBookings > 0) {
      throw new Error(
        `Rute tidak dapat dihapus karena masih memiliki ${activeBookings} booking aktif. ` +
        `Batalkan atau selesaikan booking tersebut terlebih dahulu.`
      );
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.scheduleTemplate.updateMany({ where: { routeId: id }, data: { isActive: false } });
    await tx.route.update({ where: { id }, data: { isDeleted: true } });
  });

  await logAudit({
    action: "DELETE",
    entity: "ROUTE",
    entityId: route.id,
    summary: `Menghapus rute ${route.origin} → ${route.destination}`,
    before: { id: route.id, origin: route.origin, destination: route.destination, isDeleted: false },
    after: { isDeleted: true },
  });

  revalidatePath("/admin/master");
  revalidatePath("/admin/schedules");
  revalidatePath("/");
  revalidatePath("/routes");
}

export async function updateRoute(id: string, origin: string, destination: string) {
  const existing = await prisma.route.findUnique({ where: { id } });
  await prisma.route.update({
    where: { id },
    data: { origin, destination }
  });
  await logAudit({
    action: "UPDATE",
    entity: "ROUTE",
    entityId: id,
    summary: `Memperbarui rute menjadi ${origin} → ${destination}`,
    before: existing ? { origin: existing.origin, destination: existing.destination } : undefined,
    after: { origin, destination },
  });
  revalidatePath("/admin/master");
  revalidatePath("/");
  revalidatePath("/routes");
}

// --- Template Actions ---

export async function createTemplate(data: {
  routeId: string;
  departureTime: string;
  arrivalTime: string;
  capacity: number;
  vehicleId?: string;
  dayOfWeek?: number;
}) {
  // Harga diambil otomatis dari total harga semua titik singgah (non-deleted) rute,
  // termasuk titik hidden — konsisten dengan kalkulasi harga segment.
  const routeStops = await prisma.routeStop.findMany({
    where: { routeId: data.routeId, isDeleted: false },
    orderBy: { sequence: 'asc' }
  });
  const price = routeStops.reduce((sum, s) => sum + (s.price || 0), 0);

  const template = await prisma.scheduleTemplate.create({
    data: {
      routeId: data.routeId,
      departureTime: data.departureTime,
      arrivalTime: data.arrivalTime,
      price,
      capacity: data.capacity,
      vehicleId: data.vehicleId || null,
      dayOfWeek: data.dayOfWeek ?? null,
      isActive: true
    }
  });
  await logAudit({
    action: "CREATE",
    entity: "SCHEDULE_TEMPLATE",
    entityId: template.id,
    summary: `Menambahkan template jadwal ${template.departureTime}–${template.arrivalTime} (kapasitas ${template.capacity})`,
    after: {
      id: template.id,
      routeId: template.routeId,
      departureTime: template.departureTime,
      arrivalTime: template.arrivalTime,
      price: template.price,
      capacity: template.capacity,
      vehicleId: template.vehicleId,
      dayOfWeek: template.dayOfWeek,
    },
  });
  revalidatePath("/admin/master");
  revalidatePath("/");
  revalidatePath("/routes");
  return template;
}

export async function updateTemplateStatus(id: string, isActive: boolean) {
  const existing = await prisma.scheduleTemplate.findUnique({ where: { id } });
  const today = wibTodayStart();

  await prisma.$transaction(async (tx) => {
    await tx.scheduleTemplate.update({
      where: { id },
      data: { isActive }
    });
    if (!isActive) {
      await tx.schedule.updateMany({
        where: {
          templateId: id,
          departureTime: { gte: today }
        },
        data: { isDeleted: true }
      });
    } else {
      await tx.schedule.updateMany({
        where: {
          templateId: id,
          departureTime: { gte: today }
        },
        data: { isDeleted: false }
      });
    }
  });
  await logAudit({
    action: "STATUS_CHANGE",
    entity: "SCHEDULE_TEMPLATE",
    entityId: id,
    summary: `${isActive ? "Mengaktifkan" : "Menonaktifkan"} template jadwal ${existing?.departureTime || id}`,
    before: existing ? { isActive: existing.isActive } : undefined,
    after: { isActive },
  });
  revalidatePath("/admin/master");
  revalidatePath("/admin/schedules");
  revalidatePath("/");
  revalidatePath("/routes");
}

// --- Vehicle Actions ---

export async function getVehicles() {
  return prisma.vehicle.findMany({
    where: { isActive: true },
    orderBy: { name: 'asc' }
  });
}

export async function deleteTemplate(id: string) {
  const existing = await prisma.scheduleTemplate.findUnique({ where: { id } });
  await prisma.$transaction(async (tx) => {
    await tx.schedule.updateMany({
      where: { templateId: id },
      // Jadwal yang sudah dibuat tetap dipertahankan untuk histori/booking,
      // tetapi harus dilepas dari template sebelum template dihapus.
      data: { isDeleted: true, templateId: null }
    });
    await tx.scheduleTemplate.delete({ where: { id } });
  });
  await logAudit({
    action: "DELETE",
    entity: "SCHEDULE_TEMPLATE",
    entityId: id,
    summary: `Menghapus template jadwal ${existing ? `${existing.departureTime}–${existing.arrivalTime}` : id}`,
    before: existing
      ? {
          id: existing.id,
          routeId: existing.routeId,
          departureTime: existing.departureTime,
          arrivalTime: existing.arrivalTime,
          price: existing.price,
          capacity: existing.capacity,
        }
      : undefined,
  });
  revalidatePath("/admin/master");
  revalidatePath("/admin/schedules");
  revalidatePath("/");
  revalidatePath("/routes");
}

// --- Sync Action ---

export async function triggerSyncSchedules(days: number = DRIVER_PLANNING_DAYS) {
  // Warm-cache opsional: materialisasi days hari ke depan sekaligus
  // (bukan pre-generate seluruh horizon). Jadwal tetap dibuat on-demand saat dicari.
  let created = 0;
  for (const key of dateKeysFromToday(0, days)) {
    created += await ensureSchedulesForDate(prisma, key);
  }
  await logAudit({
    action: "CREATE",
    entity: "SCHEDULE",
    summary: `Sinkronisasi jadwal ${days} hari ke depan (${created} jadwal baru dibuat)`,
    after: { days, created },
  });
  revalidatePath("/admin/schedules");
  revalidatePath("/admin/master");
  revalidatePath("/");
  revalidatePath("/routes");
  return { created };
}

// --- Schedule Specific Actions ---

export async function updateScheduleStatus(id: string, isActive: boolean) {
  const existing = await prisma.schedule.findUnique({ where: { id } });
  await prisma.schedule.update({
    where: { id },
    data: { isActive }
  });
  await logAudit({
    action: "STATUS_CHANGE",
    entity: "SCHEDULE",
    entityId: id,
    summary: `${isActive ? "Mengaktifkan" : "Menonaktifkan"} jadwal ${id}`,
    before: existing ? { isActive: existing.isActive } : undefined,
    after: { isActive },
  });
  revalidatePath("/admin/schedules");
  revalidatePath("/");
  revalidatePath("/routes");
}

export async function deleteSchedule(id: string) {
  try {
    const existing = await prisma.schedule.findUnique({ where: { id } });
    await prisma.schedule.delete({
      where: { id }
    });
    await logAudit({
      action: "DELETE",
      entity: "SCHEDULE",
      entityId: id,
      summary: `Menghapus jadwal ${id}`,
      before: existing
        ? {
            id: existing.id,
            routeId: existing.routeId,
            departureTime: existing.departureTime,
            price: existing.price,
            vehicleType: existing.vehicleType,
          }
        : undefined,
    });
    revalidatePath("/admin/schedules");
    revalidatePath("/");
    revalidatePath("/routes");
  } catch (error: any) {
    if (error.code === 'P2003' || (error.message && error.message.includes("Foreign key constraint"))) {
      throw new Error("Jadwal tidak dapat dihapus secara permanen karena sudah memiliki transaksi/booking aktif.");
    }
    throw error;
  }
}

// --- RouteStop Actions ---

export async function createRouteStop(
  routeId: string,
  name: string,
  sequence: number,
  stopTime?: string,
  price?: number,
  flags?: { canBoarding?: boolean; canAlighting?: boolean }
) {
  const result = await prisma.$transaction(async (tx) => {
    // 1. Get all stops with sequence >= input sequence, ordered descending
    const stopsToShift = await tx.routeStop.findMany({
      where: {
        routeId,
        isDeleted: false,
        sequence: { gte: sequence }
      },
      orderBy: {
        sequence: "desc"
      }
    });

    // 2. Shift each stop one-by-one in descending order
    for (const stop of stopsToShift) {
      if (stop.sequence === null) continue;
      await tx.routeStop.update({
        where: { id: stop.id },
        data: { sequence: stop.sequence + 1 }
      });
    }

    // 3. Create the new stop
    const newStop = await tx.routeStop.create({
      data: {
        routeId,
        name: name.trim(),
        sequence,
        stopTime: stopTime || null,
        price: price || 0,
        canBoarding: flags?.canBoarding ?? true,
        canAlighting: flags?.canAlighting ?? true,
      }
    });

    return newStop;
  });

  await logAudit({
    action: "CREATE",
    entity: "ROUTE_STOP",
    entityId: result.id,
    summary: `Menambahkan titik singgah "${result.name}" (urutan ${result.sequence}, Rp ${(result.price || 0).toLocaleString("id-ID")})`,
    after: {
      id: result.id,
      routeId: result.routeId,
      name: result.name,
      sequence: result.sequence,
      stopTime: result.stopTime,
      price: result.price,
      canBoarding: result.canBoarding,
      canAlighting: result.canAlighting,
    },
  });

  try {
    revalidatePath("/admin/master");
    revalidatePath("/");
    revalidatePath("/routes");
  } catch (e) { }
  return result;
}

export async function deleteRouteStop(id: string) {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const stop = await tx.routeStop.findUnique({ where: { id } });
      if (!stop) return { success: false as const, error: "Titik singgah tidak ditemukan." };

      // Soft delete: stop hilang dari UI baru, tetapi tetap ada untuk histori BookingSegment.
      // Sequence dinull-kan agar tidak bentrok dengan unique index (routeId, sequence, isDeleted).
      await tx.routeStop.update({
        where: { id },
        data: { isActive: false, isDeleted: true, sequence: null }
      });

      return { success: true as const, stop };
    });

    if (!result.success) return result;

    await logAudit({
      action: "DELETE",
      entity: "ROUTE_STOP",
      entityId: id,
      summary: `Menghapus titik singgah "${result.stop.name}"`,
      before: {
        id: result.stop.id,
        routeId: result.stop.routeId,
        name: result.stop.name,
        sequence: result.stop.sequence,
        price: result.stop.price,
      },
      after: { isActive: false, isDeleted: true },
    });

    revalidatePath("/admin/master");
    revalidatePath("/");
    revalidatePath("/routes");
    return { success: true as const };
  } catch {
    return {
      success: false as const,
      error: "Titik singgah gagal dihapus. Silakan coba lagi.",
    };
  }
}

export async function reorderRouteStops(routeId: string, orderedIds: string[]) {
  await prisma.$transaction(async (tx) => {
    // Step 1: Temporarily negate all sequences to free up positive integers
    for (let i = 0; i < orderedIds.length; i++) {
      await tx.routeStop.update({
        where: { id: orderedIds[i] },
        data: { sequence: -(i + 1) }
      });
    }

    // Step 2: Apply the final positive sequences in order
    for (let i = 0; i < orderedIds.length; i++) {
      await tx.routeStop.update({
        where: { id: orderedIds[i] },
        data: { sequence: i + 1 }
      });
    }
  });

  await logAudit({
    action: "UPDATE",
    entity: "ROUTE_STOP",
    entityId: routeId,
    summary: `Mengubah urutan ${orderedIds.length} titik singgah pada rute ${routeId}`,
    after: { routeId, orderedIds },
  });

  try {
    revalidatePath("/admin/master");
    revalidatePath("/");
    revalidatePath("/routes");
  } catch (e) { }
}

export async function updateRouteStopStatus(id: string, isActive: boolean) {
  const existing = await prisma.routeStop.findUnique({ where: { id } });
  const result = await prisma.routeStop.updateMany({
    where: { id, isDeleted: false },
    data: { isActive }
  });

  if (result.count > 0) {
    await logAudit({
      action: "STATUS_CHANGE",
      entity: "ROUTE_STOP",
      entityId: id,
      summary: `${isActive ? "Mengaktifkan" : "Menonaktifkan"} titik singgah "${existing?.name || id}"`,
      before: existing ? { isActive: existing.isActive } : undefined,
      after: { isActive },
    });
  }

  try {
    revalidatePath("/admin/master");
    revalidatePath("/");
    revalidatePath("/routes");
  } catch (e) { }

  return result.count > 0;
}

export async function updateRouteStopFlags(id: string, flags: { canBoarding?: boolean; canAlighting?: boolean }) {
  const data: { canBoarding?: boolean; canAlighting?: boolean } = {};
  if (typeof flags.canBoarding === "boolean") data.canBoarding = flags.canBoarding;
  if (typeof flags.canAlighting === "boolean") data.canAlighting = flags.canAlighting;

  if (Object.keys(data).length === 0) return false;

  const existing = await prisma.routeStop.findUnique({ where: { id } });
  const result = await prisma.routeStop.updateMany({
    where: { id, isDeleted: false },
    data
  });

  if (result.count > 0) {
    await logAudit({
      action: "UPDATE",
      entity: "ROUTE_STOP",
      entityId: id,
      summary: `Mengubah opsi naik/turun titik singgah "${existing?.name || id}"`,
      before: existing
        ? { canBoarding: existing.canBoarding, canAlighting: existing.canAlighting }
        : undefined,
      after: data,
    });
  }

  try {
    revalidatePath("/admin/master");
    revalidatePath("/");
    revalidatePath("/routes");
  } catch (e) { }

  return result.count > 0;
}

export async function getRouteById(id: string) {
  return prisma.route.findUnique({
    where: { id },
    include: {
      stops: { where: { isDeleted: false }, orderBy: { sequence: 'asc' } },
      scheduleTemplates: { orderBy: { departureTime: 'asc' } }
    }
  });
}

export async function getRouteWithStops(id: string) {
  return prisma.route.findUnique({
    where: { id },
    include: {
      stops: {
        where: { isDeleted: false },
        orderBy: { sequence: 'asc' }
      }
    }
  });
}

export async function updateTemplate(id: string, data: {
  departureTime: string;
  arrivalTime: string;
  capacity: number;
  vehicleId?: string;
  dayOfWeek?: number;
}) {
  const existing = await prisma.scheduleTemplate.findUnique({
    where: { id },
    include: { route: { include: { stops: { where: { isDeleted: false }, orderBy: { sequence: 'asc' } } } } }
  });
  if (!existing) throw new Error("Template tidak ditemukan");

  // Harga otomatis = total harga semua titik singgah (non-deleted) rute, termasuk hidden.
  const price = existing.route.stops.reduce((sum, s) => sum + (s.price || 0), 0);

  await prisma.scheduleTemplate.update({
    where: { id },
    data: {
      departureTime: data.departureTime,
      arrivalTime: data.arrivalTime,
      price,
      capacity: data.capacity,
      vehicleId: data.vehicleId || null,
      dayOfWeek: data.dayOfWeek ?? null,
    }
  });
  await logAudit({
    action: "UPDATE",
    entity: "SCHEDULE_TEMPLATE",
    entityId: id,
    summary: `Memperbarui template jadwal ${data.departureTime}–${data.arrivalTime} (kapasitas ${data.capacity})`,
    before: {
      departureTime: existing.departureTime,
      arrivalTime: existing.arrivalTime,
      price: existing.price,
      capacity: existing.capacity,
      vehicleId: existing.vehicleId,
      dayOfWeek: existing.dayOfWeek,
    },
    after: {
      departureTime: data.departureTime,
      arrivalTime: data.arrivalTime,
      price,
      capacity: data.capacity,
      vehicleId: data.vehicleId || null,
      dayOfWeek: data.dayOfWeek ?? null,
    },
  });
  revalidatePath("/admin/master");
  revalidatePath("/");
  revalidatePath("/routes");
}

export async function getTemplateById(id: string) {
  return prisma.scheduleTemplate.findUnique({
    where: { id },
    include: {
      vehicle: true,
      route: {
        include: {
          stops: { where: { isDeleted: false }, orderBy: { sequence: "asc" } }
        }
      }
    }
  });
}

export async function getTemplateWithStops(templateId: string) {
  return prisma.scheduleTemplate.findUnique({
    where: { id: templateId },
    include: {
      vehicle: true,
      route: {
        include: {
          stops: { where: { isDeleted: false }, orderBy: { sequence: "asc" } }
        }
      }
    }
  });
}

export async function updateTemplateStopTimes(templateId: string, stopTimesJson: string) {
  const existing = await prisma.scheduleTemplate.findUnique({
    where: { id: templateId },
    select: { stopTimesJson: true, departureTime: true },
  });

  // 1. Update the template
  const template = await prisma.scheduleTemplate.update({
    where: { id: templateId },
    data: { stopTimesJson }
  });

  // 2. Update all future generated schedules from this template (WIB departureTime >= today)
  const today = wibTodayStart();

  await prisma.schedule.updateMany({
    where: {
      templateId,
      departureTime: { gte: today }
    },
    data: { stopTimesJson }
  });

  await logAudit({
    action: "UPDATE",
    entity: "SCHEDULE_TEMPLATE",
    entityId: templateId,
    summary: `Memperbarui estimasi jam singgah template ${existing?.departureTime || templateId}`,
    before: existing ? { stopTimesJson: existing.stopTimesJson } : undefined,
    after: { stopTimesJson },
  });

  revalidatePath("/admin/master");
  revalidatePath("/admin/schedules");
  revalidatePath("/");
  revalidatePath("/routes");
  return template;
}
