"""Pydantic request and response schemas for Local Notion+ API."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class ErrorDetail(BaseModel):
    code: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class ErrorResponse(BaseModel):
    error: ErrorDetail


class HealthResponse(BaseModel):
    status: str
    vault_path: str
    fts5: bool
    sqlite_version: str
    openjarvis_version: str
    graphify_version: str
    mock_ai: bool
