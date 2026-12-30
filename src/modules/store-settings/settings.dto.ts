import { z } from "zod";
import { isPhone } from "@/contract/rules";

const phone = z.string().trim().refine(isPhone, "Numéro de téléphone invalide (8 à 15 chiffres).");
const optionalPhone = phone.or(z.literal(""));
const text = (max: number) => z.string().trim().max(max);

const isTimezone = (value: string): boolean => {
  try {
    new Intl.DateTimeFormat("fr-FR", { timeZone: value });
    return value.includes("/") || value === "UTC";
  } catch {
    return false;
  }
};

const hostname = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/, "Domaine invalide : écrivez seulement le nom (boutique.exemple.com), sans https://.");

const account = z.strictObject({ number: phone, holder: z.string().trim().min(2).max(60) }).partial();

/* Input ------------------------------------------------------------------------------------------------ */

export const updateSettingsBody = z
  .strictObject({
    identity: z
      .strictObject({
        name: z.string().trim().min(2).max(80),
        tagline: text(120),
        description: text(500),
        email: z.email().max(160).transform((v) => v.trim().toLowerCase()).or(z.literal("")),
        phone: optionalPhone,
        whatsapp: phone.nullable(),
        address: text(200),
        logoUrl: z.url({ protocol: /^https$/ }).max(500).nullable(),
        primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Couleur invalide (format #RRGGBB).").transform((v) => v.toLowerCase()),
        domain: hostname.nullable(),
      })
      .partial(),
    regional: z.strictObject({ timezone: z.string().refine(isTimezone, "Fuseau horaire inconnu (ex. Africa/Porto-Novo).") }).partial(),
    checkoutModes: z.strictObject({ prepaid: z.boolean(), pickup: z.boolean(), pay_on_delivery: z.boolean() }).partial(),
    pickup: z
      .strictObject({
        reservationHours: z.number().int().min(1).max(168),
        payOnline: z.boolean(),
        payAtPickup: z.boolean(),
        depositPercent: z.number().int().min(0).max(90),
      })
      .partial(),
    confirmWithoutFee: z.boolean(),
    stockHoldMinutes: z.number().int().min(10).max(120),
    paymentMethods: z.strictObject({ mtn_momo: z.boolean(), moov_money: z.boolean(), cash: z.boolean() }).partial(),
    paymentAccounts: z.strictObject({ mtn_momo: account, moov_money: account }).partial(),
    targetMargin: z.number().int().min(0).max(90),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: "Indiquez au moins une modification." });

export type UpdateSettingsInput = z.infer<typeof updateSettingsBody>;

/* Output ----------------------------------------------------------------------------------------------- */

const accountView = z.object({ number: z.string(), holder: z.string() });

export const publicStoreSchema = z.object({
  stockHoldMinutes: z.number(),
  identity: z.object({
    name: z.string(),
    tagline: z.string(),
    description: z.string(),
    email: z.string(),
    phone: z.string(),
    whatsapp: z.string().nullable(),
    address: z.string(),
    logoUrl: z.string().nullable(),
    primaryColor: z.string(),
    domain: z.string().nullable(),
  }),
  regional: z.object({ timezone: z.string(), currency: z.literal("XOF"), locale: z.literal("fr-BJ") }),
  checkoutModes: z.object({ prepaid: z.boolean(), pickup: z.boolean(), pay_on_delivery: z.boolean() }),
  pickup: z.object({ reservationHours: z.number(), payOnline: z.boolean(), payAtPickup: z.boolean(), depositPercent: z.number() }),
  paymentMethods: z.object({ mtn_momo: z.boolean(), moov_money: z.boolean(), cash: z.boolean() }),
});

export const settingsViewSchema = publicStoreSchema.extend({
  confirmWithoutFee: z.boolean(),
  paymentAccounts: z.object({ mtn_momo: accountView, moov_money: accountView }),
  targetMargin: z.number(),
  readiness: z.array(z.string()),
  updatedAt: z.string(),
  updatedById: z.uuid().nullable(),
});
