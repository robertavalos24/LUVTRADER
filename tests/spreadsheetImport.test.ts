import { describe, it, expect } from "vitest";
import * as xlsx from "xlsx";
import { workbookToRows } from "../src/utils/parser";

describe("spreadsheet import", () => {
  it("reads an .xlsx workbook into rows of strings", () => {
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(
      wb,
      xlsx.utils.aoa_to_sheet([
        ["Name", "Mon", "Tue"],
        ["Ana", "0600-1430", 42],
      ]),
      "Week 1",
    );
    const data = xlsx.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const rows = workbookToRows(data);
    expect(rows[0]).toEqual(["Name", "Mon", "Tue"]);
    expect(rows[1]).toEqual(["Ana", "0600-1430", "42"]);
  });

  it("concatenates every sheet with spacer rows between them", () => {
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet([["a"]]), "One");
    xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet([["b"]]), "Two");
    const rows = workbookToRows(xlsx.write(wb, { type: "array", bookType: "xlsx" }));
    expect(rows).toEqual([["a"], [], [], ["b"], [], []]);
  });

  it("reads CSV text", () => {
    const csv = new TextEncoder().encode("Name,Shift\nBo,0700-1530\n");
    const rows = workbookToRows(csv.buffer as ArrayBuffer);
    expect(rows.slice(0, 2)).toEqual([["Name", "Shift"], ["Bo", "0700-1530"]]);
  });

  // The repo's test.xlsx / parse_test.xlsx are corrupt zips (bad central directory), so
  // legacy formats are covered by round-tripping through SheetJS instead.
  for (const bookType of ["xls", "xlsb", "ods"] as const) {
    it(`reads a .${bookType} workbook`, () => {
      const wb = xlsx.utils.book_new();
      xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet([["Emp", "Wed"], ["Cy", "OFF"]]), "S");
      const rows = workbookToRows(xlsx.write(wb, { type: "array", bookType }));
      expect(rows.slice(0, 2)).toEqual([["Emp", "Wed"], ["Cy", "OFF"]]);
    });
  }
});
