import crypto from "crypto";

export type SseEventType =
  | "CONNECTED"
  | "LEAD_SUBMITTED"
  | "LEAD_DISTRIBUTED"
  | "PROVIDER_QUOTA_CHANGED"
  | "PROVIDER_UPDATED"
  | "ALLOCATION_PENDING"
  | "PAYMENT_SUCCEEDED"
  | "PAYMENT_FAILED"
  | "SUBSCRIPTION_ACTIVATED"
  | "NOTIFICATION_FAILED"
  | "NOTIFICATION_UPDATED";

export interface SseEventPayload {
  type: SseEventType;
  eventId?: string;
  timestamp?: string;
  data: Record<string, unknown>;
}

export interface SseEnvelope extends SseEventPayload {
  eventId: string;
  timestamp: string;
}

type SseClient = {
  id: string;
  controller: ReadableStreamDefaultController<Uint8Array>;
};

const HISTORY_LIMIT = 100;

declare global {
  var __backendSseClients: Set<SseClient> | undefined;
  var __backendSseHistory: SseEnvelope[] | undefined;
  var __backendSseSeq: number | undefined;
}

const clients: Set<SseClient> = globalThis.__backendSseClients || new Set<SseClient>();
if (!globalThis.__backendSseClients) {
  globalThis.__backendSseClients = clients;
}

const history: SseEnvelope[] = globalThis.__backendSseHistory || [];
if (!globalThis.__backendSseHistory) {
  globalThis.__backendSseHistory = history;
}

const encoder = new TextEncoder();

export function formatSseEvent(envelope: SseEnvelope): string {
  return `id: ${envelope.eventId}\nevent: message\ndata: ${JSON.stringify(envelope)}\n\n`;
}

export function addSseClient(client: SseClient) {
  clients.add(client);
}

export function removeSseClient(client: SseClient) {
  clients.delete(client);
}

export function getReplayEvents(lastEventId: string | null | undefined): SseEnvelope[] {
  if (!lastEventId) return [];
  const index = history.findIndex((event) => event.eventId === lastEventId);
  if (index === -1) return [];
  return history.slice(index + 1);
}

export function broadcastEvent(event: SseEventPayload): SseEnvelope {
  const envelope: SseEnvelope = {
    type: event.type,
    eventId: event.eventId || crypto.randomUUID(),
    timestamp: event.timestamp || new Date().toISOString(),
    data: event.data,
  };

  history.push(envelope);
  if (history.length > HISTORY_LIMIT) {
    history.splice(0, history.length - HISTORY_LIMIT);
  }

  const encoded = encoder.encode(formatSseEvent(envelope));

  for (const client of Array.from(clients)) {
    try {
      client.controller.enqueue(encoded);
    } catch {
      clients.delete(client);
    }
  }

  return envelope;
}
