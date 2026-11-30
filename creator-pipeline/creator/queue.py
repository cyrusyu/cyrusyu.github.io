"""The approval queue: one JSON file per item, so it survives crashes and is easy to inspect."""
from __future__ import annotations

import json
import os
import time
import uuid
from pathlib import Path

PENDING, APPROVED, REJECTED, SCHEDULED, PUBLISHED, FAILED = (
    "pending", "approved", "rejected", "scheduled", "published", "failed")


class Queue:
    def __init__(self, folder: Path):
        self.folder = Path(folder)
        self.folder.mkdir(parents=True, exist_ok=True)

    def _path(self, item_id: str) -> Path:
        if not item_id.replace("-", "").isalnum():
            raise ValueError(f"bad item id {item_id!r}")
        return self.folder / f"{item_id}.json"

    def add(self, item: dict) -> dict:
        item = dict(item)
        item.setdefault("id", uuid.uuid4().hex[:12])
        item.setdefault("status", PENDING)
        item.setdefault("created", time.time())
        item.setdefault("results", {})
        self.save(item)
        return item

    def save(self, item: dict) -> None:
        path = self._path(item["id"])
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(item, indent=2))
        os.replace(tmp, path)  # atomic: a crash never leaves half an item

    def get(self, item_id: str) -> dict:
        return json.loads(self._path(item_id).read_text())

    def all(self, status: str | None = None) -> list[dict]:
        items = [json.loads(p.read_text()) for p in sorted(self.folder.glob("*.json"))]
        if status:
            items = [i for i in items if i["status"] == status]
        return sorted(items, key=lambda i: i["created"])

    def update(self, item_id: str, **fields) -> dict:
        item = self.get(item_id)
        item.update(fields)
        self.save(item)
        return item
