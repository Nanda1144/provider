import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/errors";
import { createLeadSchema } from "@/lib/validation/schemas";
import { createAndDistributeLead, queryLeads } from "@/lib/services/lead.service";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = createLeadSchema.parse(body);
    const result = await createAndDistributeLead(parsed);
    return ok(result, 201);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function GET(request: NextRequest) {
  try {
    await requireAuth();
    const { searchParams } = new URL(request.url);
    const result = await queryLeads({
      search: (searchParams.get("search") || "").trim(),
      service: (searchParams.get("service") || "").trim(),
      serviceId: (searchParams.get("serviceId") || "").trim(),
      providerId: (searchParams.get("providerId") || "").trim(),
      date: (searchParams.get("date") || "").trim(),
      page: parseInt(searchParams.get("page") || "1", 10) || 1,
      limit: parseInt(searchParams.get("limit") || "10", 10) || 10,
    });
    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}
