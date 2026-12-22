import { getSessionUser } from "@/lib/auth";
import { fail, ok } from "@/lib/errors";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return fail("Not authenticated", 401, "UNAUTHORIZED");
  }
  return ok({ user });
}
