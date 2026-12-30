import type { Logger } from "pino";
import type { Env } from "@/config/env";
import type { IdentityModule } from "@/modules/identity/identity.module";
import type { Db } from "@/shared/db/prisma";
import type { MovementType, ReservationStatus, StockLevel } from "./domain/inventory.entity";

export interface InventoryDeps {
  db: Db;
  identity: Pick<IdentityModule, "authenticate" | "requireStaff">;
  env: Pick<Env, "CRON_SECRET">;
  logger: Logger;
  /** Clock, replaceable in tests. */
  now?: () => Date;
}

export interface StockItemView {
  variantId: string;
  sku: string;
  variantLabel: string;
  productId: string;
  productName: string;
  onHand: number;
  reserved: number;
  available: number;
  threshold: number;
  level: StockLevel;
}

export interface MovementView {
  id: string;
  type: MovementType;
  delta: number;
  reservedDelta: number;
  onHandAfter: number;
  reservedAfter: number;
  reason: string;
  reference: string | null;
  actor: { id: string; name: string } | null;
  createdAt: string;
}

export interface ReservationView {
  id: string;
  reference: string;
  variantId: string;
  quantity: number;
  status: ReservationStatus;
  expiresAt: string;
}

/** What the storefront may know: whether it can be bought, and a small number when stock is nearly out. */
export interface AvailabilityView {
  variantId: string;
  inStock: boolean;
  /** Real availability up to 10; above that, 10. */
  available: number;
}

export interface NewMovement {
  type: MovementType;
  delta: number;
  reservedDelta: number;
  reason: string;
  reservationId?: string;
  actorId?: string;
}
