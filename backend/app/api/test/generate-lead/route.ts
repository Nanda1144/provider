import crypto from "crypto";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/errors";
import { createAndDistributeLead } from "@/lib/services/lead.service";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];
const SERVICES = ["Service 1", "Service 2", "Service 3"] as const;

export async function POST(request: NextRequest) {
  try {
    await requireAuth("admin");
    const body = await request.json().catch(() => ({}));
    const serviceType = SERVICES.includes(body?.serviceType)
      ? body.serviceType
      : SERVICES[Math.floor(Math.random() * SERVICES.length)];
    const simulateNotificationFailure = Boolean(body?.simulateNotificationFailure);

    const randDigits = String(Math.floor(100000000 + Math.random() * 899999999));
    const result = await createAndDistributeLead(
      {
        customerName: `Test Customer ${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
        mobileNumber: `9${randDigits}`,
        city: CITIES[Math.floor(Math.random() * CITIES.length)],
        serviceType,
        description: `Automated test enquiry for ${serviceType} relocation & packing service.`,
      },
      { simulateNotificationFailure }
    );

    return ok({
      ...result,
      assignedProviders: result.lead?.assignedProviders.map((p) => p.providerName) || [],
    });
  } catch (err) {
    return handleApiError(err);
  }
}
