import { z } from "zod";

export const createLeadSchema = z
  .object({
    customerName: z.string().trim().min(2, "Customer name is required").max(100),
    mobileNumber: z
      .string()
      .trim()
      .regex(/^[6-9]\d{9}$|^\d{10}$/, "Enter a valid 10-digit mobile number"),
    city: z.string().trim().min(2, "City is required").max(80),
    serviceId: z.string().trim().optional(),
    serviceType: z.string().trim().optional(),
    description: z.string().trim().min(10, "Description must be at least 10 characters").max(1000),
  })
  .refine((data) => Boolean(data.serviceId || data.serviceType), {
    message: "Either serviceId or serviceType is required",
    path: ["serviceId"],
  });

export const loginSchema = z.object({
  email: z.string().trim().email("Valid email is required"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

export const subscribeSchema = z.object({
  providerId: z.string().trim().min(1, "providerId is required"),
});

export const bulkLeadSchema = z.object({
  count: z.number().int().min(1).max(25).default(10),
  serviceType: z.enum(["Service 1", "Service 2", "Service 3"]).optional(),
});
