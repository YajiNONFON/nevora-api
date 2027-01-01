import { z } from "zod";
import { pageQuerySchema } from "@/shared/pagination/pagination";
import { normalizePhone } from "./domain/customer.rules";

const text = (min: number, max: number, what: string) => z.string().trim().min(min, `${what} est trop court.`).max(max, `${what} est trop long.`);

/** Accepts the usual ways of writing a number and stores one canonical form. */
export const phone = z
  .string()
  .transform((value) => normalizePhone(value))
  .refine((value): value is string => value !== null, "Numéro de téléphone invalide.");

export const customerParams = z.object({ customerId: z.uuid() });
export const addressParams = z.object({ addressId: z.uuid() });

const addressFields = {
  label: z.string().trim().max(40).default(""),
  recipientName: text(2, 80, "Le nom"),
  phone,
  city: text(2, 60, "La ville"),
  neighborhood: z.string().trim().max(80).default(""),
  details: text(3, 200, "L’adresse"),
  landmark: z.string().trim().max(120).default(""),
  isDefault: z.boolean().optional(),
};

export const addressBody = z.strictObject(addressFields);

export const addressPatchBody = z
  .strictObject({
    label: addressFields.label.unwrap(),
    recipientName: addressFields.recipientName,
    phone,
    city: addressFields.city,
    neighborhood: addressFields.neighborhood.unwrap(),
    details: addressFields.details,
    landmark: addressFields.landmark.unwrap(),
    isDefault: z.boolean(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Aucune modification.");

export const profilePatchBody = z
  .strictObject({ fullName: text(2, 80, "Le nom"), phone: phone.nullable() })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Aucune modification.");

export const customersQuery = pageQuerySchema.extend({
  q: z.string().trim().min(1).max(80).optional(),
  sort: z.string().optional(),
});

export type AddressInput = z.infer<typeof addressBody>;
export type AddressPatch = z.infer<typeof addressPatchBody>;
export type ProfilePatch = z.infer<typeof profilePatchBody>;
export type CustomersQuery = z.infer<typeof customersQuery>;
