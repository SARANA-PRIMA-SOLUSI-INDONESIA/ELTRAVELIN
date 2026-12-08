"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { logAudit } from "@/lib/audit";

export async function getAllVehicles() {
  return prisma.vehicle.findMany({
    orderBy: { createdAt: "desc" },
  });
}

export async function createVehicle(data: {
  name: string;
  plateNumber: string;
  capacity: number;
  driverName?: string;
}) {
  const plateNormalized = data.plateNumber.trim().toUpperCase();

  // Validate plate number uniqueness
  const existing = await prisma.vehicle.findUnique({
    where: { plateNumber: plateNormalized },
  });

  if (existing) {
    throw new Error("Plat nomor sudah terdaftar!");
  }

  const vehicle = await prisma.vehicle.create({
    data: {
      name: data.name.trim(),
      plateNumber: plateNormalized,
      driverName: data.driverName?.trim() || null,
      capacity: Math.round(data.capacity),
      isActive: true,
    },
  });

  await logAudit({
    action: "CREATE",
    entity: "VEHICLE",
    entityId: vehicle.id,
    summary: `Menambahkan armada ${vehicle.name} (${vehicle.plateNumber}, ${vehicle.capacity} kursi)`,
    after: {
      id: vehicle.id,
      name: vehicle.name,
      plateNumber: vehicle.plateNumber,
      driverName: vehicle.driverName,
      capacity: vehicle.capacity,
      isActive: vehicle.isActive,
    },
  });

  revalidatePath("/admin/vehicles");
  revalidatePath("/admin/master"); // In case templates dropdown needs it
  return vehicle;
}

export async function updateVehicleStatus(id: string, isActive: boolean) {
  const existing = await prisma.vehicle.findUnique({ where: { id } });
  const vehicle = await prisma.vehicle.update({
    where: { id },
    data: { isActive },
  });

  await logAudit({
    action: "STATUS_CHANGE",
    entity: "VEHICLE",
    entityId: vehicle.id,
    summary: `${isActive ? "Mengaktifkan" : "Menonaktifkan"} armada ${vehicle.name} (${vehicle.plateNumber})`,
    before: existing ? { isActive: existing.isActive } : undefined,
    after: { isActive: vehicle.isActive },
  });

  revalidatePath("/admin/vehicles");
  revalidatePath("/admin/master");
  return vehicle;
}

export async function deleteVehicle(id: string) {
  try {
    const vehicle = await prisma.vehicle.delete({
      where: { id },
    });

    await logAudit({
      action: "DELETE",
      entity: "VEHICLE",
      entityId: vehicle.id,
      summary: `Menghapus armada ${vehicle.name} (${vehicle.plateNumber})`,
      before: {
        id: vehicle.id,
        name: vehicle.name,
        plateNumber: vehicle.plateNumber,
        capacity: vehicle.capacity,
      },
    });

    revalidatePath("/admin/vehicles");
    revalidatePath("/admin/master");
    return vehicle;
  } catch (error: any) {
    // If the error code is foreign key constraint violation (Prisma P2003)
    if (error.code === "P2003" || (error.message && error.message.includes("Foreign key constraint"))) {
      throw new Error(
        "Armada tidak dapat dihapus karena sudah digunakan di Jadwal Master atau Perjalanan Harian. Anda bisa menonaktifkannya saja."
      );
    }
    throw error;
  }
}

export async function getVehicleById(id: string) {
  return prisma.vehicle.findUnique({
    where: { id },
  });
}

export async function updateVehicle(
  id: string,
  data: {
    name: string;
    plateNumber: string;
    capacity: number;
    driverName?: string;
  }
) {
  const plateNormalized = data.plateNumber.trim().toUpperCase();

  // Validate that no other vehicle has this plate number
  const existing = await prisma.vehicle.findFirst({
    where: {
      plateNumber: plateNormalized,
      NOT: { id },
    },
  });

  if (existing) {
    throw new Error("Plat nomor sudah terdaftar pada armada lain!");
  }

  const beforeVehicle = await prisma.vehicle.findUnique({ where: { id } });

  const vehicle = await prisma.vehicle.update({
    where: { id },
    data: {
      name: data.name.trim(),
      plateNumber: plateNormalized,
      driverName: data.driverName?.trim() || null,
      capacity: Math.round(data.capacity),
    },
  });

  await logAudit({
    action: "UPDATE",
    entity: "VEHICLE",
    entityId: vehicle.id,
    summary: `Memperbarui armada ${vehicle.name} (${vehicle.plateNumber})`,
    before: beforeVehicle
      ? {
          name: beforeVehicle.name,
          plateNumber: beforeVehicle.plateNumber,
          driverName: beforeVehicle.driverName,
          capacity: beforeVehicle.capacity,
        }
      : undefined,
    after: {
      name: vehicle.name,
      plateNumber: vehicle.plateNumber,
      driverName: vehicle.driverName,
      capacity: vehicle.capacity,
    },
  });

  revalidatePath("/admin/vehicles");
  revalidatePath("/admin/master");
  return vehicle;
}
