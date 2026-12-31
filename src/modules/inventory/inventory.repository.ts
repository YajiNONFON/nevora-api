import { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/shared/db/prisma";
import { isUniqueViolation } from "@/modules/identity/identity.repository";
import type { InventoryItem, Reservation, ReservationStatus } from "./domain/inventory.entity";
import type { AvailabilityView, MovementView, NewMovement, StockItemView } from "./inventory.types";
import { levelOf } from "./domain/inventory.entity";

type Executor = Pick<Db, "$queryRaw" | "$executeRaw">;

interface ItemRow {
  variantId: string;
  sku: string;
  label: string;
  productId: string;
  productName: string;
  onHand: number;
  reserved: number;
  threshold: number;
}

const toStockItemView = (row: ItemRow): StockItemView => {
  const item: InventoryItem = { variantId: row.variantId, onHand: row.onHand, reserved: row.reserved, threshold: row.threshold };
  return {
    variantId: row.variantId,
    sku: row.sku,
    variantLabel: row.label,
    productId: row.productId,
    productName: row.productName,
    onHand: row.onHand,
    reserved: row.reserved,
    available: row.onHand - row.reserved,
    threshold: row.threshold,
    level: levelOf(item),
  };
};

export interface StockFilter {
  q?: string | undefined;
  productId?: string | undefined;
  variantId?: string | undefined;
  /** Only what is out of stock or at or under its alert threshold. */
  alert?: boolean | undefined;
}

const stockWhere = (filter: StockFilter): Prisma.Sql => {
  const parts: Prisma.Sql[] = [Prisma.sql`p."status" <> 'archived'`];
  if (filter.variantId) parts.push(Prisma.sql`v."id" = ${filter.variantId}::uuid`);
  if (filter.productId) parts.push(Prisma.sql`p."id" = ${filter.productId}::uuid`);
  if (filter.q) {
    const like = `%${filter.q.replace(/[\\%_]/g, "\\$&")}%`;
    parts.push(Prisma.sql`(p."name" ILIKE ${like} OR v."sku" ILIKE ${like} OR v."label" ILIKE ${like})`);
  }
  if (filter.alert) parts.push(Prisma.sql`COALESCE(i."onHand" - i."reserved", 0) <= COALESCE(i."threshold", 0)`);
  return Prisma.join(parts, " AND ");
};

const FROM = Prisma.sql`FROM "product_variants" v JOIN "products" p ON p."id" = v."productId" LEFT JOIN "inventory_items" i ON i."variantId" = v."id"`;

/** A locked set of inventory rows, valid until the transaction ends. */
export interface StockTransaction {
  /** The locked stock of each variant that exists. Kept up to date by `save`. */
  items: Map<string, InventoryItem>;
  save(variantId: string, next: { onHand: number; reserved: number }, movement: NewMovement): Promise<InventoryItem>;
  createReservation(input: { reference: string; variantId: string; quantity: number; expiresAt: Date }): Promise<Reservation>;
  /** Reservations of this reference that are still active, locked. */
  activeReservations(reference: string): Promise<Reservation[]>;
  /** These reservations if they are still active and due, locked. */
  dueReservations(ids: string[], now: Date): Promise<Reservation[]>;
  reservationsExist(reference: string): Promise<boolean>;
  settle(id: string, status: Exclude<ReservationStatus, "active">, at: Date): Promise<void>;
  setThreshold(variantId: string, threshold: number): Promise<InventoryItem>;
}

const toItem = (row: { variantId: string; onHand: number; reserved: number; threshold: number }): InventoryItem => ({
  variantId: row.variantId,
  onHand: row.onHand,
  reserved: row.reserved,
  threshold: row.threshold,
});

const toReservation = (row: { id: string; reference: string; variantId: string; quantity: number; status: ReservationStatus; expiresAt: Date }): Reservation => ({
  id: row.id,
  reference: row.reference,
  variantId: row.variantId,
  quantity: row.quantity,
  status: row.status,
  expiresAt: row.expiresAt,
});

/** Persistence only. What may happen to stock is decided by the domain rules, in the service. */
export class InventoryRepository {
  constructor(private readonly db: Db) {}

  /* Reading */

  async listStock(filter: StockFilter, skip: number, take: number): Promise<{ items: StockItemView[]; total: number }> {
    const where = stockWhere(filter);
    const [rows, count] = await Promise.all([
      this.db.$queryRaw<ItemRow[]>`
        SELECT v."id" AS "variantId", v."sku", v."label", p."id" AS "productId", p."name" AS "productName",
               COALESCE(i."onHand", 0)::int AS "onHand", COALESCE(i."reserved", 0)::int AS "reserved", COALESCE(i."threshold", 0)::int AS "threshold"
        ${FROM} WHERE ${where} ORDER BY p."name", v."position", v."sku" LIMIT ${take} OFFSET ${skip}`,
      this.db.$queryRaw<{ total: bigint }[]>`SELECT COUNT(*) AS "total" ${FROM} WHERE ${where}`,
    ]);
    return { items: rows.map(toStockItemView), total: Number(count[0]?.total ?? 0) };
  }

  async getStock(variantId: string): Promise<StockItemView | null> {
    return (await this.listStock({ variantId }, 0, 1)).items[0] ?? null;
  }

  async variantExists(variantId: string): Promise<boolean> {
    return (await this.db.productVariant.count({ where: { id: variantId } })) > 0;
  }

  async listMovements(variantId: string, skip: number, take: number): Promise<{ items: MovementView[]; total: number }> {
    const where = { variantId };
    const [rows, total] = await this.db.$transaction([
      this.db.stockMovement.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take, include: { reservation: { select: { reference: true } }, actor: { select: { id: true, name: true } } } }),
      this.db.stockMovement.count({ where }),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        type: row.type,
        delta: row.delta,
        reservedDelta: row.reservedDelta,
        onHandAfter: row.onHandAfter,
        reservedAfter: row.reservedAfter,
        reason: row.reason,
        reference: row.reservation?.reference ?? null,
        actor: row.actor,
        createdAt: row.createdAt.toISOString(),
      })),
      total,
    };
  }

  /** Exact units that can still be sold per variant (on hand minus held). Variants without a stock row count as 0. */
  async availableQuantities(variantIds: string[]): Promise<Map<string, number>> {
    const rows = await this.db.$queryRaw<{ variantId: string; available: number }[]>`
      SELECT v."id" AS "variantId", GREATEST(COALESCE(i."onHand" - i."reserved", 0), 0)::int AS "available"
      FROM "product_variants" v
      LEFT JOIN "inventory_items" i ON i."variantId" = v."id"
      WHERE v."id" = ANY(${variantIds}::uuid[])`;
    return new Map(rows.map((row) => [row.variantId, row.available]));
  }

  async availability(variantIds: string[]): Promise<AvailabilityView[]> {
    const rows = await this.db.$queryRaw<{ variantId: string; available: number }[]>`
      SELECT v."id" AS "variantId", GREATEST(COALESCE(i."onHand" - i."reserved", 0), 0)::int AS "available"
      FROM "product_variants" v
      JOIN "products" p ON p."id" = v."productId" AND p."status" = 'active'
      JOIN "categories" c ON c."id" = p."categoryId" AND c."active"
      LEFT JOIN "inventory_items" i ON i."variantId" = v."id"
      WHERE v."active" AND v."id" = ANY(${variantIds}::uuid[])`;
    return rows.map((row) => ({ variantId: row.variantId, inStock: row.available > 0, available: Math.min(row.available, 10) }));
  }

  /** Variants with an active reservation for this reference, and whether the reference has any reservation at all. */
  async reservationsOf(reference: string): Promise<{ variantIds: string[]; statuses: ReservationStatus[] }> {
    const rows = await this.db.stockReservation.findMany({ where: { reference }, select: { variantId: true, status: true } });
    return { variantIds: rows.filter((row) => row.status === "active").map((row) => row.variantId), statuses: rows.map((row) => row.status) };
  }

  /** Active reservations whose deadline has passed, oldest first. */
  async findDue(now: Date, limit: number, variantIds?: string[]): Promise<Reservation[]> {
    const rows = await this.db.stockReservation.findMany({
      where: { status: "active", expiresAt: { lte: now }, ...(variantIds ? { variantId: { in: variantIds } } : {}) },
      orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
      take: limit,
    });
    return rows.map(toReservation);
  }

  /* Writing */

  /**
   * Runs `work` in a transaction that holds the stock rows of these variants (created on the fly when a variant has never been stocked).
   * Rows are always locked in id order, so two transactions touching the same variants can never wait for each other.
   */
  inStockLock<T>(variantIds: string[], work: (tx: StockTransaction) => Promise<T>): Promise<T> {
    const ids = [...new Set(variantIds)].sort();
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO "inventory_items" ("variantId", "updatedAt")
        SELECT v."id", now() FROM "product_variants" v WHERE v."id" = ANY(${ids}::uuid[]) ON CONFLICT ("variantId") DO NOTHING`;
      const locked = await tx.$queryRaw<{ variantId: string; onHand: number; reserved: number; threshold: number }[]>`
        SELECT "variantId", "onHand", "reserved", "threshold" FROM "inventory_items" WHERE "variantId" = ANY(${ids}::uuid[]) ORDER BY "variantId" FOR UPDATE`;
      const items = new Map(locked.map((row) => [row.variantId, toItem(row)]));

      return work({
        items,
        save: async (variantId, next, movement) => {
          const row = await tx.inventoryItem.update({ where: { variantId }, data: { onHand: next.onHand, reserved: next.reserved } });
          await tx.stockMovement.create({
            data: {
              variantId,
              type: movement.type,
              delta: movement.delta,
              reservedDelta: movement.reservedDelta,
              onHandAfter: row.onHand,
              reservedAfter: row.reserved,
              reason: movement.reason,
              ...(movement.reservationId ? { reservationId: movement.reservationId } : {}),
              ...(movement.actorId ? { actorId: movement.actorId } : {}),
            },
          });
          const item = toItem(row);
          items.set(variantId, item);
          return item;
        },
        createReservation: async (input) => toReservation(await tx.stockReservation.create({ data: input })),
        activeReservations: async (reference) => {
          const rows = await tx.$queryRaw<{ id: string; reference: string; variantId: string; quantity: number; status: ReservationStatus; expiresAt: Date }[]>`
            SELECT "id", "reference", "variantId", "quantity", "status", "expiresAt" FROM "stock_reservations"
            WHERE "reference" = ${reference} AND "status" = 'active' ORDER BY "variantId" FOR UPDATE`;
          return rows.map(toReservation);
        },
        dueReservations: async (reservationIds, now) => {
          const rows = await tx.$queryRaw<{ id: string; reference: string; variantId: string; quantity: number; status: ReservationStatus; expiresAt: Date }[]>`
            SELECT "id", "reference", "variantId", "quantity", "status", "expiresAt" FROM "stock_reservations"
            WHERE "id" = ANY(${reservationIds}::uuid[]) AND "status" = 'active' AND "expiresAt" <= ${now} ORDER BY "variantId", "id" FOR UPDATE`;
          return rows.map(toReservation);
        },
        reservationsExist: async (reference) => (await tx.stockReservation.count({ where: { reference } })) > 0,
        settle: async (id, status, at) => void (await tx.stockReservation.update({ where: { id }, data: { status, settledAt: at } })),
        setThreshold: async (variantId, threshold) => {
          const row = await tx.inventoryItem.update({ where: { variantId }, data: { threshold } });
          const item = toItem(row);
          items.set(variantId, item);
          return item;
        },
      });
    });
  }
}

export { isUniqueViolation };
export type { Executor };
