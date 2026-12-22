import crypto from "crypto";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  addSseClient,
  formatSseEvent,
  getReplayEvents,
  removeSseClient,
} from "@/lib/services/event.service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    await requireAuth();
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }

  const lastEventId =
    request.headers.get("last-event-id") ||
    request.nextUrl.searchParams.get("lastEventId");
  const clientId = crypto.randomUUID();
  const encoder = new TextEncoder();
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let registeredClient: {
    id: string;
    controller: ReadableStreamDefaultController<Uint8Array>;
  } | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      registeredClient = { id: clientId, controller };
      addSseClient(registeredClient);

      // Replay events the browser missed while disconnected. The client
      // de-duplicates by eventId, so a racing live event is harmless.
      for (const replay of getReplayEvents(lastEventId)) {
        controller.enqueue(encoder.encode(formatSseEvent(replay)));
      }

      const initial = {
        type: "CONNECTED" as const,
        eventId: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        data: { message: "Real-time SSE stream connected" },
      };
      controller.enqueue(encoder.encode(formatSseEvent(initial)));

      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: keepalive\n\n`));
        } catch {
          if (heartbeat) clearInterval(heartbeat);
          if (registeredClient) removeSseClient(registeredClient);
        }
      }, 15000);
    },
    cancel() {
      if (heartbeat) clearInterval(heartbeat);
      if (registeredClient) removeSseClient(registeredClient);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
