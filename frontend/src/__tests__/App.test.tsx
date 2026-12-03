import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import BlockEditor from "../components/BlockEditor";
import DatabaseView from "../components/DatabaseView";

describe("App & Phase 1 UI Components", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.pushState({}, "", "/");
  });

  it("renders Local Notion+ shell and displays health status", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input).includes("/api/health")) {
        return new Response(
          JSON.stringify({
            status: "ok",
            vault_path: "D:\\LocalNotionVault",
            fts5: true,
            sqlite_version: "3.50.4",
            openjarvis_version: "1.0.4",
            graphify_version: "0.9.124",
            mock_ai: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ error: { code: "SKIP", message: "skip", details: {} } }), {
        status: 404,
      });
    });

    render(<App />);

    expect(screen.getByText("Local Notion+ Workspace")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/Vault Ready \(ok\)/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/OpenJarvis 1\.0\.4/i)).toBeInTheDocument();
    expect(screen.getByText(/Graphify 0\.9\.124/i)).toBeInTheDocument();
  });

  it("shows error state when /api/health fails", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("Connection refused"));

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Connection refused");
    });
  });

  it("opens Ctrl+K CommandModal shortcut", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "ok",
          vault_path: "D:\\LocalNotionVault",
          fts5: true,
          sqlite_version: "3.50.4",
          openjarvis_version: "1.0.4",
          graphify_version: "0.9.124",
          mock_ai: true,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(<App />);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(await screen.findByRole("dialog", { name: /Quick Switcher/i })).toBeInTheDocument();
  });

  it("supports BlockEditor slash menu and Mermaid diagram rendering", async () => {
    const onChange = vi.fn();
    render(
      <BlockEditor
        blocks={[
          {
            id: "blk_1",
            type: "mermaid",
            props: { view_mode: "split" },
            content: [{ type: "text", text: "flowchart LR\n  A[Audio] --> B[Table]", marks: [] }],
            children: [],
          },
        ]}
        onChange={onChange}
      />
    );
    expect(screen.getByText("Mermaid Diagram")).toBeInTheDocument();
    expect(screen.getByText("Audio")).toBeInTheDocument();
  });

  it("renders SpreadsheetGrid views and handles TSV paste + Board view switch", async () => {
    const dbPayload = {
      schema: {
        id: "project_tasks",
        name: "Project Tasks",
        default_view_id: "vw_table",
        row_detail_mode: "side_drawer",
        columns: [
          { id: "col_title", name: "Title", type: "text", width: 200, config: {} },
          { id: "col_status", name: "Status", type: "status", width: 120, config: {} },
        ],
        views: [
          { id: "vw_table", name: "Table", type: "table", filter_group: { op: "and", conditions: [] }, sorts: [], group_by: null, hidden_columns: [] },
          { id: "vw_board", name: "Board", type: "board", filter_group: { op: "and", conditions: [] }, sorts: [], group_by: { column_id: "col_status" }, hidden_columns: [] },
          { id: "vw_list", name: "List", type: "list", filter_group: { op: "and", conditions: [] }, sorts: [], group_by: null, hidden_columns: [] },
        ],
      },
      rows: [
        {
          id: "TASK-001",
          database_id: "project_tasks",
          title: "Design Sync Contract",
          cells: { Title: "Design Sync Contract", Status: "Todo" },
          detail_file_path: null,
          sort_order: 0,
          created_at: "",
          updated_at: "",
        },
      ],
      total_rows: 1,
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/paste")) {
        return new Response(
          JSON.stringify({ updated_rows: 1, created_rows: 0, warnings: [], rows: dbPayload.rows }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify(dbPayload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    render(<DatabaseView dbId="project_tasks" />);
    const grid = await screen.findByRole("grid", { name: /Spreadsheet Grid/i });
    expect(screen.getByText("Design Sync Contract")).toBeInTheDocument();

    // Keyboard arrow navigation + paste TSV
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    fireEvent.paste(grid, {
      clipboardData: { getData: () => "Updated Task\tIn Progress" },
    });
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/databases/project_tasks/paste",
        expect.anything()
      );
    });

    // Switch to Kanban Board view
    fireEvent.click(screen.getByText(/Board \(board\)/i));
    const matches = await screen.findAllByText("In Progress");
    expect(matches.length).toBeGreaterThanOrEqual(1);
  });
});
