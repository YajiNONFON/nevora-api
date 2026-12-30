import type { ReservationStatus } from "./inventory.entity";
import { ReservationNotActiveError } from "./inventory.errors";

/** A reservation is held until it is released (cancelled), expires (deadline passed) or becomes a sale. Then it is final. */
const transitions: Record<ReservationStatus, readonly ReservationStatus[]> = {
  active: ["released", "expired", "converted"],
  released: [],
  expired: [],
  converted: [],
};

export const canTransition = (from: ReservationStatus, to: ReservationStatus): boolean => transitions[from].includes(to);

export function assertTransition(from: ReservationStatus, to: ReservationStatus): void {
  if (!canTransition(from, to)) throw new ReservationNotActiveError(from);
}
