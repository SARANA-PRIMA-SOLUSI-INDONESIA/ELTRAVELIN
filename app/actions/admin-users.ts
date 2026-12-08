"use server";

import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { getSession } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { AdminRole } from "@prisma/client";

async function checkAuth() {
  const session = await getSession();
  if (!session) throw new Error("Unauthorized");
  if (session.role !== "SUPER_ADMIN") throw new Error("Akses ditolak: hanya Super Admin");
  return session;
}

export async function getAdmins() {
  await checkAuth();
  const admins = await prisma.admin.findMany({
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { createdAt: "desc" },
  });
  return admins;
}

export async function createAdmin(data: { email: string; password: string; name: string; role: AdminRole }) {
  await checkAuth();

  const existing = await prisma.admin.findUnique({ where: { email: data.email } });
  if (existing) throw new Error("Email sudah digunakan");

  const passwordHash = await bcrypt.hash(data.password, 10);

  const created = await prisma.admin.create({
    data: {
      email: data.email,
      passwordHash,
      name: data.name,
      role: data.role,
    },
  });

  await logAudit({
    action: "CREATE",
    entity: "ADMIN",
    entityId: created.id,
    summary: `Menambahkan admin ${created.email} (${created.role})`,
    after: { id: created.id, email: created.email, name: created.name, role: created.role },
  });

  return { success: true };
}

export async function updateAdmin(id: string, data: { name?: string; password?: string; role?: AdminRole }) {
  await checkAuth();

  const admin = await prisma.admin.findUnique({ where: { id } });
  if (!admin) throw new Error("Admin tidak ditemukan");

  const updateData: { name?: string; passwordHash?: string; role?: AdminRole } = {};
  if (data.name !== undefined) updateData.name = data.name;
  if (data.password) updateData.passwordHash = await bcrypt.hash(data.password, 10);
  if (data.role !== undefined) updateData.role = data.role;

  if (Object.keys(updateData).length === 0) throw new Error("Tidak ada data yang diubah");

  const updated = await prisma.admin.update({
    where: { id },
    data: updateData,
  });

  await logAudit({
    action: "UPDATE",
    entity: "ADMIN",
    entityId: updated.id,
    summary: `Memperbarui akun admin ${updated.email}${data.password ? " (termasuk password)" : ""}`,
    before: { id: admin.id, email: admin.email, name: admin.name, role: admin.role },
    after: {
      id: updated.id,
      email: updated.email,
      name: updated.name,
      role: updated.role,
      passwordChanged: Boolean(data.password),
    },
  });

  return { success: true };
}

export async function deleteAdmin(id: string) {
  await checkAuth();

  const count = await prisma.admin.count();
  if (count <= 1) throw new Error("Tidak dapat menghapus admin terakhir");

  const admin = await prisma.admin.findUnique({ where: { id } });
  if (!admin) throw new Error("Admin tidak ditemukan");

  await prisma.admin.delete({ where: { id } });

  await logAudit({
    action: "DELETE",
    entity: "ADMIN",
    entityId: admin.id,
    summary: `Menghapus akun admin ${admin.email} (${admin.role})`,
    before: { id: admin.id, email: admin.email, name: admin.name, role: admin.role },
  });

  return { success: true };
}
