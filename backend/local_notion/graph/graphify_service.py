"""Graphify 0.9.124 Knowledge Graph builder, GraphRAG retriever, and path finder."""

from __future__ import annotations

import json
import threading
import time
from pathlib import Path
from typing import Any

import networkx as nx
from graphify.analyze import god_nodes as compute_god_nodes
from graphify.build import build_from_json
from graphify.cluster import cluster as cluster_graph
from graphify.export import to_json as export_graph_json
from graphify.extract import collect_files, extract as extract_files
from graphify.serve import _query_graph_text

from ..storage.database import DatabaseStore
from ..storage.fts_index import FtsIndex
from ..storage.markdown import extract_mentions, now_iso
from ..storage.mounts import MountManager
from ..storage.vault import VaultStore


class GraphifyService:
    """Builds and queries <vault>/.local-notion/graphify-out/graph.json using graphifyy 0.9.124."""

    def __init__(
        self,
        vault_path: Path,
        *,
        vault_store: VaultStore,
        db_store: DatabaseStore,
        mount_manager: MountManager,
        fts_index: FtsIndex,
    ) -> None:
        self.vault_path = Path(vault_path).resolve()
        self.out_dir = self.vault_path / ".local-notion" / "graphify-out"
        self.out_dir.mkdir(parents=True, exist_ok=True)
        self.graph_file = self.out_dir / "graph.json"
        self.meta_file = self.out_dir / "manifest.json"
        self._lock = threading.RLock()
        self.vault_store = vault_store
        self.db_store = db_store
        self.mount_manager = mount_manager
        self.fts_index = fts_index

    def rebuild(self) -> dict[str, Any]:
        t0 = time.perf_counter()
        with self._lock:
            self.out_dir.mkdir(parents=True, exist_ok=True)

            # 1. Run official graphifyy collect_files + extract over vault pages & meetings
            candidate_files: list[Path] = []
            for sub in ("pages", "meetings"):
                d = self.vault_path / sub
                if d.is_dir():
                    try:
                        candidate_files.extend(collect_files(d))
                    except Exception:
                        candidate_files.extend(sorted(d.rglob("*.md")))

            extraction: dict[str, Any] = {"nodes": [], "links": []}
            if candidate_files:
                try:
                    extraction = extract_files(
                        candidate_files,
                        cache_root=self.out_dir / "cache",
                        root=self.vault_path,
                        parallel=False,
                    )
                except Exception:
                    extraction = {"nodes": [], "links": []}

            nodes_by_id: dict[str, dict[str, Any]] = {}
            for n in extraction.get("nodes", []):
                nid = str(n.get("id") or "")
                if nid:
                    nodes_by_id[nid] = dict(n)

            links: list[dict[str, Any]] = list(
                extraction.get("links") or extraction.get("edges") or []
            )

            # 2. Augment with canonical Workspace entities (Pages, Databases, Rows, Meetings, Mounts)
            pages = self.vault_store.list_pages()
            title_to_page_id = {str(p["title"]).strip().lower(): p["id"] for p in pages}
            stem_to_page_id = {Path(p["file_path"]).stem.lower(): p["id"] for p in pages}

            for p in pages:
                pid = p["id"]
                nodes_by_id[pid] = {
                    "id": pid,
                    "label": p["title"],
                    "type": "page",
                    "entity_type": "page",
                    "source_file": p["file_path"],
                }
                if p.get("parent_id"):
                    links.append(
                        {
                            "source": p["parent_id"],
                            "target": pid,
                            "relation": "parent_of",
                            "confidence": "EXTRACTED",
                        }
                    )
                detail = self.vault_store.get_page(pid)
                for m in extract_mentions(detail["blocks"]):
                    target_id = m.get("page_id")
                    if not target_id and m.get("title"):
                        key = str(m["title"]).strip().lower()
                        target_id = title_to_page_id.get(key) or stem_to_page_id.get(key)
                    if target_id and target_id != pid:
                        links.append(
                            {
                                "source": pid,
                                "target": target_id,
                                "relation": "mentions",
                                "confidence": "EXTRACTED",
                            }
                        )

            for db_sum in self.db_store.list_databases():
                db_id = db_sum["id"]
                nodes_by_id[db_id] = {
                    "id": db_id,
                    "label": db_sum["name"],
                    "type": "database",
                    "entity_type": "database",
                    "source_file": f"{db_sum['dir_path']}/_schema.json",
                }
                db_detail = self.db_store.get_database(db_id)
                for r in db_detail["rows"]:
                    rid = r["id"]
                    nodes_by_id[rid] = {
                        "id": rid,
                        "label": r["title"],
                        "type": "db_row",
                        "entity_type": "db_row",
                        "source_file": r.get("detail_file_path")
                        or f"{db_sum['dir_path']}/data.csv",
                    }
                    links.append(
                        {
                            "source": db_id,
                            "target": rid,
                            "relation": "contains_row",
                            "confidence": "EXTRACTED",
                        }
                    )

            meetings_root = self.vault_path / "meetings"
            if meetings_root.is_dir():
                for mtg_dir in sorted(p for p in meetings_root.iterdir() if p.is_dir()):
                    mf = mtg_dir / "meta.json"
                    if not mf.is_file():
                        continue
                    try:
                        mdata = json.loads(mf.read_text(encoding="utf-8"))
                    except ValueError:
                        continue
                    mid = str(mdata.get("id") or mtg_dir.name)
                    rel_dir = mtg_dir.relative_to(self.vault_path).as_posix()
                    nodes_by_id[mid] = {
                        "id": mid,
                        "label": mdata.get("title") or mid,
                        "type": "meeting",
                        "entity_type": "meeting",
                        "source_file": f"{rel_dir}/transcript.md",
                    }
                    if mdata.get("target_db_id") and mdata["target_db_id"] in nodes_by_id:
                        links.append(
                            {
                                "source": mid,
                                "target": mdata["target_db_id"],
                                "relation": "pushes_tasks_to",
                                "confidence": "EXTRACTED",
                            }
                        )

            for mnt in self.mount_manager.list_mounts():
                if not mnt.include_in_graphify:
                    continue
                nodes_by_id[mnt.id] = {
                    "id": mnt.id,
                    "label": mnt.label,
                    "type": "mount",
                    "entity_type": "mount",
                    "source_file": mnt.absolute_path,
                }
                with self.fts_index._lock, self.fts_index._connect() as conn:
                    mfiles = conn.execute(
                        "SELECT id, relative_path, absolute_path FROM mounted_files_meta WHERE mount_id = ?",
                        (mnt.id,),
                    ).fetchall()
                for mf_row in mfiles:
                    fid = mf_row["id"]
                    nodes_by_id[fid] = {
                        "id": fid,
                        "label": Path(mf_row["relative_path"]).name,
                        "type": "mounted_file",
                        "entity_type": "mounted_file",
                        "source_file": mf_row["absolute_path"],
                    }
                    links.append(
                        {
                            "source": mnt.id,
                            "target": fid,
                            "relation": "contains_file",
                            "confidence": "EXTRACTED",
                        }
                    )

            # Ensure non-empty graph even on completely blank vault
            if not nodes_by_id:
                nodes_by_id["ws_default"] = {
                    "id": "ws_default",
                    "label": "Local Notion+ Workspace",
                    "type": "workspace",
                    "entity_type": "workspace",
                    "source_file": ".local-notion/config.json",
                }

            combined_extraction = {
                "nodes": list(nodes_by_id.values()),
                "links": links,
                "edges": links,
            }

            try:
                g = build_from_json(combined_extraction, directed=False, root=self.vault_path)
            except Exception:
                g = nx.Graph()

            for nid, ndata in nodes_by_id.items():
                if nid not in g:
                    g.add_node(nid, **ndata)
                else:
                    for k, v in ndata.items():
                        g.nodes[nid].setdefault(k, v)
            for lk in links:
                s, t = lk.get("source"), lk.get("target")
                if s in g and t in g and s != t:
                    g.add_edge(s, t, relation=lk.get("relation", "links_to"), weight=1.0)

            try:
                communities_map = cluster_graph(g) if len(g.nodes) > 0 else {0: []}
            except Exception:
                communities_map = {0: [str(n) for n in g.nodes]}
            if not communities_map and len(g.nodes) > 0:
                communities_map = {0: [str(n) for n in g.nodes]}

            try:
                gods = compute_god_nodes(g, top_n=10) if len(g.nodes) > 0 else []
            except Exception:
                gods = []

            try:
                export_graph_json(g, communities_map, str(self.graph_file), force=True)
            except Exception:
                pass

            node_to_comm: dict[str, int] = {}
            comm_list: list[dict[str, Any]] = []
            for cid, members in communities_map.items():
                int_cid = int(cid)
                for m in members:
                    node_to_comm[str(m)] = int_cid
                lead_label = (
                    g.nodes[members[0]].get("label", str(members[0]))
                    if members and members[0] in g
                    else f"Cluster {int_cid}"
                )
                comm_list.append(
                    {
                        "id": int_cid,
                        "label": f"Community {int_cid}: {lead_label}",
                        "size": len(members),
                        "members": [str(m) for m in members],
                    }
                )

            serialized_nodes: list[dict[str, Any]] = []
            for nid, attrs in g.nodes(data=True):
                sid = str(nid)
                serialized_nodes.append(
                    {
                        "id": sid,
                        "label": str(attrs.get("label") or sid),
                        "entity_type": str(
                            attrs.get("entity_type") or attrs.get("type") or "concept"
                        ),
                        "community_id": node_to_comm.get(sid, 0),
                        "degree": int(g.degree(nid)),
                        "source_path": str(attrs.get("source_file") or ""),
                    }
                )

            serialized_edges: list[dict[str, Any]] = []
            for u, v, eattrs in g.edges(data=True):
                serialized_edges.append(
                    {
                        "source": str(u),
                        "target": str(v),
                        "relation_type": str(eattrs.get("relation") or "related_to"),
                        "weight": float(eattrs.get("weight") or 1.0),
                    }
                )

            built_at = now_iso()
            canonical_payload = {
                "directed": False,
                "nodes": serialized_nodes,
                "links": serialized_edges,
                "edges": serialized_edges,
                "communities": comm_list,
                "god_nodes": gods,
                "last_built_at": built_at,
            }
            self.graph_file.write_text(
                json.dumps(canonical_payload, indent=2, ensure_ascii=False),
                encoding="utf-8",
            )
            duration_ms = int(round((time.perf_counter() - t0) * 1000))
            manifest = {
                "nodes_count": len(serialized_nodes),
                "edges_count": len(serialized_edges),
                "communities_count": len(comm_list),
                "last_built_at": built_at,
                "duration_ms": duration_ms,
            }
            self.meta_file.write_text(
                json.dumps(manifest, indent=2, ensure_ascii=False),
                encoding="utf-8",
            )
            return {
                "nodes_count": len(serialized_nodes),
                "edges_count": len(serialized_edges),
                "communities_count": len(comm_list),
                "duration_ms": duration_ms,
            }

    def _load_or_build(self) -> dict[str, Any]:
        with self._lock:
            if not self.graph_file.is_file():
                self.rebuild()
            raw = json.loads(self.graph_file.read_text(encoding="utf-8"))
            if "edges" not in raw and "links" in raw:
                raw["edges"] = raw["links"]
            raw.setdefault("communities", [])
            raw.setdefault("god_nodes", [])
            raw.setdefault("last_built_at", now_iso())
            return raw

    def _to_nx(self, data: dict[str, Any]) -> nx.Graph:
        g = nx.Graph()
        for n in data.get("nodes", []):
            g.add_node(n["id"], **n)
        for e in data.get("edges", []):
            s = e.get("source")
            t = e.get("target")
            if s and t:
                g.add_edge(s, t, **e)
        return g

    def get_graph(self, community_id: int | None = None) -> dict[str, Any]:
        data = self._load_or_build()
        nodes = data.get("nodes", [])
        edges = data.get("edges", [])
        if community_id is not None:
            nodes = [n for n in nodes if int(n.get("community_id", -1)) == int(community_id)]
            keep = {n["id"] for n in nodes}
            edges = [e for e in edges if e.get("source") in keep and e.get("target") in keep]
        return {
            "nodes": nodes,
            "edges": edges,
            "communities": data.get("communities", []),
            "god_nodes": data.get("god_nodes", []),
            "last_built_at": data.get("last_built_at"),
        }

    def query(self, q: str, top_k: int = 10) -> dict[str, Any]:
        data = self._load_or_build()
        g = self._to_nx(data)
        q_low = (q or "").strip().lower()
        safe_k = max(1, min(int(top_k), 50))

        scored: list[tuple[int, dict[str, Any]]] = []
        for n in data.get("nodes", []):
            label_low = str(n.get("label") or "").lower()
            nid_low = str(n.get("id") or "").lower()
            score = 0
            if not q_low:
                score = 1 + int(n.get("degree") or 0)
            elif q_low == label_low or q_low == nid_low:
                score = 100 + int(n.get("degree") or 0)
            elif q_low in label_low or q_low in nid_low:
                score = 50 + int(n.get("degree") or 0)
            else:
                for tok in q_low.split():
                    if len(tok) >= 2 and (tok in label_low or tok in nid_low):
                        score += 15
            if score > 0:
                scored.append((score, n))

        scored.sort(key=lambda pair: pair[0], reverse=True)
        matched_nodes = [n for _, n in scored[:safe_k]]
        if not matched_nodes and data.get("nodes"):
            matched_nodes = sorted(
                data["nodes"], key=lambda x: int(x.get("degree") or 0), reverse=True
            )[: min(3, len(data["nodes"]))]

        seed_ids = {n["id"] for n in matched_nodes}
        expanded_ids = set(seed_ids)
        for sid in list(seed_ids):
            if sid in g:
                for nbr in g.neighbors(sid):
                    if len(expanded_ids) < safe_k * 2:
                        expanded_ids.add(str(nbr))

        out_nodes = [n for n in data.get("nodes", []) if n["id"] in expanded_ids][:safe_k]
        keep_ids = {n["id"] for n in out_nodes}
        out_edges = [
            e
            for e in data.get("edges", [])
            if e.get("source") in keep_ids and e.get("target") in keep_ids
        ]

        summary = ""
        try:
            summary = _query_graph_text(g, q or "overview", token_budget=600)
        except Exception:
            labels = ", ".join(n["label"] for n in out_nodes[:5])
            summary = f"Matched {len(out_nodes)} graph nodes: {labels}"

        return {"nodes": out_nodes, "edges": out_edges, "summary": summary}

    def shortest_path(self, source: str, target: str) -> dict[str, Any]:
        data = self._load_or_build()
        g = self._to_nx(data)

        def _resolve_node(query_str: str) -> str | None:
            if query_str in g:
                return query_str
            low = query_str.strip().lower()
            for nid, attrs in g.nodes(data=True):
                if str(attrs.get("label") or "").lower() == low:
                    return str(nid)
            for nid, attrs in g.nodes(data=True):
                if low in str(attrs.get("label") or "").lower():
                    return str(nid)
            return None

        src_id = _resolve_node(source)
        dst_id = _resolve_node(target)
        if src_id is None or dst_id is None:
            return {"path_nodes": [], "path_edges": []}

        try:
            id_seq = nx.shortest_path(g, source=src_id, target=dst_id)
        except (nx.NetworkXNoPath, nx.NodeNotFound):
            return {"path_nodes": [], "path_edges": []}

        node_lookup = {n["id"]: n for n in data.get("nodes", [])}
        path_nodes = [node_lookup[nid] for nid in id_seq if nid in node_lookup]
        path_edges: list[dict[str, Any]] = []
        for idx in range(len(id_seq) - 1):
            u, v = id_seq[idx], id_seq[idx + 1]
            eattrs = g.get_edge_data(u, v) or {}
            path_edges.append(
                {
                    "source": u,
                    "target": v,
                    "relation_type": str(eattrs.get("relation_type") or "related_to"),
                    "weight": float(eattrs.get("weight") or 1.0),
                }
            )
        return {"path_nodes": path_nodes, "path_edges": path_edges}

    def augment_search_results(
        self,
        fts_results: list[dict[str, Any]],
        query: str,
        limit: int = 30,
    ) -> list[dict[str, Any]]:
        data = self._load_or_build()
        g = self._to_nx(data)
        node_lookup = {n["id"]: n for n in data.get("nodes", [])}

        augmented: list[dict[str, Any]] = []
        seen_ids: set[str] = set()
        for r in fts_results:
            rc = dict(r)
            rc["graph_hops"] = 0
            augmented.append(rc)
            seen_ids.add(rc["doc_id"])

        for r in list(fts_results):
            did = r["doc_id"]
            if did in g:
                for nbr in g.neighbors(did):
                    nid = str(nbr)
                    if nid in seen_ids or len(augmented) >= limit:
                        continue
                    nmeta = node_lookup.get(nid)
                    if not nmeta:
                        continue
                    etypes = {"page", "db_row", "meeting", "mounted_file"}
                    etype = nmeta.get("entity_type") or "page"
                    if etype not in etypes:
                        continue
                    seen_ids.add(nid)
                    augmented.append(
                        {
                            "doc_id": nid,
                            "doc_type": etype,
                            "title": nmeta.get("label") or nid,
                            "snippet": f"Graph neighbor of {r['title']}",
                            "source_path": nmeta.get("source_path") or "",
                            "score": max(0.1, float(r.get("score") or 1.0) * 0.5),
                            "graph_hops": 1,
                        }
                    )
        return augmented[:limit]
