/**
 * Pure rules shared by the storefront, the back-office and the API.
 * Never edit the copy in one repository only (see README.md).
 */
import type { CheckoutMode, Order, PickupPayment } from "./types";

/** Keeps digits and a leading plus: "+229 01 97 00 00 01" becomes "+2290197000001". */
export function normalizePhone(text: string): string {
  const trimmed = text.trim();
  const digits = trimmed.replace(/\D/g, "");
  return trimmed.startsWith("+") ? `+${digits}` : digits;
}

/** 8 to 15 digits, optional leading "+". */
export function isPhone(text: string): boolean {
  const digits = normalizePhone(text).replace("+", "");
  return /^\d{8,15}$/.test(digits);
}

/** Amount to pay in advance to keep a pickup reservation paid at the desk. 0 when no deposit is asked. */
export function depositAmount(total: number, percent: number): number {
  if (percent <= 0 || total <= 0) return 0;
  const raw = Math.round((total * percent) / 100 / 50) * 50;
  return Math.min(Math.max(raw, 50), total);
}

export interface Quote {
  subtotal: number;
  deliveryFee: number;
  total: number;
  /** Pickup paid at the desk only. */
  deposit: number;
  /** To pay now to place the order. */
  dueNow: number;
  /** To pay later (at handover or at the desk). */
  dueLater: number;
}

/** What the customer owes and when, for each journey. The API recomputes it and is the only authority. */
export function quoteOrder(input: {
  subtotal: number;
  mode: CheckoutMode;
  deliveryFee: number;
  pickupPayment?: PickupPayment;
  depositPercent: number;
}): Quote {
  const deliveryFee = input.mode === "pickup" ? 0 : input.deliveryFee;
  const total = input.subtotal + deliveryFee;
  const deposit = input.mode === "pickup" && input.pickupPayment === "at_pickup" ? depositAmount(total, input.depositPercent) : 0;
  let dueNow = total;
  if (input.mode === "pay_on_delivery") dueNow = deliveryFee;
  else if (input.mode === "pickup" && input.pickupPayment === "at_pickup") dueNow = deposit;
  return { subtotal: input.subtotal, deliveryFee, total, deposit, dueNow, dueLater: total - dueNow };
}

function parseLocal(iso: string): number {
  const [date = "", time = "00:00"] = iso.split("T");
  return Date.parse(`${date}T${time}:00Z`);
}

/** End of a pickup reservation, same local format as the order date (YYYY-MM-DDTHH:mm). */
export function reservationDeadline(createdAt: string, hours: number): string {
  return new Date(parseLocal(createdAt) + hours * 3_600_000).toISOString().slice(0, 16);
}

/** A pickup that was not collected in time: the merchant cancels it so the stock goes back on sale. */
export function isReservationExpired(order: Pick<Order, "checkoutMode" | "createdAt" | "status" | "delivery">, hours: number, now: string): boolean {
  if (order.checkoutMode !== "pickup") return false;
  if (order.status === "completed" || order.status === "cancelled" || order.status === "rejected" || order.delivery === "delivered") return false;
  return parseLocal(now) > parseLocal(reservationDeadline(order.createdAt, hours));
}
