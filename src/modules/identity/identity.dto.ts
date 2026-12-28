import { z } from "zod";
import { PERMISSIONS, ROLES } from "./domain/staff.permissions";

const name = z.string().trim().min(2).max(80);

/* Input ------------------------------------------------------------------------------------------------ */

export const inviteBody = z.object({
  email: z.email().max(160).transform((v) => v.trim().toLowerCase()),
  name,
  role: z.enum(ROLES),
});

export const updateMemberBody = z
  .object({ name: name.optional(), role: z.enum(ROLES).optional(), active: z.boolean().optional() })
  .refine((body) => Object.keys(body).length > 0, { message: "Indiquez au moins une modification." });

export const memberParams = z.object({ id: z.uuid() });

export type InviteInput = z.infer<typeof inviteBody>;
export type UpdateMemberInput = z.infer<typeof updateMemberBody>;

/* Output ----------------------------------------------------------------------------------------------- */

export const staffViewSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  name: z.string(),
  role: z.enum(ROLES),
  roleLabel: z.string(),
  active: z.boolean(),
  joined: z.boolean(),
  lastLoginAt: z.string().nullable(),
  createdAt: z.string(),
});

export const meViewSchema = staffViewSchema.extend({ permissions: z.array(z.enum(PERMISSIONS)) });
