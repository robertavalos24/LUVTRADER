import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import path from "path";

const root = path.resolve(__dirname, "..");
const kb = (bytes: number) => Math.round(bytes / 1024);

function filesIn(dir: string) {
  return readdirSync(path.join(root, dir))
    .map((name) => path.join(dir, name))
    .filter((rel) => statSync(path.join(root, rel)).isFile());
}

describe("image assets stay small", () => {
  // Everything imported from src/assets is base64-inlined into the single-file
  // HTML build, so each one costs ~1.33x its size on every page load.
  it("keeps every bundled image under 80 KB", () => {
    for (const rel of filesIn("src/assets/images")) {
      const size = statSync(path.join(root, rel)).size;
      expect(kb(size), `${rel} is ${kb(size)} KB`).toBeLessThanOrEqual(80);
    }
  });

  it("keeps every public image under 150 KB", () => {
    for (const rel of filesIn("public")) {
      const size = statSync(path.join(root, rel)).size;
      expect(kb(size), `${rel} is ${kb(size)} KB`).toBeLessThanOrEqual(150);
    }
  });

  it("ships a real .ico favicon, not a renamed JPEG", () => {
    const ico = readFileSync(path.join(root, "public/favicon.ico"));
    // ICONDIR header: reserved 0, type 1 (icon)
    expect([...ico.subarray(0, 4)]).toEqual([0, 0, 1, 0]);
    expect(kb(ico.length)).toBeLessThanOrEqual(20);
  });

  it("declares icon types that match the files", () => {
    const html = readFileSync(path.join(root, "index.html"), "utf8");
    expect(html).not.toMatch(/type="image\/jpeg"[^>]*favicon\.ico/);
    const touch = html.match(/rel="apple-touch-icon"[^>]*href="\/([^"]+)"/);
    expect(touch).not.toBeNull();
    const touchFile = readFileSync(path.join(root, "public", touch![1]));
    // PNG signature
    expect([...touchFile.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });
});
