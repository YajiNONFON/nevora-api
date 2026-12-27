export type OrderStatus = "pending" | "confirmed" | "preparing" | "ready" | "completed" | "cancelled" | "rejected";
export type PaymentStatus = "unpaid" | "pending" | "partially_paid" | "paid" | "failed" | "refunded" | "requires_review";
export type DeliveryStatus = "pending" | "assigned" | "in_transit" | "delivered" | "failed" | "returned";

export const orderStatusLabels: Record<OrderStatus, string> = {
  pending: "Nouvelle",
  confirmed: "Confirmée",
  preparing: "En préparation",
  ready: "Prête",
  completed: "Terminée",
  cancelled: "Annulée",
  rejected: "Refusée",
};

export const paymentStatusLabels: Record<PaymentStatus, string> = {
  unpaid: "Non payé",
  pending: "En attente",
  partially_paid: "Partiel",
  paid: "Payé",
  failed: "Échoué",
  refunded: "Remboursé",
  requires_review: "À vérifier",
};

export const deliveryStatusLabels: Record<DeliveryStatus, string> = {
  pending: "À planifier",
  assigned: "Affectée",
  in_transit: "En cours",
  delivered: "Livrée",
  failed: "Échec",
  returned: "Retournée",
};
