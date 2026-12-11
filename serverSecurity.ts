import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import firebaseConfig from "./firebase-applet-config.json";

/**
 * Server-side guards for the Gemini-backed schedule image reader.
 *
 * - requireFirebaseUser: only signed-in app users (valid Firebase ID token)
 *   may call the endpoint, so strangers can't spend the Gemini quota.
 * - rateLimitPerUser: caps how many images one account can send per window.
 * - isSupportedImage: accepts only real PNG / JPEG / WebP / HEIC files,
 *   checked by their bytes, not just the name the browser sends.
 */

const PROJECT_ID = firebaseConfig.projectId;

// Google's public keys for Firebase Auth ID tokens (cached and rotated by jose).
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"),
);

export interface AuthedRequest extends Request {
  firebaseUid?: string;
}

/**
 * Builds a verifier for Firebase ID tokens: checks signature, issuer,
 * audience, expiry and subject. Returns the user's uid.
 */
export function createIdTokenVerifier(keys: JWTVerifyGetKey = FIREBASE_JWKS, projectId: string = PROJECT_ID) {
  return async (token: string): Promise<string> => {
    const { payload } = await jwtVerify(token, keys, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ["RS256"],
    });
    if (typeof payload.sub !== "string" || payload.sub.length === 0 || payload.sub.length > 128) {
      throw new Error("Token has no valid subject");
    }
    return payload.sub;
  };
}

/** Express middleware: rejects requests without a valid Firebase ID token. */
export function makeRequireFirebaseUser(verify: (token: string) => Promise<string>) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization || "";
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return res.status(401).json({ error: "Please sign in to read schedule images." });
    }
    try {
      req.firebaseUid = await verify(match[1].trim());
      return next();
    } catch {
      return res.status(401).json({ error: "Your sign-in has expired. Please sign in again and retry." });
    }
  };
}

export const requireFirebaseUser = makeRequireFirebaseUser(createIdTokenVerifier());

/**
 * Simple in-memory sliding-window limiter, keyed by user id.
 * Each server instance keeps its own counts, so with several instances the
 * real cap is a small multiple of `max`; that still stops bulk abuse.
 */
export function rateLimitPerUser({ max, windowMs }: { max: number; windowMs: number }) {
  const hits = new Map<string, number[]>();
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const key = req.firebaseUid || req.ip || "anonymous";
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - recent[0])) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      hits.set(key, recent);
      return res.status(429).json({
        error: `Too many schedule images. Please wait about ${Math.ceil(retryAfterSec / 60)} minute(s) and try again.`,
      });
    }
    recent.push(now);
    hits.set(key, recent);
    // Keep the map from growing without bound.
    if (hits.size > 5000) {
      for (const [k, v] of hits) {
        if (!v.some((t) => now - t < windowMs)) hits.delete(k);
      }
    }
    return next();
  };
}

export const SUPPORTED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/heic", "image/heif"] as const;

/** Detects the real image type from the file's first bytes. */
export function sniffImageType(buf: Buffer): (typeof SUPPORTED_IMAGE_TYPES)[number] | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (buf.toString("ascii", 4, 8) === "ftyp") {
    const brand = buf.toString("ascii", 8, 12);
    if (["heic", "heix", "hevc", "hevx", "heim", "heis"].includes(brand)) return "image/heic";
    if (["mif1", "msf1"].includes(brand)) return "image/heif";
  }
  return null;
}
