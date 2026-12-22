import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ path: string[] }> };

async function forwardRequest(request: NextRequest, context: RouteContext) {
  const backendUrl = process.env.BACKEND_URL ||
    (process.env.VERCEL ? undefined : "http://127.0.0.1:4000");
  if (!backendUrl) {
    return Response.json({ success: false, error: "Backend service is unavailable" }, { status: 503 });
  }

  const { path } = await context.params;
  const target = new URL(`${backendUrl.replace(/\/+$/, "")}/api/${path.map(encodeURIComponent).join("/")}`);
  target.search = request.nextUrl.search;

  const headers = new Headers(request.headers);
  for (const name of ["host", "connection", "content-length", "accept-encoding"]) headers.delete(name);

  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body: ["GET", "HEAD"].includes(request.method) ? undefined : await request.arrayBuffer(),
      cache: "no-store",
      redirect: "manual",
    });
    const responseHeaders = new Headers(upstream.headers);
    for (const name of ["connection", "transfer-encoding", "content-length", "content-encoding"]) {
      responseHeaders.delete(name);
    }
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch {
    return Response.json({ success: false, error: "Backend service is unavailable" }, { status: 502 });
  }
}

export const GET = forwardRequest;
export const HEAD = forwardRequest;
export const POST = forwardRequest;
export const PUT = forwardRequest;
export const PATCH = forwardRequest;
export const DELETE = forwardRequest;
