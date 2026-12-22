import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  FilePlus2,
  Gauge,
  LayoutDashboard,
  Radio,
  Route,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const flowSteps = [
  {
    title: "Customer enquiry received",
    description: "Validated at the API and checked for duplicate mobile + service pairs.",
  },
  {
    title: "Eligibility and quota checked",
    description: "Active providers are evaluated against service coverage and monthly capacity.",
  },
  {
    title: "Three providers assigned",
    description: "Mandatory and rotating pool rules allocate the lead in a single transaction.",
  },
  {
    title: "Dashboards update instantly",
    description: "Server-Sent Events stream new leads, quotas, and subscription changes.",
  },
];

const highlights = [
  { value: "3", label: "Providers per distributed lead" },
  { value: "10", label: "Leads per provider monthly quota" },
  { value: "8", label: "Seeded providers across 3 services" },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-blue-700 text-sm font-bold text-white shadow-sm">
              P
            </div>
            <div>
              <span className="text-lg font-semibold tracking-tight text-slate-900">Prowider</span>
              <p className="text-[11px] leading-none text-slate-500">Lead Distribution</p>
            </div>
          </Link>
          <div className="flex items-center gap-2 sm:gap-3">
            <Link href="/request-service">
              <Button variant="outline" size="sm">
                Request Service
              </Button>
            </Link>
            <Link href="/dashboard">
              <Button size="sm">
                Provider Dashboard
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="border-b border-slate-200 bg-gradient-to-b from-blue-50 via-white to-white">
          <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:py-20">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-white px-3 py-1 text-xs font-medium text-blue-800 shadow-sm">
                <Radio className="h-3.5 w-3.5" />
                Automated Lead Generation &amp; Distribution
              </span>
              <h1 className="mt-5 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
                Route every service enquiry to{" "}
                <span className="text-blue-700">three verified providers.</span>
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600">
                Prowider captures customer requirements, prevents duplicates, applies mandatory
                and rotating allocation rules, enforces monthly quotas, and streams updates to
                provider dashboards in real time.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/request-service">
                  <Button size="lg">
                    <FilePlus2 className="h-4 w-4" />
                    Submit Customer Enquiry
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link href="/dashboard">
                  <Button variant="outline" size="lg">
                    <LayoutDashboard className="h-4 w-4" />
                    Open Provider Dashboard
                  </Button>
                </Link>
              </div>

              <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-slate-200 pt-6">
                {highlights.map((item) => (
                  <div key={item.label}>
                    <dt className="text-2xl font-bold text-slate-900">{item.value}</dt>
                    <dd className="mt-1 text-xs leading-relaxed text-slate-500">{item.label}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <Card className="border-slate-200 shadow-xl shadow-blue-950/5">
              <CardHeader className="border-b border-slate-100 pb-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <CardTitle>Allocation flow</CardTitle>
                    <p className="mt-1 text-xs text-slate-500">
                      Every enquiry follows the same auditable path
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    Transactional
                  </span>
                </div>
              </CardHeader>
              <CardContent className="space-y-5 pt-5">
                {flowSteps.map((step, index) => (
                  <div key={step.title} className="flex gap-3.5">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-semibold text-blue-700 ring-1 ring-inset ring-blue-100">
                      {index + 1}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{step.title}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                        {step.description}
                      </p>
                    </div>
                  </div>
                ))}
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Example rule · Service 1
                  </p>
                  <p className="mt-1 text-xs text-slate-700">
                    Mandatory <span className="font-semibold text-slate-900">PROV-001</span> plus
                    two providers selected by persistent rotation from PROV-002, PROV-003, and
                    PROV-004.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
              Built for reliable routing
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Clear rules, durable records, and live visibility
            </h2>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
            <Card className="transition-shadow hover:shadow-md">
              <CardHeader>
                <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                  <Route className="h-5 w-5" />
                </div>
                <CardTitle>Deterministic distribution</CardTitle>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-slate-600">
                Service-specific mandatory providers combine with persistent round-robin pools,
                database-enforced quotas, and a four-person rotation cycle.
              </CardContent>
            </Card>

            <Card className="transition-shadow hover:shadow-md">
              <CardHeader>
                <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                  <Gauge className="h-5 w-5" />
                </div>
                <CardTitle>Quota and recovery controls</CardTitle>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-slate-600">
                Pending allocations, notification retries, and a failed-payment subscription
                request path keep the system recoverable under capacity or delivery failures.
              </CardContent>
            </Card>

            <Card className="transition-shadow hover:shadow-md">
              <CardHeader>
                <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <CardTitle>Verified webhooks and live updates</CardTitle>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-slate-600">
                HMAC-SHA256 signatures protect payment callbacks, duplicate event IDs are ignored,
                and SSE pushes allocation changes to open dashboards.
              </CardContent>
            </Card>
          </div>
        </section>

        <section className="border-t border-slate-200 bg-slate-50">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-center">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-blue-700 ring-1 ring-slate-200">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Ready to see the provider workspace?
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Sign in with an admin or provider account to explore leads, quotas, and
                  subscription events.
                </p>
              </div>
            </div>
            <Link href="/login" className="shrink-0">
              <Button variant="outline">
                Sign in to Prowider
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:px-6">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            <span>Prowider · Automated Lead Distribution Platform</span>
          </div>
          <span>Next.js · PostgreSQL · Prisma · Server-Sent Events</span>
        </div>
      </footer>
    </div>
  );
}
