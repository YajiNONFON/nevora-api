import { BusinessRuleError, ConflictError, NotFoundError, ValidationError } from "@/shared/errors";
import type { ProductStatus } from "./catalog.entity";

export class ProductNotFoundError extends NotFoundError {
  constructor() {
    super("Produit introuvable.");
  }
}

export class VariantNotFoundError extends NotFoundError {
  constructor() {
    super("Variante introuvable.");
  }
}

export class CategoryNotFoundError extends NotFoundError {
  constructor() {
    super("Catégorie introuvable.");
  }
}

export class SlugTakenError extends ConflictError {
  constructor() {
    super("Cette adresse (slug) est déjà utilisée. Choisissez-en une autre.");
  }
}

export class SkuTakenError extends ConflictError {
  constructor(skus: string[]) {
    super(`Ce SKU est déjà utilisé : ${skus.join(", ")}.`, { skus });
  }
}

export class DuplicateSkuError extends ValidationError {
  constructor(sku: string) {
    super({ variants: `Le SKU ${sku} apparaît deux fois.` });
  }
}

export class CompareAtPriceError extends ValidationError {
  constructor() {
    super({ compareAtPrice: "Le prix barré doit être supérieur au prix de vente." });
  }
}

export class ImageHostError extends ValidationError {
  constructor(index: number) {
    super({ [`images.${index}.url`]: "Cette adresse d’image n’est pas autorisée. Envoyez la photo depuis la boutique." });
  }
}

export class UploadsNotConfiguredError extends BusinessRuleError {
  constructor() {
    super("L’envoi de photos n’est pas encore configuré (Cloudinary).");
  }
}

export class InvalidTransitionError extends BusinessRuleError {
  constructor(from: ProductStatus, to: ProductStatus) {
    super(`Ce produit ne peut pas passer de « ${from} » à « ${to} ».`, { from, to });
  }
}

export class NotPublishableError extends BusinessRuleError {
  constructor(problems: string[]) {
    super(`Ce produit ne peut pas être en vente : ${problems.join(" ")}`, { problems });
  }
}

export class CategoryHasProductsError extends BusinessRuleError {
  constructor() {
    super("Cette catégorie contient des produits. Déplacez-les d’abord, ou désactivez la catégorie.");
  }
}

export class CategoryHasActiveProductsError extends BusinessRuleError {
  constructor() {
    super("Cette catégorie contient des produits en vente. Archivez-les ou déplacez-les avant de la désactiver.");
  }
}
