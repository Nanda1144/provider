import Link from "next/link";
import { ShieldCheck, ArrowRight, CheckCircle2, Route } from "lucide-react";
import { EnquiryForm } from "@/components/forms/EnquiryForm";
import { Button } from "@/components/ui/button";

const benefits = [
  "No provider selection needed — the platform matches eligible providers for you.",
  "Duplicate protection is applied per mobile number and service type.",
  "Your enquiry is delivered to exactly three providers, subject to active capacity.",
];

export default function RequestServicePage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-blue-50 via-white to-slate-50">
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-blue-700 text-sm font-bold text-white shadow-sm">
              P
            </div>
            <div>
              <span className="text-base font-semibold text-slate-900">Prowider</span>
              <p className="text-[11px] leading-none text-slate-500">Customer Service Portal</p>
            </div>
          </Link>
          <Link href="/dashboard">
            <Button variant="outline" size="sm">
              Provider Login
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[0.8fr_1.2fr] lg:items-start lg:py-14">
        <aside className="lg:sticky lg:top-24">
          <span className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-white px-3 py-1 text-xs font-medium text-blue-800 shadow-sm">
            <Route className="h-3.5 w-3.5" />
            Customer Enquiry
          </span>
          <h1 className="mt-4 text-3xl font-bold leading-tight tracking-tight text-slate-900">
            Tell us what you need. We&apos;ll route it to three providers.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            Share your requirement once. Prowider validates the details, prevents duplicates, and
            assigns your enquiry to eligible active providers with available monthly capacity.
          </p>

          <ul className="mt-7 space-y-3">
            {benefits.map((benefit) => (
              <li key={benefit} className="flex items-start gap-2.5 text-sm text-slate-700">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span>{benefit}</span>
              </li>
            ))}
          </ul>

          <div className="mt-8 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
              <p className="text-xs leading-relaxed text-slate-600">
                Duplicate protection: one enquiry per mobile number per service type. Enquiries
                for a different service type remain permitted.
              </p>
            </div>
          </div>
        </aside>

        <div className="flex justify-center lg:justify-end">
          <EnquiryForm />
        </div>
      </main>
    </div>
  );
}
