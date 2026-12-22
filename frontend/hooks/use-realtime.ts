"use client";

import { useEffect, useRef, useState } from "react";
import type { RealtimeLeadEvent } from "@/types/api";

export type ConnectionState = "connecting" | "connected" | "reconnecting" | "disconnected" | "polling";

export function useRealtime(
  enabled: boolean,
  onEvent: (event: RealtimeLeadEvent) => void
) {
  const [status, setStatus] = useState<ConnectionState>("disconnected");
  const seenEventIds = useRef<Set<string>>(new Set());
  const lastEventIdRef = useRef<string | null>(null);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled) {
      setStatus("disconnected");
      return;
    }

    // Serverless instances do not share the in-process SSE broadcaster.
    // Poll the persisted dashboard data in production.
    if (process.env.NODE_ENV === "production") {
      setStatus("polling");
      const refresh = () => {
        if (document.visibilityState === "visible") {
          onEventRef.current({
            type: "CONNECTED",
            eventId: "poll",
            timestamp: new Date().toISOString(),
          });
        }
      };
      refresh();
      const interval = setInterval(refresh, 5000);
      document.addEventListener("visibilitychange", refresh);
      return () => {
        clearInterval(interval);
        document.removeEventListener("visibilitychange", refresh);
      };
    }

    let eventSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;
    let attempt = 0;

    const connect = () => {
      if (closed) return;
      setStatus(attempt === 0 ? "connecting" : "reconnecting");

      const url = lastEventIdRef.current
        ? `/api/events?lastEventId=${encodeURIComponent(lastEventIdRef.current)}`
        : "/api/events";
      eventSource = new EventSource(url, { withCredentials: true });

      eventSource.onopen = () => {
        attempt = 0;
        setStatus("connected");
      };

      eventSource.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(msg.data) as RealtimeLeadEvent;
          if (!parsed.eventId) return;

          lastEventIdRef.current = parsed.eventId;

          // Duplicate event prevention: live events racing with Last-Event-ID
          // replay are delivered only once.
          if (seenEventIds.current.has(parsed.eventId)) {
            return;
          }
          seenEventIds.current.add(parsed.eventId);
          if (seenEventIds.current.size > 500) {
            const first = seenEventIds.current.values().next().value;
            if (first) seenEventIds.current.delete(first);
          }

          onEventRef.current(parsed);
        } catch {
          // Ignore malformed keepalive/comments
        }
      };

      eventSource.onerror = () => {
        eventSource?.close();
        eventSource = null;
        if (closed) return;
        attempt += 1;
        setStatus("reconnecting");
        const delay = Math.min(10000, 1000 * Math.pow(1.5, Math.min(attempt, 5)));
        reconnectTimer = setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      eventSource?.close();
      setStatus("disconnected");
    };
  }, [enabled]);

  return { connectionStatus: status };
}
