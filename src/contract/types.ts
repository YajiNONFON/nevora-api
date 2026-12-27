import type { DeliveryStatus, OrderStatus, PaymentStatus } from "./status";

export type CategorySlug = "visage" | "corps" | "parfums" | "maquillage";

export const categoryNames: Record<CategorySlug, string> = {
  visage: "Soins visage",
  corps: "Soins corps",
  parfums: "Parfums",
  maquillage: "Maquillage",
};

/** The three checkout journeys of the PRD (section 3). */
export type CheckoutMode = "prepaid" | "pickup" | "pay_on_delivery";

export const checkoutModeLabels: Record<CheckoutMode, string> = {
  prepaid: "Paiement avant livraison",
  pickup: "Réserver et récupérer",
  pay_on_delivery: "Paiement à la livraison",
};

export const checkoutModeHelp: Record<CheckoutMode, string> = {
  prepaid: "Le client paie les produits et les frais de livraison avant d’être livré.",
  pickup: "Le client réserve, choisit un point de retrait et vient chercher sa commande. Le paiement est confirmé séparément.",
  pay_on_delivery: "Le client paie d’avance les frais de livraison. Le prix des produits est encaissé à la remise, après vérification des fonds.",
};

export type PaymentMethod = "mtn_momo" | "moov_money" | "cash";

export const paymentMethodLabels: Record<PaymentMethod, string> = {
  mtn_momo: "MTN MoMo",
  moov_money: "Moov Money",
  cash: "Espèces",
};

export type ProductBadge = "bestseller" | "new" | "promo" | "preorder";

export const productBadgeLabels: Record<ProductBadge, string> = {
  bestseller: "Best-seller",
  new: "Nouveau",
  promo: "Promo",
  preorder: "Précommande",
};

/**
 * One product, as seen by both the storefront and the back-office.
 * Storefront fields: slug, descriptor, description, images, price, compareAtPrice, badges, active.
 * Private fields (never sent to the storefront by the API): cost, stock, threshold, sold.
 */
export interface Product {
  id: string;
  /** URL part on the storefront, unique, lowercase, no accents. */
  slug: string;
  name: string;
  /** Short line under the name, e.g. "Sérum éclat 30 ml". */
  descriptor: string;
  description: string;
  /** Image addresses, first one is the cover. The API will store uploaded files and return their address. */
  images: string[];
  category: CategorySlug;
  /** Current selling price, integer XOF. */
  price: number;
  /** Price before a discount, integer XOF. Shown crossed out when higher than the price. */
  compareAtPrice?: number;
  badges: ProductBadge[];
  /** Average landed unit cost (purchase price plus transport and customs), recalculated at each supply. Private. */
  cost: number;
  stock: number;
  threshold: number;
  /** Units sold over the last 30 days. */
  sold: number;
  /** Visible and purchasable on the storefront. */
  active: boolean;
  /** Creation day, YYYY-MM-DD. Drives the "new arrivals" ordering on the storefront. */
  createdAt: string;
}

/** A purchase from a supplier. The landed unit cost includes the extra costs shared over the quantity. */
export interface Supply {
  id: string;
  date: string;
  productId: string;
  quantity: number;
  /** Supplier price per unit, integer XOF. */
  unitPrice: number;
  /** Transport, customs and other costs for the whole line, integer XOF. */
  extraCost: number;
  supplier: string;
}

export type ExpenseCategory = "transport" | "packaging" | "marketing" | "rent" | "salaries" | "fees" | "other";

export const expenseCategoryLabels: Record<ExpenseCategory, string> = {
  transport: "Transport et livraison",
  packaging: "Emballage",
  marketing: "Publicité et marketing",
  rent: "Loyer et charges",
  salaries: "Salaires et commissions",
  fees: "Frais de paiement",
  other: "Autres dépenses",
};

export interface Expense {
  id: string;
  /** Day, YYYY-MM-DD. */
  date: string;
  category: ExpenseCategory;
  label: string;
  amount: number;
}

/** When a pickup is paid. The customer chooses among the options the merchant allows. */
export type PickupPayment = "online" | "at_pickup";

export const pickupPaymentLabels: Record<PickupPayment, string> = {
  online: "Payer maintenant (avant le retrait)",
  at_pickup: "Payer au retrait",
};

export interface Customer {
  id: string;
  name: string;
  phone: string;
  city: string;
}

export interface Zone {
  id: string;
  name: string;
  fee: number;
  delay: string;
  active: boolean;
  /** Whether "pay on delivery" may be chosen for this zone. */
  payOnDelivery: boolean;
}

export interface PickupPoint {
  id: string;
  name: string;
  address: string;
  hours: string;
  /** Whether the customer may pick a time slot at this point. */
  slots: boolean;
  active: boolean;
}

export interface Courier {
  id: string;
  name: string;
  phone: string;
  active: boolean;
}

export interface OrderLine {
  productId: string;
  quantity: number;
  unitPrice: number;
}

export interface Order {
  ref: string;
  /** Local time, Africa/Porto-Novo, format YYYY-MM-DDTHH:mm. */
  createdAt: string;
  customerId: string;
  lines: OrderLine[];
  checkoutMode: CheckoutMode;
  /** Zone id for deliveries, pickup point id for a pickup. */
  placeId: string;
  /** Name of the zone or pickup point when the order was placed (kept even if it is renamed later). */
  placeLabel: string;
  /** Frozen at order time, like prices. */
  deliveryFee: number;
  /** Pickup only: when the customer pays. */
  pickupPayment?: PickupPayment;
  /** Pickup paid at the desk only: amount to pay in advance to keep the reservation (0 = none). Frozen like prices. */
  deposit: number;
  address: string;
  note?: string;
  status: OrderStatus;
  payment: { method: PaymentMethod; status: PaymentStatus; paidAmount: number; senderNumber?: string; reference?: string };
  delivery: DeliveryStatus;
  courierId?: string;
  /** Every status change, newest first. The API keeps the author too (audit log). */
  history: HistoryEntry[];
}

export interface HistoryEntry {
  at: string;
  text: string;
}

export interface Promotion {
  code: string;
  label: string;
  type: "percent" | "fixed" | "free_delivery";
  value: number;
  minOrder: number;
  endsAt: string;
  uses: number;
  maxUses: number | null;
  status: "active" | "scheduled" | "ended";
}

export const promotionStatusLabels = { active: "Active", scheduled: "Programmée", ended: "Terminée" } as const;

export interface StockMovement {
  id: string;
  date: string;
  productId: string;
  delta: number;
  reason: string;
}

export interface PaymentAccount {
  /** Number to send the money to, as displayed. */
  number: string;
  /** Name of the account holder, shown so the customer can check it. */
  holder: string;
}

export interface ShopSettings {
  checkoutModes: Record<CheckoutMode, boolean>;
  pickup: {
    /** How long a reservation is kept before it expires and the stock is released. */
    reservationHours: number;
    payOnline: boolean;
    payAtPickup: boolean;
    /** Share of the total to pay in advance when the customer pays at pickup, 0 to 90. */
    depositPercent: number;
  };
  /** Margin the merchant wants on selling price, in percent. Used to suggest a minimum price. */
  targetMargin: number;
  /** Exception allowed by the PRD: confirm a pay-on-delivery order before its delivery fee is received. */
  confirmWithoutFee: boolean;
  paymentMethods: Record<PaymentMethod, boolean>;
  /** Mobile Money accounts that customers pay to (shown on the storefront after an order). */
  paymentAccounts: Record<"mtn_momo" | "moov_money", PaymentAccount>;
  zones: Zone[];
  pickupPoints: PickupPoint[];
  couriers: Courier[];
}

export interface ShopState {
  products: Product[];
  customers: Customer[];
  orders: Order[];
  promotions: Promotion[];
  movements: StockMovement[];
  supplies: Supply[];
  expenses: Expense[];
  settings: ShopSettings;
}
