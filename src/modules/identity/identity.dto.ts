import { z } from "zod";
import { ROLES } from "./domain/permissions";

const name = z.string().trim().min(2).max(80);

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
