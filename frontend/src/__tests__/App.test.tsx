import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";

describe("App", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders Local Notion+ shell and displays health status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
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
});
