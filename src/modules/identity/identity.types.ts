import type { Permission, Role } from "./domain/permissions";

export interface StaffMember {
  id: string;
  authUserId: string | null;
  email: string;
  name: string;
  role: Role;
  active: boolean;
  invitedById: string | null;
  lastLoginAt: Date | null;
  createdAt: Date;
}

/** What the API returns about a team member. */
export interface StaffView {
  id: string;
  email: string;
  name: string;
  role: Role;
  roleLabel: string;
  active: boolean;
  /** False until the invited person signs in for the first time. */
  joined: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface MeView extends StaffView {
  permissions: Permission[];
}
