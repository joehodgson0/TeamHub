import type { Express, Request, Response } from "express";
import { publicBrandHttpResult } from "@shared/brand";

/**
 * Public brand profile. Deliberately does not import storage or read club records.
 * Host, Origin, and X-Brand select presentation copy only.
 */
export function registerBrandRoutes(app: Express) {
  app.get("/api/public/brand", (req: Request, res: Response) => {
    const result = publicBrandHttpResult({
      host: req.get("host"),
      origin: req.get("origin"),
      brandHeader: req.get("x-brand"),
      query: req.query,
    });
    res.status(result.status).json(result.body);
  });
}
