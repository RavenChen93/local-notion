import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import BlockEditor from "../components/BlockEditor";
import DatabaseView from "../components/DatabaseView";
import { computeColumnSummary, evaluateFormula } from "../components/formulaEngine";
import { blocksToTiptapDoc, tiptapDocToBlocks } from "../components/tiptapCodec";
import type { DatabaseRow } from "../api";

describe("Dual-Track Tables: Simple Table & Supercharged Database", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("round-trips Simple Table blocks through tiptapCodec with styles and widths", () => {
    const input = [
      {
        id: "blk_tbl_1",
        type: "table",
        props: {
          has_header_row: true,
          has_header_col: false,
          alignments: ["left", "right"],
          rows: [
            ["項目", "金額"],
            ["設計", "12000"],
            ["開發", "35000"],
          ],
          cell_styles: { "1:1": { bgColor: "sand", textAlign: "right" } },
          col_widths: [180, 120],
        },
        content: [],
        children: [],
      },
    ];
    const doc = blocksToTiptapDoc(input);
    expect(doc.content?.[0]?.type).toBe("table");
    const back = tiptapDocToBlocks(doc);
    expect(back).toHaveLength(1);
    expect(back[0].type).toBe("table");
    expect(back[0].props.rows).toEqual(input[0].props.rows);
    expect(back[0].props.has_header_row).toBe(true);
    expect(back[0].props.cell_styles["1:1"]).toEqual({ bgColor: "sand", textAlign: "right" });
    expect(back[0].props.col_widths).toEqual([180, 120]);
  });

  it("renders Simple Table directly inside BlockEditor", () => {
    render(
      <BlockEditor
        blocks={[
          {
            id: "blk_t",
            type: "table",
            props: {
              has_header_row: true,
              rows: [
                ["名稱", "備註"],
                ["方案 A", "輕量一般表格"],
              ],
            },
            content: [],
            children: [],
          },
        ]}
        onChange={vi.fn()}
      />
    );
    expect(screen.getByText("方案 A")).toBeInTheDocument();
    expect(screen.getByText("輕量一般表格")).toBeInTheDocument();
  });

  it("evaluates Google Sheets formulas (SUM, AVERAGE, COUNTIF, IF, arithmetic) and column summaries", () => {
    const rows: DatabaseRow[] = [
      { id: "T-1", database_id: "db", title: "A", cells: { Title: "A", Status: "Done", Amount: "100", Qty: "2" }, detail_file_path: null, sort_order: 0, created_at: "", updated_at: "" },
      { id: "T-2", database_id: "db", title: "B", cells: { Title: "B", Status: "Todo", Amount: "250", Qty: "3" }, detail_file_path: null, sort_order: 1, created_at: "", updated_at: "" },
      { id: "T-3", database_id: "db", title: "C", cells: { Title: "C", Status: "Done", Amount: "150", Qty: "4" }, detail_file_path: null, sort_order: 2, created_at: "", updated_at: "" },
    ];

    expect(evaluateFormula("=SUM([Amount])", rows[0], rows)).toBe("500");
    expect(evaluateFormula("=AVERAGE([Amount])", rows[0], rows)).toBe("166.67");
    expect(evaluateFormula('=COUNTIF([Status], "Done")', rows[0], rows)).toBe("2");
    expect(evaluateFormula('=IF([Status]="Done", [Amount]*[Qty], 0)', rows[0], rows)).toBe("200");
    expect(evaluateFormula('=IF([Status]="Done", [Amount]*[Qty], 0)', rows[1], rows)).toBe("0");
    expect(computeColumnSummary("Amount", "sum", rows)).toContain("500");
    expect(computeColumnSummary("Status", "done_pct", rows)).toBe("完成 67%");
  });

  it("renders formula columns and summary footer in DatabaseView", async () => {
    const payload = {
      schema: {
        id: "budget_db",
        name: "預算表",
        default_view_id: "vw_table",
        row_detail_mode: "side_drawer",
        columns: [
          { id: "col_title", name: "項目", type: "text", width: 180, config: {} },
          { id: "col_price", name: "單價", type: "number", width: 100, config: {} },
          { id: "col_qty", name: "數量", type: "number", width: 90, config: {} },
          { id: "col_total", name: "小計", type: "formula", width: 110, config: { expression: "=[單價]*[數量]" } },
        ],
        views: [
          { id: "vw_table", name: "Table", type: "table", filter_group: { op: "and", conditions: [] }, sorts: [], group_by: null, hidden_columns: [] },
        ],
      },
      rows: [
        { id: "B-001", database_id: "budget_db", title: "螢幕", cells: { 項目: "螢幕", 單價: "6000", 數量: "2", 小計: "" }, detail_file_path: null, sort_order: 0, created_at: "", updated_at: "" },
      ],
      total_rows: 1,
    };

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(payload), { status: 200, headers: { "Content-Type": "application/json" } })
    );

    render(<DatabaseView dbId="budget_db" />);
    await waitFor(() => expect(screen.getByText("12000")).toBeInTheDocument());
    expect(screen.getByText("加總 12,000")).toBeInTheDocument();
  });
});
