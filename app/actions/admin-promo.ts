"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { logAudit } from "@/lib/audit";

export async function createPromo(data: {
  code: string;
  discountType: 'FIXED' | 'PERCENT';
  discountValue: number;
  minOrder: number;
  maxDiscount?: number;
  startDate?: Date;
  endDate?: Date;
  usageLimit?: number;
  showOnCheckout?: boolean;
}) {
  const promo = await prisma.promoCode.create({
    data: {
      ...data,
      discountValue: Math.round(data.discountValue),
      minOrder: Math.round(data.minOrder),
      maxDiscount: data.maxDiscount ? Math.round(data.maxDiscount) : undefined,
      usageLimit: data.usageLimit ? Math.round(data.usageLimit) : undefined,
      code: data.code.toUpperCase(),
      isActive: true,
      showOnCheckout: data.showOnCheckout || false,
    } as any
  });
  await logAudit({
    action: "CREATE",
    entity: "PROMO",
    entityId: promo.code,
    summary: `Membuat kode promo ${promo.code} (${promo.discountType === "PERCENT" ? `${promo.discountValue}%` : `Rp ${promo.discountValue.toLocaleString("id-ID")}`})`,
    after: {
      id: promo.id,
      code: promo.code,
      discountType: promo.discountType,
      discountValue: promo.discountValue,
      minOrder: promo.minOrder,
      maxDiscount: promo.maxDiscount,
      usageLimit: promo.usageLimit,
      showOnCheckout: promo.showOnCheckout,
    },
  });
  revalidatePath("/admin/promos");
  return promo;
}

export async function updatePromoStatus(id: string, isActive: boolean) {
  const existing = await prisma.promoCode.findUnique({ where: { id } });
  await prisma.promoCode.update({
    where: { id },
    data: { isActive }
  });
  await logAudit({
    action: "STATUS_CHANGE",
    entity: "PROMO",
    entityId: existing?.code || id,
    summary: `${isActive ? "Mengaktifkan" : "Menonaktifkan"} kode promo ${existing?.code || id}`,
    before: existing ? { isActive: existing.isActive } : undefined,
    after: { isActive },
  });
  revalidatePath("/admin/promos");
}

export async function updatePromoShowStatus(id: string, showOnCheckout: boolean) {
  const existing = await prisma.promoCode.findUnique({ where: { id } });
  await prisma.promoCode.update({
    where: { id },
    data: { showOnCheckout }
  });
  await logAudit({
    action: "STATUS_CHANGE",
    entity: "PROMO",
    entityId: existing?.code || id,
    summary: `${showOnCheckout ? "Menampilkan" : "Menyembunyikan"} promo ${existing?.code || id} di checkout`,
    before: existing ? { showOnCheckout: existing.showOnCheckout } : undefined,
    after: { showOnCheckout },
  });
  revalidatePath("/admin/promos");
}

export async function deletePromo(id: string) {
  const deletedPromo = await prisma.$transaction(async (tx) => {
    const promo = await tx.promoCode.findUnique({
      where: { id },
    });

    if (!promo) throw new Error("Kode promo tidak ditemukan");

    // Booking lama tetap dipertahankan, tetapi tidak boleh masih
    // mereferensikan promo yang akan dihapus.
    await tx.booking.updateMany({
      where: { promoCodeId: id },
      data: { promoCodeId: null },
    });

    await tx.promoCode.delete({ where: { id } });
    return promo;
  });
  await logAudit({
    action: "DELETE",
    entity: "PROMO",
    entityId: deletedPromo.code,
    summary: `Menghapus kode promo ${deletedPromo.code}`,
    before: {
      id: deletedPromo.id,
      code: deletedPromo.code,
      discountType: deletedPromo.discountType,
      discountValue: deletedPromo.discountValue,
      usedCount: deletedPromo.usedCount,
    },
  });
  revalidatePath("/admin/promos");
}

export async function getPromoById(id: string) {
  return prisma.promoCode.findUnique({ where: { id } });
}

export async function updatePromo(id: string, data: {
  code: string;
  discountType: 'FIXED' | 'PERCENT';
  discountValue: number;
  minOrder: number;
  maxDiscount?: number | null;
  startDate?: Date | null;
  endDate?: Date | null;
  usageLimit?: number | null;
  showOnCheckout?: boolean;
}) {
  const promo = await prisma.promoCode.findUnique({ where: { id } });
  if (!promo) throw new Error("Kode promo tidak ditemukan");

  // Cek bentrok kode unik (jika kode diubah) terhadap promo lain.
  const newCode = data.code.toUpperCase();
  if (newCode !== promo.code) {
    const existing = await prisma.promoCode.findUnique({ where: { code: newCode } });
    if (existing) throw new Error("Kode promo sudah digunakan oleh promo lain.");
  }

  const updated = await prisma.promoCode.update({
    where: { id },
    data: {
      code: newCode,
      discountType: data.discountType,
      discountValue: Math.round(data.discountValue),
      minOrder: Math.round(data.minOrder),
      maxDiscount: data.maxDiscount ? Math.round(data.maxDiscount) : null,
      startDate: data.startDate ?? null,
      endDate: data.endDate ?? null,
      usageLimit: data.usageLimit ? Math.round(data.usageLimit) : null,
      showOnCheckout: data.showOnCheckout ?? false,
    }
  });
  await logAudit({
    action: "UPDATE",
    entity: "PROMO",
    entityId: updated.code,
    summary: `Memperbarui kode promo ${updated.code}`,
    before: {
      code: promo.code,
      discountType: promo.discountType,
      discountValue: promo.discountValue,
      minOrder: promo.minOrder,
      maxDiscount: promo.maxDiscount,
      startDate: promo.startDate,
      endDate: promo.endDate,
      usageLimit: promo.usageLimit,
      showOnCheckout: promo.showOnCheckout,
    },
    after: {
      code: updated.code,
      discountType: updated.discountType,
      discountValue: updated.discountValue,
      minOrder: updated.minOrder,
      maxDiscount: updated.maxDiscount,
      startDate: updated.startDate,
      endDate: updated.endDate,
      usageLimit: updated.usageLimit,
      showOnCheckout: updated.showOnCheckout,
    },
  });
  revalidatePath("/admin/promos");
}
