"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, AlertCircle, Loader2, Send } from "lucide-react";
import { apiClient, ApiError } from "@/lib/api-client";
import { SERVICE_OPTIONS } from "@/lib/constants";
import { enquirySchema, type EnquiryFormValues } from "@/lib/validations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { LeadRecord } from "@/types/lead";

interface SubmitLeadResponse {
  lead: LeadRecord;
  distributionStatus: "allocated" | "pending_allocation";
  failureReason: string | null;
}

export function EnquiryForm() {
  const [serverError, setServerError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<SubmitLeadResponse | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<EnquiryFormValues>({
    resolver: zodResolver(enquirySchema),
    defaultValues: {
      customerName: "",
      mobileNumber: "",
      city: "",
      serviceType: "Service 1",
      description: "",
    },
  });

  const onSubmit = async (values: EnquiryFormValues) => {
    setServerError(null);
    setSuccessInfo(null);

    try {
      const response = await apiClient.post<SubmitLeadResponse>("/api/leads", values);
      setSuccessInfo(response);
      reset();
    } catch (err) {
      if (err instanceof ApiError) {
        setServerError(err.message);
      } else {
        setServerError("Unable to submit your enquiry. Please try again.");
      }
    }
  };

  return (
    <Card className="w-full max-w-2xl border-slate-200 shadow-sm">
      <CardHeader className="border-b border-slate-100 pb-5">
        <CardTitle className="text-xl text-slate-900">Request a Service Quote</CardTitle>
        <CardDescription>
          Submit your requirement below. Our system automatically matches and delivers your
          enquiry to three verified service providers—no provider selection needed.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-6">
        {serverError && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-3 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div>
              <p className="font-semibold">Submission Failed</p>
              <p className="mt-0.5">{serverError}</p>
            </div>
          </div>
        )}

        {successInfo && (
          <div
            role="status"
            className="mb-5 flex items-start gap-3 rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
          >
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <div>
              <p className="font-semibold">
                Enquiry Confirmed ({successInfo.lead.leadCode})
              </p>
              <p className="mt-1 text-emerald-800">
                {successInfo.distributionStatus === "allocated"
                  ? `Your ${successInfo.lead.serviceType} enquiry has been saved and automatically assigned to ${successInfo.lead.assignedProviders
                      .map((p) => p.providerName)
                      .join(", ")}.`
                  : `Your ${successInfo.lead.serviceType} enquiry has been saved and queued for allocation (${successInfo.failureReason || "pending provider capacity"}).`}
              </p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="customerName"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Customer Name <span className="text-red-500">*</span>
              </label>
              <Input
                id="customerName"
                placeholder="e.g. Aarav Sharma"
                disabled={isSubmitting}
                {...register("customerName")}
              />
              {errors.customerName && (
                <p className="mt-1 text-xs text-red-600">{errors.customerName.message}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="mobileNumber"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Mobile Number <span className="text-red-500">*</span>
              </label>
              <Input
                id="mobileNumber"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                placeholder="10-digit mobile number"
                disabled={isSubmitting}
                {...register("mobileNumber")}
              />
              {errors.mobileNumber && (
                <p className="mt-1 text-xs text-red-600">{errors.mobileNumber.message}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="city" className="mb-1.5 block text-sm font-medium text-slate-700">
                City <span className="text-red-500">*</span>
              </label>
              <Input
                id="city"
                placeholder="e.g. Bengaluru"
                disabled={isSubmitting}
                {...register("city")}
              />
              {errors.city && (
                <p className="mt-1 text-xs text-red-600">{errors.city.message}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="serviceType"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Service Type <span className="text-red-500">*</span>
              </label>
              <select
                id="serviceType"
                disabled={isSubmitting}
                {...register("serviceType")}
                className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-50 disabled:opacity-60"
              >
                {SERVICE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label} — {opt.description}
                  </option>
                ))}
              </select>
              {errors.serviceType && (
                <p className="mt-1 text-xs text-red-600">{errors.serviceType.message}</p>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="description"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Requirement Description <span className="text-red-500">*</span>
            </label>
            <Textarea
              id="description"
              rows={4}
              placeholder="Describe your moving or service requirements, preferred dates, and volume..."
              disabled={isSubmitting}
              {...register("description")}
            />
            {errors.description && (
              <p className="mt-1 text-xs text-red-600">{errors.description.message}</p>
            )}
          </div>

          <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Submitting & Distributing Lead...
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                Submit Service Enquiry
              </>
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
