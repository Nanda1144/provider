import { prisma } from "@/lib/prisma";
import { handleApiError, ok } from "@/lib/errors";

export async function GET() {
  try {
    const services = await prisma.service.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    });
    return ok({ services });
  } catch (err) {
    return handleApiError(err);
  }
}
