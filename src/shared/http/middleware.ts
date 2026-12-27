import { randomUUID } from "node:crypto";
import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import { z } from "zod";
import { AppError, NotFoundError, ValidationError } from "@/shared/errors";
import type { ErrorBody } from "./response";

z.config(z.locales.fr());

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Output of `validate()`: the parsed, typed and stripped parts of the request. */
      validated: { body?: unknown; query?: unknown; params?: unknown };
    }
  }
}

const REQUEST_ID = /^[\w-]{8,64}$/;

/** One id per request, reused if the caller sent a sane one, returned in `X-Request-Id` and in every log line and error. */
export function requestLogger(logger: Logger): RequestHandler {
  return pinoHttp({
    logger,
    genReqId: (req, res) => {
      const incoming = req.headers["x-request-id"];
      const id = typeof incoming === "string" && REQUEST_ID.test(incoming) ? incoming : randomUUID();
      res.setHeader("X-Request-Id", id);
      return id;
    },
    customLogLevel: (_req, res, error) => (error || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info"),
    serializers: {
      req: (req: { id: string; method: string; url: string; headers: Record<string, unknown> }) => ({
        id: req.id,
        method: req.method,
        url: req.url.split("?")[0],
        headers: { authorization: req.headers.authorization, cookie: req.headers.cookie },
      }),
    },
  });
}

export const notFound: RequestHandler = (req) => {
  throw new NotFoundError(`Route introuvable : ${req.method} ${req.path}`);
};

function zodFields(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    if (!(key in fields)) fields[key] = issue.message;
  }
  return fields;
}

/** Validates body, query and params at the HTTP border. Nothing unparsed reaches a controller. */
export function validate(schemas: { body?: z.ZodType; query?: z.ZodType; params?: z.ZodType }): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const out: Request["validated"] = {};
    const fields: Record<string, string> = {};
    for (const part of ["params", "query", "body"] as const) {
      const schema = schemas[part];
      if (!schema) continue;
      const result = schema.safeParse(req[part]);
      if (result.success) out[part] = result.data;
      else for (const [key, message] of Object.entries(zodFields(result.error))) fields[part === "body" ? key : `${part}.${key}`] = message;
    }
    if (Object.keys(fields).length) throw new ValidationError(fields);
    req.validated = out;
    next();
  };
}

interface BodyParserError {
  type?: string;
  status?: number;
}

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, req, res, next) => {
    if (res.headersSent) return next(error);
    const requestId = String(req.id ?? res.getHeader("X-Request-Id") ?? "unknown");
    let appError: AppError;

    if (error instanceof AppError) appError = error;
    else if (error instanceof z.ZodError) appError = new ValidationError(zodFields(error));
    else if ((error as BodyParserError)?.type === "entity.too.large") appError = new AppError("PAYLOAD_TOO_LARGE", 413, "La requête est trop volumineuse.");
    else if ((error as BodyParserError)?.type === "entity.parse.failed") appError = new ValidationError({ _: "JSON invalide." }, "Le corps de la requête n’est pas un JSON valide.");
    else {
      logger.error({ err: error, requestId }, "Unhandled error");
      appError = new AppError("INTERNAL_ERROR", 500, "Une erreur est survenue. Réessayez dans un instant.");
    }

    const body: ErrorBody = {
      error: {
        code: appError.code,
        message: appError.message,
        ...(appError.details !== undefined ? { details: appError.details } : {}),
        requestId,
      },
    };
    res.status(appError.status).json(body);
  };
}
