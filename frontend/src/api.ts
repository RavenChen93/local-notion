export interface HealthStatus {
  status: string;
  vault_path: string;
  fts5: boolean;
  sqlite_version: string;
  openjarvis_version: string;
  graphify_version: string;
  mock_ai: boolean;
}

export interface InlineRun {
  type: "text" | "page_mention" | "date_mention";
  text?: string;
  marks?: Array<{ type: string; value?: string; href?: string }>;
  title?: string;
  page_id?: string | null;
  label?: string;
  date?: string;
  remind?: string | null;
}

export interface BlockItem {
  id: string;
  type: string;
  props: Record<string, any>;
  content: InlineRun[];
  children: BlockItem[];
}

export interface PageSummary {
  id: string;
  title: string;
  icon: string | null;
  cover: string | null;
  tags: string[];
  font: "sans" | "serif" | "mono";
  small_text: boolean;
  full_width: boolean;
  locked: boolean;
  is_favorite: boolean;
  parent_id: string | null;
  order: number;
  file_path: string;
  word_count: number;
  created_at: string;
  updated_at: string;
  children?: PageSummary[];
}

export interface PageDetail extends PageSummary {
  blocks: BlockItem[];
  backlinks: Array<{ page_id: string; title: string; file_path: string }>;
}

export interface DbColumn {
  id: string;
  name: string;
  type: string;
  width: number;
  config: Record<string, any>;
}

export interface DbView {
  id: string;
  name: string;
  type: "table" | "board" | "list" | "calendar" | "gallery" | "timeline" | "chart" | "form";
  filter_group: { op: "and" | "or"; conditions: any[] };
  sorts: Array<{ column_id: string; direction: "asc" | "desc" }>;
  group_by: { column_id: string; hide_empty?: boolean; collapsed?: string[] } | null;
  hidden_columns: string[];
}

export interface DbRowTemplate {
  id: string;
  name: string;
  icon: string;
  default_cells: Record<string, string>;
  blocks: BlockItem[];
  updated_at?: string;
}

export interface DbAutomationRule {
  id: string;
  name: string;
  enabled: boolean;
  trigger_type: "property_changed" | "row_created";
  trigger_column: string;
  trigger_value: string;
  action_type: "set_property" | "append_note" | "run_ai_autofill";
  action_config: Record<string, string>;
  updated_at?: string;
}

export interface DbAutomationLog {
  id: string;
  rule_id: string;
  rule_name: string;
  row_id: string;
  event: string;
  action_type: string;
  timestamp: string;
  detail: string;
}

export interface DatabaseSchema {
  id: string;
  page_id?: string;
  name: string;
  default_view_id: string;
  row_detail_mode: "side_drawer" | "center_modal" | "full_page";
  columns: DbColumn[];
  views: DbView[];
  row_templates?: DbRowTemplate[];
  automations?: DbAutomationRule[];
  automation_logs?: DbAutomationLog[];
}

export interface DatabaseRow {
  id: string;
  database_id: string;
  title: string;
  cells: Record<string, string>;
  relation_labels?: Record<string, Array<{ id: string; title: string }>>;
  parent_row_id?: string | null;
  child_count?: number;
  depends_on?: string[];
  detail_file_path: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceSummary {
  workspace_id: string;
  workspace_name: string;
  vault_path: string;
  autonomy_level: "L1" | "L2" | "L3";
  sidebar: {
    favorites: PageSummary[];
    recent: PageSummary[];
    pages_tree: PageSummary[];
    databases: Array<{ id: string; name: string; row_count: number }>;
    meetings: Array<{ id: string; title: string; date: string; status: string }>;
    mounts: Array<{
      id: string;
      label: string;
      absolute_path: string;
      access_mode: "read_write" | "read_only";
      watch_enabled: boolean;
      include_in_graphify: boolean;
    }>;
  };
  stats: {
    pages: number;
    databases: number;
    meetings: number;
    mounts: number;
    trash_count: number;
  };
}

export async function apiJson<T = any>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
      ...(init?.headers || {}),
    },
  });
  if (!res) {
    throw new Error("No response from server");
  }
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.error?.message) {
        msg = body.error.message;
      }
    } catch {
      // ignore json parse failure
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}
