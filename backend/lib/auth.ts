import crypto from "crypto";
import { cookies } from "next/headers";
import { AppError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: "admin" | "provider";
}

const COOKIE_NAME = "prowider_session";

function requireSecret(name: string, minLength = 16): string {
  const value = process.env[name];
  if (!value || value.length < minLength) {
    throw new Error(`${name} must be configured with at least ${minLength} characters`);
  }
  return value;
}

function getAuthSecret(): string {
  return requireSecret("AUTH_SECRET", 16);
}

function signPayload(payloadB64: string): string {
  return crypto.createHmac("sha256", getAuthSecret()).update(payloadB64).digest("base64url");
}

export function createSessionToken(user: SessionUser): string {
  const exp = Date.now() + 1000 * 60 * 60 * 24;
  const payloadB64 = Buffer.from(JSON.stringify({ ...user, exp })).toString("base64url");
  const sig = signPayload(payloadB64);
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionUser | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expectedSig = signPayload(payloadB64);

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as SessionUser & {
      exp: number;
    };
    if (!decoded.exp || decoded.exp < Date.now()) {
      return null;
    }
    return {
      id: decoded.id,
      email: decoded.email,
      name: decoded.name,
      role: decoded.role,
    };
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export async function requireAuth(requiredRole?: "admin" | "provider"): Promise<SessionUser> {
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    throw new AppError("Authentication required", 401, "UNAUTHORIZED");
  }

  // Re-check the account so deactivated users and role changes take effect
  // immediately instead of waiting for the session token to expire.
  const userRecord = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: { id: true, email: true, name: true, role: true, isActive: true },
  });

  if (!userRecord || !userRecord.isActive) {
    throw new AppError("Your account is inactive. Please contact an administrator.", 401, "UNAUTHORIZED");
  }

  const user: SessionUser = {
    id: userRecord.id,
    email: userRecord.email,
    name: userRecord.name,
    role: userRecord.role === "ADMIN" ? "admin" : "provider",
  };

  if (requiredRole && user.role !== requiredRole) {
    throw new AppError(
      requiredRole === "admin" ? "Admin access required" : "Provider access required",
      403,
      "FORBIDDEN"
    );
  }
  return user;
}

export function getSessionCookieConfig(token: string, isHttps = false) {
  return {
    name: COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: isHttps,
    maxAge: 60 * 60 * 24,
  };
}

export function getClearSessionCookieConfig() {
  return {
    name: COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 0,
  };
}

export function verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
  if (!signatureHeader) return false;
  const secret = requireSecret("PAYMENT_WEBHOOK_SECRET", 16);
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const actual = signatureHeader.replace(/^sha256=/i, "").trim().toLowerCase();
  const aBuf = Buffer.from(actual);
  const eBuf = Buffer.from(expected);
  if (aBuf.length !== eBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, eBuf);
}

export function signWebhookPayload(rawBody: string): string {
  const secret = requireSecret("PAYMENT_WEBHOOK_SECRET", 16);
  return crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
}
