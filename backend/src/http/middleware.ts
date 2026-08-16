import type { NextFunction, Request, RequestHandler, Response } from "express";
import { env } from "@/lib/env";

/**
 * Shared-service-token auth. The Vercel frontend never exposes this token to
 * the browser — it calls the backend from React Server Components and from a
 * session-gated proxy route, attaching the header server-side both times.
 *
 * An unset INTERNAL_API_TOKEN leaves the API open. That's deliberate for
 * local `pnpm dev` (no config to fill in before the pipeline runs), and
 * server.ts logs a loud warning at startup so it can't slip into production
 * unnoticed.
 */
export function requireServiceToken(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const expected = env.INTERNAL_API_TOKEN;
  if (!expected) return next();

  if (req.get("authorization") === `Bearer ${expected}`) return next();

  res.status(401).json({ error: "unauthorized" });
}

/**
 * Wraps an async handler so a rejected promise reaches the error middleware
 * instead of hanging the request (Express 4 doesn't await handlers).
 */
export function asyncRoute(
  handler: (req: Request, res: Response) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    handler(req, res).catch(next);
  };
}

/** Last-resort handler: anything a module didn't convert to `{ ok: false }`. */
export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  console.error(`[http] Unhandled error on ${req.method} ${req.originalUrl}:`, error);
  if (res.headersSent) return;
  res.status(500).json({
    ok: false,
    error: error instanceof Error ? error.message : String(error),
  });
}
