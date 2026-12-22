import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createSessionToken, getSessionCookieConfig } from "@/lib/auth";
import { AppError, handleApiError } from "@/lib/errors";
import { loginSchema } from "@/lib/validation/schemas";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { email, password } = loginSchema.parse(body);

    const userRecord = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });

    if (!userRecord) {
      throw new AppError("Invalid email or password", 401, "INVALID_CREDENTIALS");
    }

    const valid = await bcrypt.compare(password, userRecord.passwordHash);
    if (!valid) {
      throw new AppError("Invalid email or password", 401, "INVALID_CREDENTIALS");
    }

    if (!userRecord.isActive) {
      throw new AppError(
        "Your account is inactive. Please contact an administrator.",
        403,
        "ACCOUNT_INACTIVE"
      );
    }

    const user = {
      id: userRecord.id,
      email: userRecord.email,
      name: userRecord.name,
      role: userRecord.role === "ADMIN" ? ("admin" as const) : ("provider" as const),
    };

    const token = createSessionToken(user);
    const isHttps =
      request.nextUrl.protocol === "https:" ||
      request.headers.get("x-forwarded-proto") === "https";

    const response = NextResponse.json({ success: true, data: { user } }, { status: 200 });
    response.cookies.set(getSessionCookieConfig(token, isHttps));
    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
