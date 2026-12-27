import type { PageMeta } from "@/shared/pagination/pagination";

/** Success envelope. `meta` is only present on paginated lists. */
export interface Success<T> {
  data: T;
  meta?: PageMeta;
}

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId: string;
  };
}

export const ok = <T>(data: T, meta?: PageMeta): Success<T> => (meta ? { data, meta } : { data });
