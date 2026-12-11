import { describe, it, expect } from "vitest";
import crypto from "crypto";
import express from "express";
import request from "supertest";
import { buildContentSecurityPolicy, inlineScriptHashes, securityHeaders } from "../securityHeaders";

function directives(csp: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const part of csp.split(";").map((p) => p.trim()).filter(Boolean)) {
    const [name, ...values] = part.split(/\s+/);
    out[name] = values;
  }
  return out;
}

const sha = (s: string) => `'sha256-${crypto.createHash("sha256").update(s, "utf8").digest("base64")}'`;

function appWith(opts: Parameters<typeof securityHeaders>[0] = {}) {
  const app = express();
  app.set("trust proxy", 1);
  app.use(securityHeaders(opts));
  app.get("/", (_req, res) => res.send("<!doctype html><p>hi</p>"));
  app.get("/api/x", (_req, res) => res.json({ ok: true }));
  return app;
}

describe("securityHeaders middleware", () => {
  it("sends a Content-Security-Policy on pages and API responses", async () => {
    const app = appWith();
    for (const path of ["/", "/api/x"]) {
      const res = await request(app).get(path);
      expect(res.headers["content-security-policy"]).toBeTruthy();
    }
  });

  it("sends nosniff, a referrer policy, a permissions policy and a popup-friendly COOP", async () => {
    const res = await request(appWith()).get("/");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(res.headers["permissions-policy"]).toContain("camera=()");
    expect(res.headers["permissions-policy"]).toContain("microphone=()");
    expect(res.headers["permissions-policy"]).toContain("geolocation=()");
    // Firebase signInWithPopup needs to talk to its popup window.
    expect(res.headers["cross-origin-opener-policy"]).toBe("same-origin-allow-popups");
  });

  it("hides the X-Powered-By header", async () => {
    const res = await request(appWith()).get("/");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("sends HSTS only over HTTPS", async () => {
    const plain = await request(appWith()).get("/");
    expect(plain.headers["strict-transport-security"]).toBeUndefined();
    const https = await request(appWith()).get("/").set("X-Forwarded-Proto", "https");
    expect(https.headers["strict-transport-security"]).toMatch(/max-age=\d+/);
  });
});

describe("buildContentSecurityPolicy", () => {
  it("locks down plugins, base URI and form targets", () => {
    const d = directives(buildContentSecurityPolicy());
    expect(d["default-src"]).toEqual(["'self'"]);
    expect(d["object-src"]).toEqual(["'none'"]);
    expect(d["base-uri"]).toEqual(["'self'"]);
    expect(d["form-action"]).toEqual(["'self'"]);
  });

  it("allows only the hashed inline scripts in production, never 'unsafe-inline' or 'unsafe-eval'", () => {
    const d = directives(buildContentSecurityPolicy({ scriptHashes: ["'sha256-abc='"] }));
    expect(d["script-src"]).toContain("'self'");
    expect(d["script-src"]).toContain("'sha256-abc='");
    expect(d["script-src"]).not.toContain("'unsafe-inline'");
    expect(d["script-src"]).not.toContain("'unsafe-eval'");
  });

  it("falls back to inline scripts and the HMR websocket in dev mode", () => {
    const d = directives(buildContentSecurityPolicy({ dev: true }));
    expect(d["script-src"]).toContain("'unsafe-inline'");
    expect(d["connect-src"]).toEqual(expect.arrayContaining(["ws:", "wss:"]));
  });

  it("allows the Inter web font from Google Fonts, inline styles and data: fonts", () => {
    const d = directives(buildContentSecurityPolicy());
    expect(d["style-src"]).toEqual(expect.arrayContaining(["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"]));
    expect(d["font-src"]).toEqual(expect.arrayContaining(["'self'", "data:", "https://fonts.gstatic.com"]));
  });

  it("allows inlined images and the html-to-image trade cards (data: and blob:)", () => {
    const d = directives(buildContentSecurityPolicy());
    expect(d["img-src"]).toEqual(expect.arrayContaining(["'self'", "data:", "blob:"]));
    // html-to-image fetches the font CSS and files to embed them in the PNG.
    expect(d["connect-src"]).toEqual(
      expect.arrayContaining(["data:", "blob:", "https://fonts.googleapis.com", "https://fonts.gstatic.com"]),
    );
  });

  it("allows Firebase Auth and Firestore", () => {
    const d = directives(buildContentSecurityPolicy({ firebaseAuthDomain: "demo.firebaseapp.com" }));
    expect(d["connect-src"]).toContain("https://*.googleapis.com");
    expect(d["script-src"]).toContain("https://apis.google.com");
    expect(d["frame-src"]).toContain("https://demo.firebaseapp.com");
  });

  it("limits who may frame the app, with an override", () => {
    expect(directives(buildContentSecurityPolicy())["frame-ancestors"]).toContain("'self'");
    const d = directives(buildContentSecurityPolicy({ frameAncestors: ["'none'"] }));
    expect(d["frame-ancestors"]).toEqual(["'none'"]);
  });
});

describe("inlineScriptHashes", () => {
  it("hashes each inline script body and skips external scripts", () => {
    const a = "console.log(1)";
    const b = "\n  import x from './y';\n";
    const html = `<html><head><script type="module" crossorigin>${a}</script>
      <script src="/ext.js"></script></head><body><script>${b}</script></body></html>`;
    expect(inlineScriptHashes(html)).toEqual([sha(a), sha(b)]);
  });

  it("ignores JSON data blocks", () => {
    expect(inlineScriptHashes('<script type="application/json">{"a":1}</script>')).toEqual([]);
  });
});
