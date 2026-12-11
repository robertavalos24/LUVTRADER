import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import * as xlsx from "xlsx";

// Guards against reinstalling dependency versions with known advisories.
// Minimums are the first releases that fix the advisories npm audit reported in Dec 2026.
const require = createRequire(import.meta.url);

function installed(pkg: string): string {
  return require(`${pkg}/package.json`).version;
}

function atLeast(version: string, min: string): boolean {
  const a = version.split(/[.-]/).slice(0, 3).map(Number);
  const b = min.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return true;
}

describe("dependency versions", () => {
  it("multer is past the <=2.4.0 advisories", () => {
    expect(atLeast(installed("multer"), "2.4.1")).toBe(true);
  });

  it("body-parser is past the <=1.20.8 advisories", () => {
    expect(atLeast(installed("body-parser"), "1.20.9")).toBe(true);
  });

  it("xlsx comes from SheetJS's maintained 0.20.x line (fixes prototype pollution and ReDoS)", () => {
    // xlsx 0.20.x does not export its package.json, so read the version it reports.
    expect(atLeast(xlsx.version, "0.20.2")).toBe(true);
  });
});
