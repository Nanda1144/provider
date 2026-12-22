import { PrismaClient, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const SERVICES = [
  {
    name: "Service 1",
    description: "Home & Office Shifting / Core Packing",
  },
  {
    name: "Service 2",
    description: "Vehicle & Specialized Logistics",
  },
  {
    name: "Service 3",
    description: "Full-Service Relocation & Storage",
  },
];

const PROVIDERS = [
  {
    providerCode: "PROV-001",
    name: "Provider 1",
    email: "provider1@prowider.io",
    phone: "9000000001",
    services: ["Service 1", "Service 3"],
  },
  {
    providerCode: "PROV-002",
    name: "Provider 2",
    email: "provider2@prowider.io",
    phone: "9000000002",
    services: ["Service 1", "Service 3"],
  },
  {
    providerCode: "PROV-003",
    name: "Provider 3",
    email: "provider3@prowider.io",
    phone: "9000000003",
    services: ["Service 1", "Service 3"],
  },
  {
    providerCode: "PROV-004",
    name: "Provider 4",
    email: "provider4@prowider.io",
    phone: "9000000004",
    services: ["Service 1", "Service 3"],
  },
  {
    providerCode: "PROV-005",
    name: "Provider 5",
    email: "provider5@prowider.io",
    phone: "9000000005",
    services: ["Service 2", "Service 3"],
  },
  {
    providerCode: "PROV-006",
    name: "Provider 6",
    email: "provider6@prowider.io",
    phone: "9000000006",
    services: ["Service 2", "Service 3"],
  },
  {
    providerCode: "PROV-007",
    name: "Provider 7",
    email: "provider7@prowider.io",
    phone: "9000000007",
    services: ["Service 2", "Service 3"],
  },
  {
    providerCode: "PROV-008",
    name: "Provider 8",
    email: "provider8@prowider.io",
    phone: "9000000008",
    services: ["Service 2", "Service 3"],
  },
];

export async function runSeed() {
  const now = new Date();
  const month = now.getUTCMonth() + 1;
  const year = now.getUTCFullYear();

  // 1. Upsert 3 Services & initialize AllocationRotation
  const serviceMap = new Map<string, string>();
  for (const svc of SERVICES) {
    const record = await prisma.service.upsert({
      where: { name: svc.name },
      update: { description: svc.description },
      create: {
        name: svc.name,
        description: svc.description,
        isActive: true,
      },
    });
    serviceMap.set(svc.name, record.id);

    await prisma.allocationRotation.upsert({
      where: { serviceId: record.id },
      update: {},
      create: {
        serviceId: record.id,
        rotationPosition: 0,
      },
    });
  }

  // 2. Upsert 8 Providers, ProviderService mappings, and current month ProviderQuota
  for (const prov of PROVIDERS) {
    const provider = await prisma.provider.upsert({
      where: { providerCode: prov.providerCode },
      update: {
        name: prov.name,
        email: prov.email,
        phone: prov.phone,
        isActive: true,
        monthlyQuota: 10,
      },
      create: {
        providerCode: prov.providerCode,
        name: prov.name,
        email: prov.email,
        phone: prov.phone,
        isActive: true,
        monthlyQuota: 10,
        // Seeded providers are enabled for the demo; the subscription flow can
        // later renew/activate them without re-running the seed.
        subscriptionStatus: "ACTIVE",
      },
    });

    for (const svcName of prov.services) {
      const serviceId = serviceMap.get(svcName);
      if (!serviceId) continue;

      await prisma.providerService.upsert({
        where: {
          providerId_serviceId: {
            providerId: provider.id,
            serviceId,
          },
        },
        update: {},
        create: {
          providerId: provider.id,
          serviceId,
        },
      });
    }

    await prisma.providerQuota.upsert({
      where: {
        providerId_month_year: {
          providerId: provider.id,
          month,
          year,
        },
      },
      update: { quotaLimit: 10 },
      create: {
        providerId: provider.id,
        month,
        year,
        allocatedCount: 0,
        quotaLimit: 10,
      },
    });
  }

  // 3. Seed Admin and Provider Viewer accounts from env vars. Passwords are
  //    only written when the user is first created, so re-seeding never resets
  //    a password that an operator has already changed.
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword) {
    throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD must be set before seeding.");
  }
  if (adminPassword.length < 8) {
    throw new Error("ADMIN_PASSWORD must be at least 8 characters.");
  }

  const normalizedAdminEmail = adminEmail.toLowerCase();
  const existingAdmin = await prisma.user.findUnique({
    where: { email: normalizedAdminEmail },
  });
  if (existingAdmin) {
    await prisma.user.update({
      where: { id: existingAdmin.id },
      data: { name: "System Administrator", role: UserRole.ADMIN },
    });
  } else {
    await prisma.user.create({
      data: {
        email: normalizedAdminEmail,
        name: "System Administrator",
        passwordHash: await bcrypt.hash(adminPassword, 10),
        role: UserRole.ADMIN,
        isActive: true,
      },
    });
  }

  const providerEmail = process.env.PROVIDER_EMAIL;
  const providerPassword = process.env.PROVIDER_PASSWORD;
  if (providerEmail && providerPassword) {
    const normalizedProviderEmail = providerEmail.toLowerCase();
    const existingViewer = await prisma.user.findUnique({
      where: { email: normalizedProviderEmail },
    });
    if (existingViewer) {
      await prisma.user.update({
        where: { id: existingViewer.id },
        data: { name: "Provider Operations", role: UserRole.PROVIDER },
      });
    } else {
      await prisma.user.create({
        data: {
          email: normalizedProviderEmail,
          name: "Provider Operations",
          passwordHash: await bcrypt.hash(providerPassword, 10),
          role: UserRole.PROVIDER,
          isActive: true,
        },
      });
    }
  }
}

if (require.main === module) {
  runSeed()
    .then(async () => {
      console.log("Database seed completed idempotently.");
      await prisma.$disconnect();
    })
    .catch(async (err) => {
      console.error("Database seed failed:", err);
      await prisma.$disconnect();
      process.exit(1);
    });
}
