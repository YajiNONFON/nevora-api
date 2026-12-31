import type { Logger } from "pino";
import type { CatalogService } from "@/modules/catalog/catalog.service";
import type { InventoryService } from "@/modules/inventory/inventory.service";

export interface CartCheckoutDeps {
  catalog: Pick<CatalogService, "purchasableVariants">;
  inventory: Pick<InventoryService, "availableQuantities">;
  logger: Logger;
}

export interface CartLineView {
  variantId: string;
  quantity: number;
  productId: string | null;
  slug: string | null;
  name: string | null;
  variantLabel: string | null;
  sku: string | null;
  imageUrl: string | null;
  unitPrice: number | null;
  compareAtPrice: number | null;
  lineTotal: number;
  issues: { code: string; message: string; available?: number; unitPrice?: number }[];
}

export interface CartQuoteView {
  lines: CartLineView[];
  totals: { itemCount: number; subtotal: number; total: number };
  orderable: boolean;
}
