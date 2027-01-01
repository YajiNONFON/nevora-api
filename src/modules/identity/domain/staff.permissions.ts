/**
 * What each role may do. Roles are an enum in the database; the rules live here so they are reviewed in code,
 * tested, and impossible to change by editing a row.
 * The dashboard's "Rôles et permissions" table mirrors this matrix.
 */
export const ROLES = ["OWNER", "MANAGER", "PREPARER"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = ["orders:view", "payments:confirm", "stock:edit", "pricing:edit", "catalog:edit", "customers:view", "settings:edit", "settings:payment-accounts", "team:manage"] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const roleLabels: Record<Role, string> = {
  OWNER: "Propriétaire",
  MANAGER: "Gestionnaire",
  PREPARER: "Préparateur",
};

export const permissionLabels: Record<Permission, string> = {
  "orders:view": "Voir les commandes",
  "payments:confirm": "Confirmer les paiements",
  "stock:edit": "Modifier le stock",
  "pricing:edit": "Modifier les prix et promotions",
  "catalog:edit": "Gérer le catalogue (produits, catégories, publication)",
  "customers:view": "Voir les clients et leurs coordonnées",
  "settings:edit": "Modifier les paramètres de la boutique",
  "settings:payment-accounts": "Modifier les numéros Mobile Money de réception",
  "team:manage": "Gérer l’équipe et les rôles",
};

const matrix: Record<Role, readonly Permission[]> = {
  OWNER: PERMISSIONS,
  MANAGER: ["orders:view", "payments:confirm", "stock:edit", "pricing:edit", "catalog:edit", "customers:view", "settings:edit"],
  PREPARER: ["orders:view"],
};

export const permissionsOf = (role: Role): readonly Permission[] => matrix[role];
export const can = (role: Role, permission: Permission): boolean => matrix[role].includes(permission);
