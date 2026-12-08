import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { encrypt } from "@/lib/auth";
import { logAudit } from "@/lib/audit";

export async function POST(request: Request) {
  try {
    const { email, password } = await request.json();

    const admin = await prisma.admin.findUnique({
      where: { email },
    });

    if (!admin) {
      return NextResponse.json({ error: "Akun tidak ditemukan" }, { status: 401 });
    }

    const isPasswordValid = await bcrypt.compare(password, admin.passwordHash);

    if (!isPasswordValid) {
      return NextResponse.json({ error: "Password salah" }, { status: 401 });
    }

    // Create session
    const expires = new Date(Date.now() + 2 * 60 * 60 * 1000); // 2 hours
    const session = await encrypt({ adminId: admin.id, email: admin.email, role: admin.role, name: admin.name, expires });

    const response = NextResponse.json({ success: true });
    response.cookies.set("session", session, {
      expires,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    });

    await logAudit({
      action: "LOGIN",
      entity: "ADMIN",
      entityId: admin.id,
      summary: `Login admin ${admin.email} (${admin.role})`,
      after: { email: admin.email, name: admin.name, role: admin.role },
      actor: { id: admin.id, email: admin.email, name: admin.name, role: admin.role },
      requestHeaders: request.headers,
    });

    return response;
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json({ error: "Terjadi kesalahan server" }, { status: 500 });
  }
}
