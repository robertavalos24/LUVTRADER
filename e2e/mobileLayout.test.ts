// Phone-width layout checks. Runs against the single-file build (dist/index.html),
// so run it with `npm run test:mobile`, which builds first.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Playwright is resolved at runtime (it is preinstalled globally in CI/cloud sessions
// rather than listed as a dependency, so the offline build stays lean).
const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { chromium } = require("playwright") as { chromium: any };

const DIST = resolve(__dirname, "../dist/index.html");
const FIXTURE = resolve(__dirname, "fixtures/schedule-5wk.csv");
const PHONE = { width: 375, height: 812 };

// Loose types so `tsc` passes without playwright type declarations installed.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Browser = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = any;

let browser: Browser;
let page: Page;

async function openApp(): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: PHONE,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  await ctx.addInitScript(() =>
    localStorage.setItem(
      "luvtrader_disclaimer_ack_v1",
      JSON.stringify({ version: "v1", acknowledged: true }),
    ),
  );
  const p = await ctx.newPage();
  await p.goto(pathToFileURL(DIST).href, { waitUntil: "load" });
  await p.getByText("Import Schedule").first().waitFor();
  return p;
}

async function loadSchedule(p: Page) {
  if (!(await p.$("input[type=file]"))) {
    await p.getByText("Import Schedule").first().click();
  }
  await p.setInputFiles("input[type=file]", FIXTURE);
  await p.locator(".cal-cell").first().waitFor();
}

const pageOverflow = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

describe("mobile layout (375px)", () => {
  beforeAll(async () => {
    if (!existsSync(DIST)) throw new Error("dist/index.html missing: run `npm run test:mobile`");
    browser = await chromium.launch({ args: ["--use-angle=swiftshader"] });
    page = await openApp();
    await loadSchedule(page);
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
  });

  it("landing page does not scroll sideways", async () => {
    const landing = await openApp();
    expect(await pageOverflow(landing)).toBe(0);
    await landing.context().close();
  });

  it("loaded schedule does not scroll sideways", async () => {
    expect(await pageOverflow(page)).toBe(0);
  });

  it("nothing spills out of a calendar day cell", async () => {
    const spills = await page.evaluate(() => {
      const out: string[] = [];
      document.querySelectorAll<HTMLElement>(".cal-cell").forEach((cell) => {
        const c = cell.getBoundingClientRect();
        cell.querySelectorAll<HTMLElement>("*").forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || getComputedStyle(el).visibility === "hidden") return;
          if (r.left < c.left - 1 || r.right > c.right + 1) {
            out.push(`${(el.textContent || el.tagName).trim().slice(0, 20)} (${Math.round(r.left)}..${Math.round(r.right)} vs ${Math.round(c.left)}..${Math.round(c.right)})`);
          }
        });
      });
      return out;
    });
    expect(spills).toEqual([]);
  });

  it("shift times in the calendar are not clipped", async () => {
    const clipped = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>("[data-shift-time]"))
        .filter((el) => el.getClientRects().length > 0 && el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.textContent),
    );
    const shown = await page.locator("[data-shift-time]").count();
    expect(shown).toBeGreaterThan(0);
    expect(clipped).toEqual([]);
  });

  it("calendar day cells are wide enough to tap (>= 40px)", async () => {
    const widths = await page.$$eval(".cal-cell", (cells) =>
      cells.map((c) => Math.round(c.getBoundingClientRect().width)),
    );
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(40);
  });

  it("trade options fit on screen without sideways scrolling", async () => {
    // Pick the first work day with a shift, then open the first partner and date group.
    await page.locator(".cal-cell", { has: page.locator("[data-shift-time]") }).nth(3).click();
    await page.getByText(/Options?$/).first().click();
    await page.getByText(/Required Day Off:/i).first().click();
    const btn = page.getByRole("button", { name: /Process Trade/ }).first();
    await btn.waitFor();
    const fit = await btn.evaluate((el) => {
      const r = el.getBoundingClientRect();
      // Walk up to the nearest scroll container and check the button is not scrolled out of it.
      let a = el.parentElement;
      while (a && a !== document.body) {
        const s = getComputedStyle(a);
        if (/(auto|scroll|hidden)/.test(s.overflowX)) break;
        a = a.parentElement;
      }
      const box = (a ?? document.body).getBoundingClientRect();
      return { right: r.right, left: r.left, boxRight: box.right, vw: document.documentElement.clientWidth };
    });
    expect(fit.left).toBeGreaterThanOrEqual(0);
    expect(fit.right).toBeLessThanOrEqual(fit.vw);
    expect(fit.right).toBeLessThanOrEqual(fit.boxRight + 1);

    // Nothing inside the expanded trade list (headers, copy buttons, shift boxes) is cut off.
    const cutOff = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      return Array.from(document.querySelectorAll<HTMLElement>(".trade-table tbody *"))
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.right > vw + 1;
        })
        .map((el) => (el.textContent || el.tagName).trim().slice(0, 30));
    });
    expect(cutOff).toEqual([]);
  }, 20_000);

  it("month navigation buttons are at least 40px tap targets", async () => {
    for (const label of ["Previous month", "Next month"]) {
      const box = await page.getByRole("button", { name: label }).boundingBox();
      expect(box, label).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(40);
      expect(box!.height).toBeGreaterThanOrEqual(40);
    }
  });
});
