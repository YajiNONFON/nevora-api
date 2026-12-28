import { hasJoined, type StaffMember } from "./domain/staff.entity";
import { permissionsOf, roleLabels } from "./domain/staff.permissions";
import type { MeView, StaffView } from "./identity.types";

export const toView = (member: StaffMember): StaffView => ({
  id: member.id,
  email: member.email,
  name: member.name,
  role: member.role,
  roleLabel: roleLabels[member.role],
  active: member.active,
  joined: hasJoined(member),
  lastLoginAt: member.lastLoginAt?.toISOString() ?? null,
  createdAt: member.createdAt.toISOString(),
});

export const toMe = (member: StaffMember): MeView => ({ ...toView(member), permissions: [...permissionsOf(member.role)] });
