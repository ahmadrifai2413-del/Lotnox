import { readFileSync } from "node:fs";
import type { FastifyInstance } from "fastify";
export function docs(app: FastifyInstance) {
  app.get("/docs", async (_, res) =>
    res
      .type("text/html")
      .header(
        "Content-Security-Policy",
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
      )
      .send(
        '<!doctype html><html lang="en"><meta charset="utf-8"><title>Lotnox API</title><link rel="stylesheet" href="/docs/swagger-ui.css"><div id="swagger-ui"></div><script src="/docs/swagger-ui-bundle.js"></script><script src="/docs/init.js"></script></html>',
      ),
  );
  for (const asset of ["swagger-ui.css", "swagger-ui-bundle.js"])
    app.get("/docs/" + asset, async (_, res) =>
      res
        .type(asset.endsWith(".css") ? "text/css" : "text/javascript")
        .send(readFileSync(require.resolve("swagger-ui-dist/" + asset))),
    );
  app.get("/docs/init.js", async (_, res) =>
    res
      .type("text/javascript")
      .send(
        'SwaggerUIBundle({url:"/openapi.json",dom_id:"#swagger-ui",validatorUrl:null,supportedSubmitMethods:[]})',
      ),
  );
}
