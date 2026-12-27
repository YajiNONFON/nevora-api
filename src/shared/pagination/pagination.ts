import { z } from "zod";
import { ValidationError } from "@/shared/errors";

export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 20;

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function pageMeta(page: number, limit: number, total: number): PageMeta {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

/** Offset/limit for the database, from validated page parameters. */
export function toSkipTake({ page, limit }: { page: number; limit: number }): { skip: number; take: number } {
  return { skip: (page - 1) * limit, take: limit };
}

export interface Sort<K extends string> {
  field: K;
  direction: "asc" | "desc";
}

/**
 * Parses `?sort=-createdAt` against an explicit allow-list. A field that is not listed is refused,
 * so a client can never sort (or probe) on a column we did not choose to expose.
 */
export function parseSort<K extends string>(raw: unknown, allowed: readonly K[], fallback: Sort<K>): Sort<K> {
  if (raw === undefined || raw === "") return fallback;
  if (typeof raw !== "string") throw new ValidationError({ sort: "Tri invalide." });
  const direction = raw.startsWith("-") ? "desc" : "asc";
  const field = raw.replace(/^[-+]/, "");
  const match = allowed.find((candidate) => candidate === field);
  if (!match) throw new ValidationError({ sort: `Tri non autorisé. Champs possibles : ${allowed.join(", ")}.` });
  return { field: match, direction };
}
