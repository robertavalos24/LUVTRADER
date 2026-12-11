import { describe, it, expect, beforeAll } from "vitest";
import express from "express";
import request from "supertest";
import { SignJWT, generateKeyPair, exportJWK, createLocalJWKSet, type JWTVerifyGetKey } from "jose";
import {
  createIdTokenVerifier,
  makeRequireFirebaseUser,
  rateLimitPerUser,
  sniffImageType,
  type AuthedRequest,
} from "../serverSecurity";

const PROJECT = "test-project";
let privateKey: CryptoKey;
let otherKey: CryptoKey;
let keys: JWTVerifyGetKey;

async function token(opts: { key?: CryptoKey; sub?: string; aud?: string; iss?: string; exp?: string | number } = {}) {
  return new SignJWT({})
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setSubject(opts.sub ?? "user-123")
    .setAudience(opts.aud ?? PROJECT)
    .setIssuer(opts.iss ?? `https://securetoken.google.com/${PROJECT}`)
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? "1h")
    .sign(opts.key ?? privateKey);
}

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  otherKey = (await generateKeyPair("RS256")).privateKey;
  const jwk = await exportJWK(pair.publicKey);
  keys = createLocalJWKSet({ keys: [{ ...jwk, kid: "k1", alg: "RS256", use: "sig" }] });
});

function appWith(limit = { max: 2, windowMs: 60_000 }) {
  const verify = createIdTokenVerifier(keys, PROJECT);
  const app = express();
  app.post("/x", makeRequireFirebaseUser(verify), rateLimitPerUser(limit), (req: AuthedRequest, res) =>
    res.json({ uid: req.firebaseUid }),
  );
  return app;
}

describe("Firebase sign-in check", () => {
  it("rejects requests with no token", async () => {
    const res = await request(appWith()).post("/x");
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/sign in/i);
  });

  it("accepts a valid token and exposes the uid", async () => {
    const res = await request(appWith()).post("/x").set("Authorization", `Bearer ${await token()}`);
    expect(res.status).toBe(200);
    expect(res.body.uid).toBe("user-123");
  });

  it.each([
    ["signed with the wrong key", () => token({ key: otherKey })],
    ["for another project", () => token({ aud: "someone-else" })],
    ["from another issuer", () => token({ iss: "https://evil.example.com" })],
    ["that has expired", () => token({ exp: Math.floor(Date.now() / 1000) - 60 })],
  ])("rejects a token %s", async (_label, make) => {
    const res = await request(appWith()).post("/x").set("Authorization", `Bearer ${await make()}`);
    expect(res.status).toBe(401);
  });

  it("rejects garbage tokens", async () => {
    const res = await request(appWith()).post("/x").set("Authorization", "Bearer not-a-jwt");
    expect(res.status).toBe(401);
  });
});

describe("Per-user rate limit", () => {
  it("allows up to the limit, then returns 429 with Retry-After", async () => {
    const app = appWith({ max: 2, windowMs: 60_000 });
    const t = await token();
    expect((await request(app).post("/x").set("Authorization", `Bearer ${t}`)).status).toBe(200);
    expect((await request(app).post("/x").set("Authorization", `Bearer ${t}`)).status).toBe(200);
    const blocked = await request(app).post("/x").set("Authorization", `Bearer ${t}`);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("counts each user separately", async () => {
    const app = appWith({ max: 1, windowMs: 60_000 });
    const a = await token({ sub: "a" });
    const b = await token({ sub: "b" });
    expect((await request(app).post("/x").set("Authorization", `Bearer ${a}`)).status).toBe(200);
    expect((await request(app).post("/x").set("Authorization", `Bearer ${a}`)).status).toBe(429);
    expect((await request(app).post("/x").set("Authorization", `Bearer ${b}`)).status).toBe(200);
  });
});

describe("Image type sniffing", () => {
  const pad = (b: number[]) => Buffer.concat([Buffer.from(b), Buffer.alloc(16)]);
  it("recognizes PNG, JPEG, WebP and HEIC by their bytes", () => {
    expect(sniffImageType(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffImageType(pad([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageType(Buffer.from("RIFF\0\0\0\0WEBPVP8 ", "binary"))).toBe("image/webp");
    expect(sniffImageType(Buffer.from("\0\0\0\x18ftypheic\0\0\0\0", "binary"))).toBe("image/heic");
  });
  it("rejects files that only pretend to be images", () => {
    expect(sniffImageType(Buffer.from("<html><script>alert(1)</script></html>"))).toBeNull();
    expect(sniffImageType(Buffer.from("%PDF-1.7 fake pdf content"))).toBeNull();
    expect(sniffImageType(Buffer.alloc(4))).toBeNull();
  });
});
