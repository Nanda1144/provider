import { NextResponse } from "next/server";
import { getClearSessionCookieConfig } from "@/lib/auth";

export async function POST() {
  const response = NextResponse.json({ success: true, data: { loggedOut: true } }, { status: 200 });
  response.cookies.set(getClearSessionCookieConfig());
  return response;
}
