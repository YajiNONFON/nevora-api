import type { Logger } from "pino";
import { ValidationError } from "@/shared/errors";
import type { StaffMember } from "@/modules/identity/domain/staff.entity";
import { pageMeta, toSkipTake, type PageMeta } from "@/shared/pagination/pagination";
import { type InventoryItem, type Reservation, type ReservationLine } from "./domain/inventory.entity";
import {
  ReferenceAlreadyReservedError,
  ReservationDeadlineError,
  ReservationNotActiveError,
  ReservationNotFoundError,
  StockVariantNotFoundError,
} from "./domain/inventory.errors";
import { applyManualMovement, assertEnoughStock, assertStockInvariants, mergeLines } from "./domain/inventory.rules";
import { assertTransition } from "./domain/reservation.state-machine";
import type { MovementInput, StockListQuery, ThresholdInput } from "./inventory.dto";
import type { InventoryRepository, StockTransaction } from "./inventory.repository";
import type { AvailabilityView, MovementView, ReservationView, StockItemView } from "./inventory.types";

const EXPIRY_BATCH = 200;
const MAX_LINES = 50;
const MAX_LINE_QUANTITY = 1_000;

const toReservationView = (r: Reservation): ReservationView => ({ id: r.id, reference: r.reference, variantId: r.variantId, quantity: r.quantity, status: r.status, expiresAt: r.expiresAt.toISOString() });

export interface InventoryOptions {
  logger: Logger;
  now: () => Date;
}

/**
 * Use cases. Rules live in `domain/`; this class orders the steps and owns the transactions.
 * `reserve`, `release`, `convertToSale` and `expireDue` are also the interface the checkout and order modules call.
 */
export class InventoryService {
  constructor(
    private readonly repo: InventoryRepository,
    private readonly options: InventoryOptions,
  ) {}

  /* Reading -------------------------------------------------------------------------------------------- */

  async listStock(query: StockListQuery): Promise<{ items: StockItemView[]; meta: PageMeta }> {
    const { skip, take } = toSkipTake(query);
    const { items, total } = await this.repo.listStock({ q: query.q, productId: query.productId, alert: query.alert }, skip, take);
    return { items, meta: pageMeta(query.page, query.limit, total) };
  }

  async getStock(variantId: string): Promise<StockItemView> {
    const item = await this.repo.getStock(variantId);
    if (!item) throw new StockVariantNotFoundError();
    return item;
  }

  async listMovements(variantId: string, query: { page: number; limit: number }): Promise<{ items: MovementView[]; meta: PageMeta }> {
    if (!(await this.repo.variantExists(variantId))) throw new StockVariantNotFoundError();
    const { skip, take } = toSkipTake(query);
    const { items, total } = await this.repo.listMovements(variantId, skip, take);
    return { items, meta: pageMeta(query.page, query.limit, total) };
  }

  /** For the storefront: only variants that can be bought are answered. */
  availability(variantIds: string[]): Promise<AvailabilityView[]> {
    return this.repo.availability(variantIds);
  }

  /** Exact figures for checkout (the public endpoint caps them). Holds that already expired are not counted as held. */
  async availableQuantities(variantIds: string[]): Promise<Map<string, number>> {
    if (variantIds.length === 0) return new Map();
    await this.expireDue({ variantIds });
    return this.repo.availableQuantities(variantIds);
  }

  /* Manual changes by the team ---------------------------------------------------------------------- */

  async recordMovement(variantId: string, input: MovementInput, actor: StaffMember): Promise<{ item: StockItemView; movementType: string; delta: number }> {
    const delta = await this.repo.inStockLock([variantId], async (tx) => {
      const current = tx.items.get(variantId);
      if (!current) throw new StockVariantNotFoundError();
      const movement = input.type === "adjustment" ? ({ type: "adjustment", newQuantity: input.newQuantity } as const) : ({ type: input.type, quantity: input.quantity } as const);
      const { delta, next } = applyManualMovement(current, movement);
      assertStockInvariants(next);
      await tx.save(variantId, next, { type: input.type, delta, reservedDelta: 0, reason: input.reason, actorId: actor.id });
      return delta;
    });
    this.options.logger.info({ staffId: actor.id, variantId, type: input.type, delta }, "stock movement recorded");
    return { item: await this.getStock(variantId), movementType: input.type, delta };
  }

  async setThreshold(variantId: string, input: ThresholdInput): Promise<StockItemView> {
    await this.repo.inStockLock([variantId], async (tx) => {
      if (!tx.items.has(variantId)) throw new StockVariantNotFoundError();
      await tx.setThreshold(variantId, input.threshold);
    });
    return this.getStock(variantId);
  }

  /* Used by checkout and orders ---------------------------------------------------------------------- */

  /**
   * Holds stock for an order until `expiresAt`. All lines or none: when one variant is short, nothing is reserved and every
   * shortage is reported. Two shoppers can never reserve the same last unit.
   */
  async reserve(input: { reference: string; lines: readonly ReservationLine[]; expiresAt: Date }): Promise<ReservationView[]> {
    const now = this.options.now();
    if (input.expiresAt <= now) throw new ReservationDeadlineError();
    const lines = mergeLines(input.lines);
    if (lines.length === 0 || lines.length > MAX_LINES || lines.some((line) => !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > MAX_LINE_QUANTITY)) {
      throw new ValidationError({ lines: `Entre 1 et ${MAX_LINES} articles, de 1 à ${MAX_LINE_QUANTITY} unités chacun.` });
    }
    const variantIds = lines.map((line) => line.variantId);

    // Do not let stock stay blocked by reservations nobody released: free the expired ones for these variants first.
    await this.expireDue({ variantIds });

    const reservations = await this.repo.inStockLock(variantIds, async (tx) => {
      if (lines.some((line) => !tx.items.has(line.variantId))) throw new StockVariantNotFoundError();
      if (await tx.reservationsExist(input.reference)) throw new ReferenceAlreadyReservedError();
      assertEnoughStock(tx.items, lines);
      const created: Reservation[] = [];
      for (const line of lines) {
        const item = tx.items.get(line.variantId)!;
        const next = { onHand: item.onHand, reserved: item.reserved + line.quantity };
        assertStockInvariants(next);
        const reservation = await tx.createReservation({ reference: input.reference, variantId: line.variantId, quantity: line.quantity, expiresAt: input.expiresAt });
        await tx.save(line.variantId, next, { type: "reservation", delta: 0, reservedDelta: line.quantity, reason: "Réservation", reservationId: reservation.id });
        created.push(reservation);
      }
      return created;
    });
    return reservations.map(toReservationView);
  }

  /** Gives the held stock back (order cancelled or not paid). Does nothing, and says so, when it was already given back. */
  async release(reference: string, reason = "Réservation annulée"): Promise<number> {
    return this.settleActive(reference, "released", reason, { requireActive: false });
  }

  /** The order is paid or handed over: the held units leave the stock for good. Safe to call twice: the second call does nothing. */
  async convertToSale(reference: string): Promise<number> {
    return this.settleActive(reference, "converted", "Vente", { requireActive: true });
  }

  /**
   * Frees the stock of every reservation whose deadline has passed. Idempotent: running it twice, or two runs at the same
   * moment, frees each reservation once. Called by the scheduler and, for the variants concerned, before each new reservation.
   */
  async expireDue(options: { variantIds?: string[] } = {}): Promise<number> {
    let total = 0;
    for (;;) {
      const now = this.options.now();
      const due = await this.repo.findDue(now, EXPIRY_BATCH, options.variantIds);
      if (due.length === 0) break;
      const expired = await this.repo.inStockLock(
        due.map((reservation) => reservation.variantId),
        async (tx) => {
          const locked = await tx.dueReservations(due.map((reservation) => reservation.id), now);
          for (const reservation of locked) await this.giveBack(tx, reservation, "expired", "Réservation expirée", now);
          return locked.length;
        },
      );
      total += expired;
      if (due.length < EXPIRY_BATCH) break;
    }
    if (total > 0) this.options.logger.info({ expired: total }, "stock reservations expired");
    return total;
  }

  /* Internals ------------------------------------------------------------------------------------------ */

  private async settleActive(reference: string, to: "released" | "converted", reason: string, options: { requireActive: boolean }): Promise<number> {
    const { variantIds, statuses } = await this.repo.reservationsOf(reference);
    if (statuses.length === 0) throw new ReservationNotFoundError();
    if (variantIds.length === 0) {
      // Nothing left to settle. Asking again for what already happened is fine; asking for the opposite is not.
      const already = to === "released" ? ["released", "expired"] : ["converted"];
      if (statuses.every((status) => already.includes(status))) return 0;
      throw new ReservationNotActiveError(statuses.find((status) => !already.includes(status))!);
    }
    const now = this.options.now();
    return this.repo.inStockLock(variantIds, async (tx) => {
      const active = await tx.activeReservations(reference);
      // Someone else settled them between our look and our lock.
      if (active.length === 0) return 0;
      if (options.requireActive && active.some((reservation) => reservation.expiresAt <= now)) {
        // An unpaid hold past its deadline may already be re-sold: it must be reserved again.
        throw new ReservationNotActiveError("expired");
      }
      for (const reservation of active) await this.giveBack(tx, reservation, to, reason, now);
      return active.length;
    });
  }

  /** Settles one active reservation: releases its units, or turns them into a sale. */
  private async giveBack(tx: StockTransaction, reservation: Reservation, to: "released" | "expired" | "converted", reason: string, now: Date): Promise<InventoryItem> {
    assertTransition(reservation.status, to);
    const item = tx.items.get(reservation.variantId)!;
    const sale = to === "converted";
    const next = { onHand: item.onHand - (sale ? reservation.quantity : 0), reserved: item.reserved - reservation.quantity };
    assertStockInvariants(next);
    const saved = await tx.save(reservation.variantId, next, {
      type: sale ? "sale" : "release",
      delta: sale ? -reservation.quantity : 0,
      reservedDelta: -reservation.quantity,
      reason,
      reservationId: reservation.id,
    });
    await tx.settle(reservation.id, to, now);
    return saved;
  }
}

