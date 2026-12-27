import { describe, expect, it } from "vitest";
import { ValidationError } from "@/shared/errors";
import { pageMeta, pageQuerySchema, parseSort, toSkipTake } from "./pagination";

describe("pagination", () => {
  it("defaults to the first page of 20", () => {
    expect(pageQuerySchema.parse({})).toEqual({ page: 1, limit: 20 });
  });

  it("coerces query strings and caps the page size", () => {
    expect(pageQuerySchema.parse({ page: "3", limit: "50" })).toEqual({ page: 3, limit: 50 });
    expect(pageQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(pageQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(pageQuerySchema.safeParse({ page: "1.5" }).success).toBe(false);
  });

  it("computes meta and database offsets", () => {
    expect(pageMeta(2, 20, 45)).toEqual({ page: 2, limit: 20, total: 45, totalPages: 3 });
    expect(pageMeta(1, 20, 0).totalPages).toBe(1);
    expect(toSkipTake({ page: 3, limit: 20 })).toEqual({ skip: 40, take: 20 });
  });
});

describe("parseSort", () => {
  const allowed = ["createdAt", "total"] as const;
  const fallback = { field: "createdAt", direction: "desc" } as const;

  it("uses the fallback when nothing is asked", () => {
    expect(parseSort(undefined, allowed, fallback)).toEqual(fallback);
  });

  it("reads direction from a leading minus", () => {
    expect(parseSort("-total", allowed, fallback)).toEqual({ field: "total", direction: "desc" });
    expect(parseSort("total", allowed, fallback)).toEqual({ field: "total", direction: "asc" });
  });

  it("refuses fields that are not allow-listed", () => {
    expect(() => parseSort("passwordHash", allowed, fallback)).toThrow(ValidationError);
    expect(() => parseSort(["total"], allowed, fallback)).toThrow(ValidationError);
  });
});
