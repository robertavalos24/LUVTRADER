import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";

/**
 * Browser security headers for every response.
 *
 * The production build is a single HTML file (vite-plugin-singlefile) with the
 * whole app inlined as one <script type="module">, so the CSP allows that script
 * by its SHA-256 hash instead of 'unsafe-inline'. In dev, Vite injects its own
 * inline scripts and an HMR websocket, so the dev policy is looser.
 */

export interface CspOptions {
  /** 'sha256-…' sources for the inline scripts in the served index.html. */
  scriptHashes?: string[];
  /** Vite dev server: allow inline scripts and the HMR websocket. */
  dev?: boolean;
  /** Firebase authDomain, which hosts the sign-in iframe. */
  firebaseAuthDomain?: string;
  /** Sources allowed to embed the app in a frame. */
  frameAncestors?: string[];
}

// Google AI Studio shows the app inside an iframe.
export const DEFAULT_FRAME_ANCESTORS = ["'self'", "https://aistudio.google.com", "https://ai.studio"];

export function buildContentSecurityPolicy(opts: CspOptions = {}): string {
  const inlineScripts = opts.dev ? ["'unsafe-inline'"] : (opts.scriptHashes ?? []);
  const authFrame = opts.firebaseAuthDomain ? [`https://${opts.firebaseAuthDomain}`] : [];

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // apis.google.com: gapi loader used by Firebase signInWithPopup.
    "script-src": ["'self'", ...inlineScripts, "https://apis.google.com"],
    // Inline styles come from the single-file build, React style props and motion.
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    "font-src": ["'self'", "data:", "https://fonts.gstatic.com"],
    // data:/blob: for the inlined hero images, three.js textures and html-to-image;
    // https: for Google profile photos.
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "connect-src": [
      "'self'",
      // Firestore, Firebase Auth (identitytoolkit / securetoken) and friends.
      "https://*.googleapis.com",
      "https://*.firebaseio.com",
      "wss://*.firebaseio.com",
      // html-to-image fetches fonts and data/blob URLs to embed them in trade card PNGs.
      "https://fonts.googleapis.com",
      "https://fonts.gstatic.com",
      "data:",
      "blob:",
      ...(opts.dev ? ["ws:", "wss:"] : []),
    ],
    "frame-src": ["'self'", ...authFrame, "https://accounts.google.com", "https://apis.google.com"],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": opts.frameAncestors ?? DEFAULT_FRAME_ANCESTORS,
  };

  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

/** CSP hash sources for every inline executable <script> in an HTML document. */
export function inlineScriptHashes(html: string): string[] {
  const hashes: string[] = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const attrs = m[1];
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase();
    if (type && !["module", "text/javascript", "application/javascript"].includes(type)) continue;
    hashes.push(`'sha256-${crypto.createHash("sha256").update(m[2], "utf8").digest("base64")}'`);
  }
  return hashes;
}

export function securityHeaders(opts: CspOptions = {}) {
  const csp = buildContentSecurityPolicy(opts);
  return (req: Request, res: Response, next: NextFunction) => {
    res.removeHeader("X-Powered-By");
    res.setHeader("Content-Security-Policy", csp);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
    // same-origin would break the Firebase sign-in popup.
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    if (req.secure) {
      res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
    }
    next();
  };
}
