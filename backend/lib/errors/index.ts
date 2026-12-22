import { NextResponse } from "next/server";
import { ZodError } from "zod";

export class AppError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code = "BAD_REQUEST") {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
  }
}

export function ok<T>(data: T, status = 200, message?: string) {
  return NextResponse.json(
    {
      success: true,
      ...(message ? { message } : {}),
      data,
    },
    { status }
  );
}

export function fail(message: string, status = 400, code = "ERROR") {
  return NextResponse.json(
    {
      success: false,
      message,
      error: message,
      code,
      data: null,
    },
    { status }
  );
}

export function handleApiError(err: unknown) {
  if (err instanceof AppError) {
    return fail(err.message, err.status, err.code);
  }

  if (err instanceof ZodError) {
    const first = err.errors[0]?.message || "Validation failed";
    return fail(first, 400, "VALIDATION_ERROR");
  }

  const prismaErr = err as { code?: string };
  if (prismaErr?.code === "P2002") {
    return fail("Duplicate record violates unique constraint", 409, "CONFLICT");
  }

  console.error("Unhandled API error:", err instanceof Error ? err.message : "Unknown error");
  return fail("An internal server error occurred", 500, "INTERNAL_ERROR");
}
