import { z } from "zod";
import { SUPPORTED_CITIES } from "./cities";

export const DietSchema = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export type DietType = z.infer<typeof DietSchema>;

export const SignupSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(100),
  diet: DietSchema.default("veg"),
  allergens: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  city: z.string().trim().min(1).max(60).default("Bengaluru"),
  address: z.string().trim().min(3).max(240).optional(),
  defaultBudget: z.number().int().min(50).max(50000).default(500),
});

export const LoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(128),
});

export const ProfileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  diet: DietSchema.optional(),
  allergens: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  city: z.string().trim().min(1).max(60).optional(),
  address: z.string().trim().min(3).max(240).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  defaultBudget: z.number().int().min(50).max(50000).optional(),
});

export const EvalTokenSchema = z.object({
  diet: DietSchema,
  allergens: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  city: z.string().trim().min(1).max(60),
  budget: z.number().int().min(50).max(50000).default(500),
});

export const SUPPORTED_CITIES_LIST = SUPPORTED_CITIES;
