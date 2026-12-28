import { describe, expect, it } from "vitest";
import { variantPrice } from "../domain/catalog.entity";
import { CompareAtPriceError, DuplicateSkuError, ImageHostError, InvalidTransitionError, NotPublishableError } from "../domain/catalog.errors";
import { assertImageSources, assertPricing, assertPublishable, assertSkusDistinct, nextFreeSlug, publishProblems, slugify } from "../domain/catalog.rules";
import { assertTransition, canTransition, nextStatuses } from "../domain/product.state-machine";
import { createProductBody, createVariantBody, publicProductSchema, updateProductBody } from "../catalog.dto";
import { toPublicProductView, toStaffProductView } from "../catalog.mappers";
import { CloudinarySigner, signCloudinaryParams } from "../catalog.uploads";
import { CLOUD_NAME, image, sampleProduct } from "./catalog.fixtures";

describe("slugs", () => {
  it("removes accents and symbols", () => {
    expect(slugify("Sérum éclat 30 ml")).toBe("serum-eclat-30-ml");
    expect(slugify("  Crème  « Hydra+ » ")).toBe("creme-hydra");
    expect(slugify("Cœur d’Afrique")).toBe("coeur-d-afrique");
    expect(slugify("!!!")).toBe("");
  });

  it("picks the first free slug", () => {
    expect(nextFreeSlug("serum", new Set())).toBe("serum");
    expect(nextFreeSlug("serum", new Set(["serum"]))).toBe("serum-2");
    expect(nextFreeSlug("serum", new Set(["serum", "serum-2", "serum-3"]))).toBe("serum-4");
    expect(nextFreeSlug("", new Set())).toBe("produit");
  });

  it("never ends with a hyphen after cutting a long name", () => {
    expect(slugify(`${"a".repeat(79)} b`)).toBe("a".repeat(79));
  });
});

describe("pricing", () => {
  it("needs a crossed-out price above the selling price", () => {
    expect(() => assertPricing(10_000, null)).not.toThrow();
    expect(() => assertPricing(10_000, 12_000)).not.toThrow();
    expect(() => assertPricing(10_000, 10_000)).toThrow(CompareAtPriceError);
    expect(() => assertPricing(10_000, 9_000)).toThrow(CompareAtPriceError);
  });

  it("charges a variant its own price, or the product's", () => {
    expect(variantPrice({ price: 12_000 }, { price: null })).toBe(12_000);
    expect(variantPrice({ price: 12_000 }, { price: 20_000 })).toBe(20_000);
  });
});

describe("skus", () => {
  it("refuses the same SKU twice in one request", () => {
    expect(() => assertSkusDistinct(["A-1", "B-1"])).not.toThrow();
    expect(() => assertSkusDistinct(["A-1", "A-1"])).toThrow(DuplicateSkuError);
  });
});

describe("image sources", () => {
  const sources = { cloudName: CLOUD_NAME, extraHosts: ["cdn.example.com"] };

  it("accepts the shop's own Cloudinary cloud and listed CDNs only", () => {
    expect(() => assertImageSources([image().url, "https://cdn.example.com/a.png"], sources)).not.toThrow();
    expect(() => assertImageSources(["https://evil.example.org/a.png"], sources)).toThrow(ImageHostError);
  });

  it("refuses someone else's Cloudinary account", () => {
    expect(() => assertImageSources(["https://res.cloudinary.com/other-shop/image/upload/a.jpg"], sources)).toThrow(ImageHostError);
    expect(() => assertImageSources([`https://res.cloudinary.com/${CLOUD_NAME}-evil/image/upload/a.jpg`], sources)).toThrow(ImageHostError);
  });

  it("is not fooled by look-alike addresses", () => {
    for (const url of [
      `https://res.cloudinary.com.evil.org/${CLOUD_NAME}/a.png`,
      `https://evil.org/res.cloudinary.com/${CLOUD_NAME}/a.png`,
      `https://res.cloudinary.com@evil.org/${CLOUD_NAME}/a.png`,
      `https://user:pass@res.cloudinary.com/${CLOUD_NAME}/a.png`,
      `http://res.cloudinary.com/${CLOUD_NAME}/a.png`,
      "not a url",
    ]) {
      expect(() => assertImageSources([url], sources), url).toThrow(ImageHostError);
    }
  });

  it("allows any https address when nothing is configured (tests only)", () => {
    expect(() => assertImageSources(["https://anything.test/a.png"], { extraHosts: [] })).not.toThrow();
  });
});

describe("Cloudinary upload signature", () => {
  it("matches the example in Cloudinary's documentation", () => {
    const signature = signCloudinaryParams({ eager: "w_400,h_300,c_pad|w_260,h_200,c_crop", public_id: "sample_image", timestamp: 1315060510 }, "abcd");
    expect(signature).toBe("bfd09f95f331f558cbd1320e67aa8d488770583e");
  });

  it("signs our folder, formats and the time, and never returns the secret", () => {
    const signer = new CloudinarySigner({ cloudName: CLOUD_NAME, apiKey: "123456789012345", apiSecret: "very-secret-value" }, () => new Date("2026-12-28T10:00:00Z"));
    const result = signer.sign();
    expect(result).toMatchObject({ cloudName: CLOUD_NAME, apiKey: "123456789012345", timestamp: 1_798_452_000, folder: "nevora/products", allowedFormats: "jpg,jpeg,png,webp" });
    expect(result.uploadUrl).toBe(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`);
    expect(result.signature).toBe(signCloudinaryParams({ allowed_formats: "jpg,jpeg,png,webp", folder: "nevora/products", timestamp: 1_798_452_000 }, "very-secret-value"));
    expect(JSON.stringify(result)).not.toContain("very-secret-value");
  });
});

describe("publication rules", () => {
  it("needs a photo, an active variant and an active category", () => {
    expect(publishProblems(sampleProduct())).toEqual([]);
    expect(publishProblems(sampleProduct({ images: [] }))).toHaveLength(1);
    const noVariant = sampleProduct();
    noVariant.variants[0]!.active = false;
    expect(publishProblems(noVariant)).toHaveLength(1);
    expect(publishProblems(sampleProduct({ category: { ...sampleProduct().category, active: false } }))).toHaveLength(1);
    expect(publishProblems(sampleProduct({ images: [], category: { ...sampleProduct().category, active: false } }))).toHaveLength(2);
    expect(() => assertPublishable(sampleProduct({ images: [] }))).toThrow(NotPublishableError);
  });
});

describe("product state machine", () => {
  it("allows exactly the documented moves", () => {
    const allowed = [
      ["draft", "active"],
      ["draft", "archived"],
      ["active", "draft"],
      ["active", "archived"],
      ["archived", "draft"],
    ];
    for (const from of ["draft", "active", "archived"] as const) {
      for (const to of ["draft", "active", "archived"] as const) {
        expect(canTransition(from, to), `${from} → ${to}`).toBe(allowed.some(([a, b]) => a === from && b === to));
      }
    }
  });

  it("never lets an archived product go straight back on sale, nor stay where it is", () => {
    expect(() => assertTransition("archived", "active")).toThrow(InvalidTransitionError);
    expect(() => assertTransition("active", "active")).toThrow(InvalidTransitionError);
    expect(nextStatuses("archived")).toEqual(["draft"]);
  });
});

describe("views", () => {
  const product = sampleProduct({ status: "active", publishedAt: new Date("2026-12-28T09:00:00Z"), badges: ["new"] });
  product.variants.push({ id: "00000000-0000-4000-8000-0000000000b2", sku: "SER-002", label: "50 ml", price: 18_000, position: 1, active: true }, { id: "00000000-0000-4000-8000-0000000000b3", sku: "SER-003", label: "Retiré", price: null, position: 2, active: false });

  it("shows the storefront no cost, SKU, status or inactive variant", () => {
    const view = toPublicProductView(product);
    expect(publicProductSchema.strict().parse(view)).toEqual(view);
    const text = JSON.stringify(view);
    for (const secret of ["6000", "SER-00", "cost", "status", "draft", "Retiré"]) expect(text).not.toContain(secret);
    expect(view.variants).toEqual([
      { id: "00000000-0000-4000-8000-0000000000b1", label: "Standard", price: 12_000 },
      { id: "00000000-0000-4000-8000-0000000000b2", label: "50 ml", price: 18_000 },
    ]);
  });

  it("gives the team everything, with the price each variant really charges and the moves still possible", () => {
    const view = toStaffProductView(product);
    expect(view.cost).toBe(6_000);
    expect(view.variants.map((v) => v.effectivePrice)).toEqual([12_000, 18_000, 12_000]);
    expect(view.nextStatuses).toEqual(["draft", "archived"]);
  });
});

describe("input schemas", () => {
  const base = { name: "Sérum", categoryId: "00000000-0000-4000-8000-0000000000c1", price: 12_000, variants: [{ sku: " ser-001 " }] };

  it("normalises the SKU and fills defaults", () => {
    const parsed = createProductBody.parse(base);
    expect(parsed.variants).toEqual([{ sku: "SER-001", label: "Standard", price: null }]);
    expect(parsed).toMatchObject({ badges: [], images: [], cost: 0, compareAtPrice: null });
  });

  it("refuses non-integer or non-positive amounts, unknown fields, duplicated badges and missing variants", () => {
    expect(createProductBody.safeParse({ ...base, price: 12_000.5 }).success).toBe(false);
    expect(createProductBody.safeParse({ ...base, price: 0 }).success).toBe(false);
    expect(createProductBody.safeParse({ ...base, cost: -1 }).success).toBe(false);
    expect(createProductBody.safeParse({ ...base, status: "active" }).success).toBe(false);
    expect(createProductBody.safeParse({ ...base, badges: ["new", "new"] }).success).toBe(false);
    expect(createProductBody.safeParse({ ...base, badges: ["hot"] }).success).toBe(false);
    expect(createProductBody.safeParse({ ...base, variants: [] }).success).toBe(false);
    expect(createProductBody.safeParse({ ...base, variants: [{ sku: "x" }] }).success).toBe(false);
    expect(createProductBody.safeParse({ ...base, images: [{ url: "http://insecure.test/a.jpg" }] }).success).toBe(false);
    expect(createProductBody.safeParse({ ...base, images: Array.from({ length: 9 }, () => image()) }).success).toBe(false);
  });

  it("does not let a product edit change status, variants or SKU", () => {
    expect(updateProductBody.safeParse({ status: "active" }).success).toBe(false);
    expect(updateProductBody.safeParse({ variants: [] }).success).toBe(false);
    expect(updateProductBody.safeParse({}).success).toBe(false);
    expect(updateProductBody.safeParse({ compareAtPrice: null }).success).toBe(true);
    expect(createVariantBody.parse({ sku: "a-1" }).sku).toBe("A-1");
  });
});
