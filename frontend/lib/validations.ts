import { z } from "zod";

export const enquirySchema = z.object({
  customerName: z
    .string()
    .trim()
    .min(2, "Customer name must be at least 2 characters")
    .max(100, "Customer name must be under 100 characters"),
  mobileNumber: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$|^\d{10}$/, "Enter a valid 10-digit mobile number"),
  city: z
    .string()
    .trim()
    .min(2, "City must be at least 2 characters")
    .max(80, "City must be under 80 characters"),
  serviceType: z.enum(["Service 1", "Service 2", "Service 3"], {
    required_error: "Please select a service type",
  }),
  description: z
    .string()
    .trim()
    .min(10, "Please describe your requirement (at least 10 characters)")
    .max(1000, "Description must be under 1000 characters"),
});

export type EnquiryFormValues = z.infer<typeof enquirySchema>;

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

export type LoginFormValues = z.infer<typeof loginSchema>;
