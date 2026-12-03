"""Hybrid Database (_schema.json + data.csv + rows/*.md) store & view engine."""

from __future__ import annotations

import csv
import io
import json
import re
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from uuid import uuid4

from ..config import ensure_vault_structure
from .fts_index import (
    ConflictError,
    FtsIndex,
    NotFoundError,
    ValidationError,
)
from .markdown import (
    blocks_plain_text,
    now_iso,
    parse_page,
    serialize_page,
    word_count,
)
from .safety import SafetyManager
from .watcher import WriteTokenRegistry, atomic_write_text, compute_file_sha256

PROPERTY_TYPES_PHASE1: tuple[str, ...] = (
    "text",
    "number",
    "select",
    "multi_select",
    "status",
    "date",
    "checkbox",
    "url",
    "email",
    "phone",
    "files",
    "formula",
)

_OPTION_COLORS = ("blue", "green", "amber", "purple", "red", "gray")
_RE_SLUG = re.compile(r"[^a-z0-9_]+")
_RE_SEQ_ID = re.compile(r"^([A-Za-z]+)-(\d+)$")


@dataclass(slots=True)
class DatabaseSummary:
    id: str
    name: str
    dir_path: Path
    row_count: int = 0


def _default_columns() -> list[dict[str, Any]]:
    return [
        {"id": "col_title", "name": "Title", "type": "text", "width": 260, "config": {}},
        {
            "id": "col_status",
            "name": "Status",
            "type": "status",
            "width": 140,
            "config": {
                "groups": {
                    "todo": [{"id": "opt_todo", "name": "Todo", "color": "gray"}],
                    "in_progress": [{"id": "opt_prog", "name": "In Progress", "color": "blue"}],
                    "complete": [{"id": "opt_done", "name": "Done", "color": "green"}],
                }
            },
        },
        {"id": "col_due", "name": "Due Date", "type": "date", "width": 130, "config": {}},
    ]


def _default_views(columns: list[dict[str, Any]]) -> list[dict[str, Any]]:
    group_col_id = None
    for c in columns:
        if c.get("type") in ("status", "select"):
            group_col_id = c["id"]
            break
    board_group = (
        {"column_id": group_col_id, "hide_empty": False, "collapsed": []}
        if group_col_id
        else None
    )
    return [
        {
            "id": "vw_table",
            "name": "Table",
            "type": "table",
            "filter_group": {"op": "and", "conditions": []},
            "sorts": [],
            "group_by": None,
            "hidden_columns": [],
        },
        {
            "id": "vw_board",
            "name": "Board",
            "type": "board",
            "filter_group": {"op": "and", "conditions": []},
            "sorts": [],
            "group_by": board_group,
            "hidden_columns": [],
        },
        {
            "id": "vw_list",
            "name": "List",
            "type": "list",
            "filter_group": {"op": "and", "conditions": []},
            "sorts": [],
            "group_by": None,
            "hidden_columns": [],
        },
    ]


class DatabaseStore:
    """Hybrid CSV + JSON schema + per-row Markdown database manager."""

    def __init__(
        self,
        vault_path: Path,
        *,
        fts_index: FtsIndex | None = None,
        safety: SafetyManager | None = None,
        tokens: WriteTokenRegistry | None = None,
    ) -> None:
        self.vault_path = Path(vault_path).resolve()
        ensure_vault_structure(self.vault_path)
        self._lock = threading.RLock()
        self.tokens = tokens if tokens is not None else WriteTokenRegistry()
        self.fts_index = (
            fts_index
            if fts_index is not None
            else FtsIndex(self.vault_path / ".local-notion" / "index.sqlite")
        )
        self.safety = (
            safety
            if safety is not None
            else SafetyManager(
                self.vault_path,
                db_path=self.fts_index.db_path,
                tokens=self.tokens,
                fts_index=self.fts_index,
            )
        )

    def list_database_dirs(self) -> list[Path]:
        db_root = self.vault_path / "databases"
        if not db_root.exists():
            return []
        return sorted(p for p in db_root.iterdir() if p.is_dir() and (p / "_schema.json").is_file())

    def _find_db_dir(self, db_id: str) -> tuple[Path, dict[str, Any]]:
        direct = self.vault_path / "databases" / db_id
        if direct.is_dir() and (direct / "_schema.json").is_file():
            schema = json.loads((direct / "_schema.json").read_text(encoding="utf-8"))
            if str(schema.get("id") or direct.name) == db_id or direct.name == db_id:
                schema.setdefault("id", db_id)
                return direct, schema

        for d in self.list_database_dirs():
            try:
                schema = json.loads((d / "_schema.json").read_text(encoding="utf-8"))
            except ValueError:
                continue
            if str(schema.get("id") or d.name) == db_id:
                schema.setdefault("id", db_id)
                return d, schema
        raise NotFoundError(f"Database not found: {db_id}", details={"database_id": db_id})

    def _read_csv_rows(self, db_dir: Path, columns: list[dict[str, Any]]) -> list[dict[str, str]]:
        csv_path = db_dir / "data.csv"
        if not csv_path.is_file():
            return []
        raw = csv_path.read_text(encoding="utf-8-sig")
        if not raw.strip():
            return []
        reader = csv.DictReader(io.StringIO(raw))
        rows: list[dict[str, str]] = []
        col_names = [c["name"] for c in columns]
        for r in reader:
            row_id = str(r.get("id") or "").strip()
            if not row_id:
                continue
            item: dict[str, str] = {"id": row_id}
            for cname in col_names:
                val = r.get(cname)
                item[cname] = "" if val is None else str(val)
            rows.append(item)
        return rows

    def _write_csv_rows(
        self,
        db_dir: Path,
        columns: list[dict[str, Any]],
        rows: list[dict[str, str]],
    ) -> str:
        csv_path = db_dir / "data.csv"
        col_names = [c["name"] for c in columns]
        buf = io.StringIO()
        writer = csv.writer(buf, lineterminator="\n")
        writer.writerow(["id", *col_names])
        for r in rows:
            writer.writerow([r["id"], *(r.get(cname, "") for cname in col_names)])
        return atomic_write_text(csv_path, buf.getvalue(), tokens=self.tokens)

    def _write_schema(self, db_dir: Path, schema: dict[str, Any]) -> str:
        schema_path = db_dir / "_schema.json"
        return atomic_write_text(
            schema_path,
            json.dumps(schema, indent=2, ensure_ascii=False),
            tokens=self.tokens,
        )

    def _sync_db_to_index(
        self,
        db_dir: Path,
        schema: dict[str, Any],
        rows: list[dict[str, str]],
    ) -> None:
        db_id = str(schema["id"])
        rel_dir = db_dir.relative_to(self.vault_path).as_posix()
        self.fts_index.upsert_database(
            {
                "id": db_id,
                "page_id": schema.get("page_id"),
                "name": schema.get("name") or db_id,
                "dir_path": rel_dir,
                "default_view_id": schema.get("default_view_id") or "vw_table",
                "row_detail_mode": schema.get("row_detail_mode") or "side_drawer",
                "schema_json": json.dumps(schema, ensure_ascii=False),
                "row_count": len(rows),
                "created_at": schema.get("created_at") or now_iso(),
                "updated_at": schema.get("updated_at") or now_iso(),
            }
        )
        cols = schema.get("columns", [])
        title_col = cols[0]["name"] if cols else "Title"
        csv_rel = (db_dir / "data.csv").relative_to(self.vault_path).as_posix()
        for idx, r in enumerate(rows):
            row_id = r["id"]
            cells = {k: v for k, v in r.items() if k != "id"}
            row_md = db_dir / "rows" / f"{row_id}.md"
            detail_rel: str | None = None
            body_txt = ""
            sha: str | None = None
            mtime: int | None = None
            sync_fp: Path | None = None
            row_title = cells.get(title_col) or row_id
            if row_md.is_file():
                detail_rel = row_md.relative_to(self.vault_path).as_posix()
                parsed = parse_page(row_md.read_text(encoding="utf-8"), detail_rel)
                body_txt = blocks_plain_text(parsed["blocks"])
                sha = compute_file_sha256(row_md)
                mtime = row_md.stat().st_mtime_ns
                sync_fp = row_md
            self.fts_index.upsert_db_row(
                {
                    "id": row_id,
                    "database_id": db_id,
                    "title": row_title,
                    "cells": cells,
                    "detail_file_path": detail_rel,
                    "source_path": detail_rel or csv_rel,
                    "sort_order": idx,
                    "created_at": schema.get("created_at") or now_iso(),
                    "updated_at": schema.get("updated_at") or now_iso(),
                },
                body_text=body_txt,
                sha256_hex=sha,
                mtime_ns=mtime,
                sync_file_path=sync_fp,
            )

    def _row_dict(
        self,
        db_dir: Path,
        schema: dict[str, Any],
        raw_row: dict[str, str],
        sort_order: int,
    ) -> dict[str, Any]:
        cols = schema.get("columns", [])
        title_col = cols[0]["name"] if cols else "Title"
        row_id = raw_row["id"]
        cells = {c["name"]: raw_row.get(c["name"], "") for c in cols}
        row_md = db_dir / "rows" / f"{row_id}.md"
        detail_rel = (
            row_md.relative_to(self.vault_path).as_posix() if row_md.is_file() else None
        )
        return {
            "id": row_id,
            "database_id": str(schema["id"]),
            "title": cells.get(title_col) or row_id,
            "cells": cells,
            "detail_file_path": detail_rel,
            "sort_order": sort_order,
            "created_at": schema.get("created_at") or "",
            "updated_at": schema.get("updated_at") or "",
        }

    def list_databases(self) -> list[dict[str, Any]]:
        with self._lock:
            items: list[dict[str, Any]] = []
            for db_dir in self.list_database_dirs():
                try:
                    schema = json.loads((db_dir / "_schema.json").read_text(encoding="utf-8"))
                except ValueError:
                    continue
                db_id = str(schema.get("id") or db_dir.name)
                rows = self._read_csv_rows(db_dir, schema.get("columns", []))
                items.append(
                    {
                        "id": db_id,
                        "page_id": schema.get("page_id"),
                        "name": schema.get("name") or db_id,
                        "dir_path": db_dir.relative_to(self.vault_path).as_posix(),
                        "default_view_id": schema.get("default_view_id") or "vw_table",
                        "row_detail_mode": schema.get("row_detail_mode") or "side_drawer",
                        "row_count": len(rows),
                        "created_at": schema.get("created_at") or "",
                        "updated_at": schema.get("updated_at") or "",
                    }
                )
            return items

    def _allocate_db_id(self, name: str) -> str:
        slug = _RE_SLUG.sub("_", (name or "").strip().lower()).strip("_") or "database"
        slug = slug[:48]
        db_root = self.vault_path / "databases"
        db_root.mkdir(parents=True, exist_ok=True)
        candidate = slug
        counter = 2
        while (db_root / candidate).exists():
            candidate = f"{slug}_{counter}"
            counter += 1
        return candidate

    def create_database(
        self,
        name: str,
        *,
        columns: list[dict[str, Any]] | None = None,
        default_view_type: str = "table",
    ) -> dict[str, Any]:
        clean_name = (name or "").strip() or "Untitled Database"
        if default_view_type not in ("table", "board", "list", "calendar", "gallery"):
            raise ValidationError(f"Unsupported view type: {default_view_type}")

        with self._lock:
            db_id = self._allocate_db_id(clean_name)
            db_dir = self.vault_path / "databases" / db_id
            (db_dir / "rows").mkdir(parents=True, exist_ok=True)

            norm_cols: list[dict[str, Any]] = []
            for idx, col in enumerate(columns or _default_columns()):
                ctype = str(col.get("type") or "text")
                if ctype not in PROPERTY_TYPES_PHASE1:
                    raise ValidationError(f"Unsupported property type: {ctype}")
                cid = str(col.get("id") or f"col_{idx + 1}")
                cname = str(col.get("name") or f"Column {idx + 1}")
                norm_cols.append(
                    {
                        "id": cid,
                        "name": cname,
                        "type": ctype,
                        "width": int(col.get("width") or 160),
                        "config": dict(col.get("config") or {}),
                    }
                )

            views = _default_views(norm_cols)
            default_view_id = f"vw_{default_view_type}"
            stamp = now_iso()
            schema: dict[str, Any] = {
                "id": db_id,
                "page_id": f"pg_{db_id}",
                "name": clean_name,
                "default_view_id": default_view_id,
                "row_detail_mode": "side_drawer",
                "columns": norm_cols,
                "views": views,
                "created_at": stamp,
                "updated_at": stamp,
            }
            self._write_schema(db_dir, schema)
            self._write_csv_rows(db_dir, norm_cols, [])
            self._sync_db_to_index(db_dir, schema, [])
            return {
                "id": db_id,
                "name": clean_name,
                "schema": schema,
                "rows": [],
                "total_rows": 0,
            }

    # ------------------------------------------------------------------
    # Filtering & Sorting
    # ------------------------------------------------------------------

    def _resolve_col(
        self,
        columns: list[dict[str, Any]],
        col_ref: str,
    ) -> dict[str, Any] | None:
        for c in columns:
            if c["id"] == col_ref or c["name"] == col_ref:
                return c
        return None

    def _eval_condition(
        self,
        row: dict[str, str],
        cond: dict[str, Any],
        columns: list[dict[str, Any]],
    ) -> bool:
        if "op" in cond and "conditions" in cond:
            return self._eval_filter_group(row, cond, columns)

        col = self._resolve_col(columns, str(cond.get("column_id") or ""))
        if col is None:
            return True
        raw_val = str(row.get(col["name"], "") or "")
        op = str(cond.get("operator") or "eq")
        target = cond.get("value")
        target_str = "" if target is None else str(target)

        if op == "is_empty":
            return raw_val.strip() == ""
        if op == "not_empty":
            return raw_val.strip() != ""
        if op == "eq":
            if col["type"] == "checkbox":
                return raw_val.lower() == str(target).lower()
            return raw_val == target_str
        if op == "neq":
            return raw_val != target_str
        if op == "contains":
            return target_str.lower() in raw_val.lower()
        if op == "not_contains":
            return target_str.lower() not in raw_val.lower()
        if op == "in":
            allowed = (
                [str(x) for x in target]
                if isinstance(target, list)
                else [s.strip() for s in target_str.split(";")]
            )
            if col["type"] == "multi_select":
                row_parts = {p.strip() for p in raw_val.split(";") if p.strip()}
                return bool(row_parts & set(allowed))
            return raw_val in allowed

        if op in ("gt", "gte", "lt", "lte"):
            if col["type"] == "number":
                try:
                    lhs = float(raw_val)
                    rhs = float(target)
                except (TypeError, ValueError):
                    return False
            else:
                if not raw_val or not target_str:
                    return False
                lhs_s, rhs_s = raw_val, target_str
                if op == "gt":
                    return lhs_s > rhs_s
                if op == "gte":
                    return lhs_s >= rhs_s
                if op == "lt":
                    return lhs_s < rhs_s
                return lhs_s <= rhs_s

            if op == "gt":
                return lhs > rhs
            if op == "gte":
                return lhs >= rhs
            if op == "lt":
                return lhs < rhs
            return lhs <= rhs

        return True

    def _eval_filter_group(
        self,
        row: dict[str, str],
        group: dict[str, Any] | None,
        columns: list[dict[str, Any]],
    ) -> bool:
        if not group:
            return True
        conditions = group.get("conditions") or []
        if not conditions:
            return True
        op = str(group.get("op") or "and").lower()
        if op == "or":
            return any(self._eval_condition(row, c, columns) for c in conditions)
        return all(self._eval_condition(row, c, columns) for c in conditions)

    def _apply_sorts(
        self,
        rows: list[dict[str, Any]],
        sorts: list[dict[str, Any]],
        columns: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        if not sorts:
            return rows
        result = list(rows)
        for spec in reversed(sorts):
            col = self._resolve_col(columns, str(spec.get("column_id") or ""))
            if col is None:
                continue
            reverse = str(spec.get("direction") or "asc").lower() == "desc"
            cname = col["name"]
            ctype = col["type"]

            non_empty: list[dict[str, Any]] = []
            empty: list[dict[str, Any]] = []
            for r in result:
                v = str(r["cells"].get(cname, "") or "").strip()
                if v == "":
                    empty.append(r)
                else:
                    non_empty.append(r)

            if ctype == "number":
                def _num_key(item: dict[str, Any]) -> float:
                    try:
                        return float(item["cells"].get(cname, 0) or 0)
                    except ValueError:
                        return 0.0

                non_empty.sort(key=_num_key, reverse=reverse)
            else:
                non_empty.sort(
                    key=lambda item: str(item["cells"].get(cname, "")).lower(),
                    reverse=reverse,
                )
            result = non_empty + empty
        return result

    def get_database(self, db_id: str, *, view_id: str | None = None) -> dict[str, Any]:
        with self._lock:
            db_dir, schema = self._find_db_dir(db_id)
            cols = schema.get("columns", [])
            raw_rows = self._read_csv_rows(db_dir, cols)
            total_rows = len(raw_rows)

            active_view_id = view_id or schema.get("default_view_id")
            active_view: dict[str, Any] | None = None
            for v in schema.get("views", []):
                if v.get("id") == active_view_id:
                    active_view = v
                    break

            filtered_raw = (
                [
                    r
                    for r in raw_rows
                    if self._eval_filter_group(r, active_view.get("filter_group"), cols)
                ]
                if active_view is not None
                else raw_rows
            )

            row_objs = [
                self._row_dict(db_dir, schema, r, idx)
                for idx, r in enumerate(filtered_raw)
            ]
            if active_view is not None and active_view.get("sorts"):
                row_objs = self._apply_sorts(row_objs, active_view["sorts"], cols)

            return {
                "id": str(schema["id"]),
                "name": schema.get("name") or str(schema["id"]),
                "schema": schema,
                "rows": row_objs,
                "total_rows": total_rows,
            }

    def update_schema(
        self,
        db_id: str,
        updates: dict[str, Any],
        *,
        actor: str = "user",
    ) -> dict[str, Any]:
        with self._lock:
            db_dir, schema = self._find_db_dir(db_id)
            schema_path = db_dir / "_schema.json"
            self.safety.create_snapshot(
                "database",
                db_id,
                schema_path,
                actor=actor,
                reason="pre_schema_update",
            )

            old_cols = schema.get("columns", [])
            raw_rows = self._read_csv_rows(db_dir, old_cols)
            old_id_to_name = {c["id"]: c["name"] for c in old_cols}

            if "name" in updates and updates["name"] is not None:
                schema["name"] = str(updates["name"]).strip() or schema["name"]
            if "default_view_id" in updates and updates["default_view_id"] is not None:
                schema["default_view_id"] = str(updates["default_view_id"])
            if "row_detail_mode" in updates and updates["row_detail_mode"] is not None:
                mode = str(updates["row_detail_mode"])
                if mode not in ("side_drawer", "center_modal", "full_page"):
                    raise ValidationError(f"Invalid row_detail_mode: {mode}")
                schema["row_detail_mode"] = mode
            if "views" in updates and updates["views"] is not None:
                schema["views"] = list(updates["views"])

            if "columns" in updates and updates["columns"] is not None:
                new_cols = list(updates["columns"])
                for c in new_cols:
                    if c.get("type") not in PROPERTY_TYPES_PHASE1:
                        raise ValidationError(f"Invalid column type: {c.get('type')}")
                migrated_rows: list[dict[str, str]] = []
                for r in raw_rows:
                    nr: dict[str, str] = {"id": r["id"]}
                    for c in new_cols:
                        old_name = old_id_to_name.get(c["id"], c["name"])
                        nr[c["name"]] = r.get(old_name, r.get(c["name"], ""))
                    migrated_rows.append(nr)
                schema["columns"] = new_cols
                raw_rows = migrated_rows
                self._write_csv_rows(db_dir, new_cols, raw_rows)

            schema["updated_at"] = now_iso()
            self._write_schema(db_dir, schema)
            self._sync_db_to_index(db_dir, schema, raw_rows)
            return self.get_database(db_id)

    # ------------------------------------------------------------------
    # Row CRUD & Normalization
    # ------------------------------------------------------------------

    def _normalize_cell_value(
        self,
        col: dict[str, Any],
        raw_val: Any,
        *,
        auto_add_option: bool = True,
    ) -> tuple[str, bool]:
        """Normalize incoming cell value for CSV storage; returns (str_val, schema_changed)."""
        if raw_val is None:
            return "", False
        ctype = col["type"]
        schema_changed = False

        if ctype == "checkbox":
            if isinstance(raw_val, bool):
                return ("true" if raw_val else "false"), False
            low = str(raw_val).strip().lower()
            return ("true" if low in ("true", "1", "yes", "x", "checked") else "false"), False

        if ctype == "multi_select":
            if isinstance(raw_val, list):
                items = [str(x).strip() for x in raw_val if str(x).strip()]
            else:
                s = str(raw_val).strip()
                if s.startswith("[") and s.endswith("]"):
                    try:
                        parsed = json.loads(s)
                        items = [str(x).strip() for x in parsed if str(x).strip()]
                    except ValueError:
                        items = [p.strip() for p in s.split(";") if p.strip()]
                else:
                    items = [p.strip() for p in re.split(r"[;,]", s) if p.strip()]
            if auto_add_option and items:
                cfg = col.setdefault("config", {})
                opts: list[dict[str, Any]] = cfg.setdefault("options", [])
                existing = {o["name"] for o in opts}
                for item in items:
                    if item not in existing:
                        opts.append(
                            {
                                "id": f"opt_{uuid4().hex[:6]}",
                                "name": item,
                                "color": _OPTION_COLORS[len(opts) % len(_OPTION_COLORS)],
                            }
                        )
                        existing.add(item)
                        schema_changed = True
            return ";".join(items), schema_changed

        if ctype == "select":
            val = str(raw_val).strip()
            if auto_add_option and val:
                cfg = col.setdefault("config", {})
                opts = cfg.setdefault("options", [])
                if not any(o["name"] == val for o in opts):
                    opts.append(
                        {
                            "id": f"opt_{uuid4().hex[:6]}",
                            "name": val,
                            "color": _OPTION_COLORS[len(opts) % len(_OPTION_COLORS)],
                        }
                    )
                    schema_changed = True
            return val, schema_changed

        if ctype == "files":
            if isinstance(raw_val, list):
                return json.dumps([str(x) for x in raw_val], ensure_ascii=False), False
            return str(raw_val).strip(), False

        if ctype == "number":
            s = str(raw_val).strip().replace(",", "")
            if s.endswith("%"):
                s = s[:-1].strip()
            return s, False

        return str(raw_val), False

    def _next_row_id(self, existing_rows: list[dict[str, str]]) -> str:
        prefix = "TASK"
        max_num = 0
        existing_ids = {r["id"] for r in existing_rows}
        for r in existing_rows:
            m = _RE_SEQ_ID.match(r["id"])
            if m:
                prefix = m.group(1).upper()
                max_num = max(max_num, int(m.group(2)))
        next_num = max_num + 1
        candidate = f"{prefix}-{next_num:03d}"
        while candidate in existing_ids:
            next_num += 1
            candidate = f"{prefix}-{next_num:03d}"
        return candidate

    def create_row(
        self,
        db_id: str,
        cells: dict[str, Any] | None = None,
        blocks: list[dict[str, Any]] | None = None,
        *,
        actor: str = "user",
    ) -> dict[str, Any]:
        with self._lock:
            db_dir, schema = self._find_db_dir(db_id)
            cols = schema.get("columns", [])
            rows = self._read_csv_rows(db_dir, cols)
            row_id = self._next_row_id(rows)
            incoming = dict(cells or {})

            schema_dirty = False
            new_row: dict[str, str] = {"id": row_id}
            for col in cols:
                raw_v = incoming.get(col["name"])
                if raw_v is None and col["id"] in incoming:
                    raw_v = incoming[col["id"]]
                norm_v, changed = self._normalize_cell_value(col, raw_v)
                new_row[col["name"]] = norm_v
                schema_dirty = schema_dirty or changed

            rows.append(new_row)
            if schema_dirty:
                schema["updated_at"] = now_iso()
                self._write_schema(db_dir, schema)
            self._write_csv_rows(db_dir, cols, rows)

            title_col = cols[0]["name"] if cols else "Title"
            row_title = new_row.get(title_col) or row_id
            if blocks is not None:
                self._write_row_page_file(db_dir, db_id, row_id, row_title, blocks)

            self._sync_db_to_index(db_dir, schema, rows)
            return self._row_dict(db_dir, schema, new_row, len(rows) - 1)

    def update_row(
        self,
        db_id: str,
        row_id: str,
        cells: dict[str, Any] | None = None,
        sort_order: int | None = None,
        *,
        actor: str = "user",
    ) -> dict[str, Any]:
        with self._lock:
            db_dir, schema = self._find_db_dir(db_id)
            cols = schema.get("columns", [])
            csv_path = db_dir / "data.csv"
            if csv_path.is_file():
                self.safety.create_snapshot(
                    "database",
                    db_id,
                    csv_path,
                    actor=actor,
                    reason=f"pre_update_row:{row_id}",
                )

            rows = self._read_csv_rows(db_dir, cols)
            target_idx = next((i for i, r in enumerate(rows) if r["id"] == row_id), None)
            if target_idx is None:
                raise NotFoundError(
                    f"Row '{row_id}' not found in database '{db_id}'",
                    details={"database_id": db_id, "row_id": row_id},
                )

            target_row = rows[target_idx]
            schema_dirty = False
            if cells:
                for key, raw_v in cells.items():
                    col = self._resolve_col(cols, key)
                    if col is None:
                        continue
                    norm_v, changed = self._normalize_cell_value(col, raw_v)
                    target_row[col["name"]] = norm_v
                    schema_dirty = schema_dirty or changed

            if sort_order is not None:
                popped = rows.pop(target_idx)
                new_idx = max(0, min(int(sort_order), len(rows)))
                rows.insert(new_idx, popped)
                target_idx = new_idx

            if schema_dirty:
                schema["updated_at"] = now_iso()
                self._write_schema(db_dir, schema)
            self._write_csv_rows(db_dir, cols, rows)

            # Sync primary title to rows/<row_id>.md if detail page exists
            title_col = cols[0]["name"] if cols else "Title"
            row_md = db_dir / "rows" / f"{row_id}.md"
            if row_md.is_file() and cells and (title_col in cells or (cols and cols[0]["id"] in cells)):
                rel = row_md.relative_to(self.vault_path).as_posix()
                parsed = parse_page(row_md.read_text(encoding="utf-8"), rel)
                fm = dict(parsed["frontmatter"])
                fm["title"] = target_row.get(title_col) or row_id
                fm["updated_at"] = now_iso()
                atomic_write_text(
                    row_md,
                    serialize_page(fm, parsed["blocks"]),
                    tokens=self.tokens,
                )

            self._sync_db_to_index(db_dir, schema, rows)
            return self._row_dict(db_dir, schema, target_row, target_idx)

    def delete_row(
        self,
        db_id: str,
        row_id: str,
        *,
        actor: str = "user",
    ) -> dict[str, Any]:
        with self._lock:
            db_dir, schema = self._find_db_dir(db_id)
            cols = schema.get("columns", [])
            rows = self._read_csv_rows(db_dir, cols)
            target_idx = next((i for i, r in enumerate(rows) if r["id"] == row_id), None)
            if target_idx is None:
                raise NotFoundError(
                    f"Row '{row_id}' not found in database '{db_id}'",
                    details={"database_id": db_id, "row_id": row_id},
                )

            removed = rows.pop(target_idx)
            title_col = cols[0]["name"] if cols else "Title"
            row_title = removed.get(title_col) or row_id

            row_md = db_dir / "rows" / f"{row_id}.md"
            if not row_md.is_file():
                (db_dir / "rows").mkdir(parents=True, exist_ok=True)
                self._write_row_page_file(db_dir, db_id, row_id, row_title, [])

            manifest = self.safety.soft_delete(
                row_md,
                item_type="db_row",
                entity_id=row_id,
                title=row_title,
                actor=actor,
                relative_path=row_md.relative_to(self.vault_path).as_posix(),
            )
            self._write_csv_rows(db_dir, cols, rows)
            self.fts_index.delete_document(row_id, "db_row", file_path=row_md)
            self._sync_db_to_index(db_dir, schema, rows)
            return {"trashed": True, "trash_id": manifest.trash_id}

    def paste_tsv(
        self,
        db_id: str,
        start_row_index: int,
        start_col_index: int,
        tsv: str,
        *,
        actor: str = "user",
    ) -> dict[str, Any]:
        with self._lock:
            db_dir, schema = self._find_db_dir(db_id)
            cols = schema.get("columns", [])
            if not cols:
                raise ValidationError("Database has no columns")

            csv_path = db_dir / "data.csv"
            if csv_path.is_file():
                self.safety.create_snapshot(
                    "database",
                    db_id,
                    csv_path,
                    actor=actor,
                    reason="pre_paste_tsv",
                )

            rows = self._read_csv_rows(db_dir, cols)
            delimiter = "\t" if "\t" in tsv else ","
            parsed_grid = [
                r
                for r in csv.reader(io.StringIO(tsv.strip("\r\n")), delimiter=delimiter)
                if any(cell != "" for cell in r)
            ]

            updated_rows = 0
            created_rows = 0
            warnings: list[str] = []
            schema_dirty = False

            r_start = max(0, int(start_row_index))
            c_start = max(0, int(start_col_index))

            for r_offset, pasted_cells in enumerate(parsed_grid):
                target_r_idx = r_start + r_offset
                is_new = target_r_idx >= len(rows)
                while len(rows) <= target_r_idx:
                    new_id = self._next_row_id(rows)
                    blank = {"id": new_id, **{c["name"]: "" for c in cols}}
                    rows.append(blank)
                row_ref = rows[target_r_idx]
                if is_new:
                    created_rows += 1
                else:
                    updated_rows += 1

                for c_offset, cell_text in enumerate(pasted_cells):
                    col_idx = c_start + c_offset
                    if col_idx >= len(cols):
                        warnings.append(
                            f"Ignored extra pasted column at index {col_idx}"
                        )
                        continue
                    col = cols[col_idx]
                    if col["type"] == "number" and cell_text.strip():
                        cleaned = cell_text.strip().replace(",", "").rstrip("%")
                        try:
                            float(cleaned)
                        except ValueError:
                            warnings.append(
                                f"Row {row_ref['id']} col '{col['name']}': invalid number '{cell_text}'"
                            )
                            continue
                    norm_v, changed = self._normalize_cell_value(
                        col, cell_text, auto_add_option=True
                    )
                    row_ref[col["name"]] = norm_v
                    schema_dirty = schema_dirty or changed

            if schema_dirty:
                schema["updated_at"] = now_iso()
                self._write_schema(db_dir, schema)
            self._write_csv_rows(db_dir, cols, rows)
            self._sync_db_to_index(db_dir, schema, rows)

            row_objs = [
                self._row_dict(db_dir, schema, r, idx) for idx, r in enumerate(rows)
            ]
            return {
                "updated_rows": updated_rows,
                "created_rows": created_rows,
                "warnings": warnings,
                "rows": row_objs,
            }

    # ------------------------------------------------------------------
    # Row Detail Page (databases/<db_id>/rows/<row_id>.md)
    # ------------------------------------------------------------------

    def _write_row_page_file(
        self,
        db_dir: Path,
        db_id: str,
        row_id: str,
        title: str,
        blocks: list[dict[str, Any]],
    ) -> Path:
        rows_dir = db_dir / "rows"
        rows_dir.mkdir(parents=True, exist_ok=True)
        row_md = rows_dir / f"{row_id}.md"
        stamp = now_iso()
        fm: dict[str, Any] = {
            "id": row_id,
            "title": title,
            "icon": "📄",
            "cover": None,
            "tags": [db_id],
            "font": "sans",
            "small_text": False,
            "full_width": False,
            "locked": False,
            "is_favorite": False,
            "parent_id": None,
            "order": 0,
            "created_at": stamp,
            "updated_at": stamp,
        }
        md_text = serialize_page(fm, blocks)
        # Preserve database_id in YAML frontmatter per §3.3
        md_text = md_text.replace(
            f"id: {row_id}\n",
            f"id: {row_id}\ndatabase_id: {db_id}\n",
            1,
        )
        atomic_write_text(row_md, md_text, tokens=self.tokens)
        return row_md

    def get_row_page(self, db_id: str, row_id: str) -> dict[str, Any]:
        with self._lock:
            db_dir, schema = self._find_db_dir(db_id)
            cols = schema.get("columns", [])
            rows = self._read_csv_rows(db_dir, cols)
            raw_row = next((r for r in rows if r["id"] == row_id), None)
            if raw_row is None:
                raise NotFoundError(
                    f"Row '{row_id}' not found in database '{db_id}'",
                    details={"database_id": db_id, "row_id": row_id},
                )
            title_col = cols[0]["name"] if cols else "Title"
            row_title = raw_row.get(title_col) or row_id
            row_md = db_dir / "rows" / f"{row_id}.md"
            if not row_md.is_file():
                self._write_row_page_file(db_dir, db_id, row_id, row_title, [])

            rel = row_md.relative_to(self.vault_path).as_posix()
            parsed = parse_page(row_md.read_text(encoding="utf-8"), rel)
            fm = dict(parsed["frontmatter"])
            blocks = parsed["blocks"]
            return {
                **fm,
                "id": row_id,
                "database_id": db_id,
                "title": fm.get("title") or row_title,
                "file_path": rel,
                "blocks": blocks,
                "word_count": word_count(blocks),
                "backlinks": [],
            }

    def update_row_page(
        self,
        db_id: str,
        row_id: str,
        *,
        blocks: list[dict[str, Any]],
        title: str | None = None,
        actor: str = "user",
    ) -> dict[str, Any]:
        with self._lock:
            db_dir, schema = self._find_db_dir(db_id)
            cols = schema.get("columns", [])
            rows = self._read_csv_rows(db_dir, cols)
            raw_row = next((r for r in rows if r["id"] == row_id), None)
            if raw_row is None:
                raise NotFoundError(
                    f"Row '{row_id}' not found in database '{db_id}'",
                    details={"database_id": db_id, "row_id": row_id},
                )

            title_col = cols[0]["name"] if cols else "Title"
            new_title = (
                title.strip()
                if title is not None and title.strip()
                else (raw_row.get(title_col) or row_id)
            )
            row_md = db_dir / "rows" / f"{row_id}.md"
            if row_md.is_file():
                self.safety.create_snapshot(
                    "db_row",
                    row_id,
                    row_md,
                    actor=actor,
                    reason="pre_row_page_update",
                )

            self._write_row_page_file(db_dir, db_id, row_id, new_title, blocks)

            if title is not None and cols:
                raw_row[title_col] = new_title
                self._write_csv_rows(db_dir, cols, rows)

            self._sync_db_to_index(db_dir, schema, rows)
            return self.get_row_page(db_id, row_id)

    def export_csv(self, db_id: str) -> str:
        with self._lock:
            db_dir, schema = self._find_db_dir(db_id)
            csv_path = db_dir / "data.csv"
            if not csv_path.is_file():
                cols = schema.get("columns", [])
                self._write_csv_rows(db_dir, cols, [])
            return csv_path.read_text(encoding="utf-8-sig")
