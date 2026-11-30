from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import yaml


@dataclass
class Config:
    raw: dict
    root: Path  # folder that holds config.yaml; relative paths resolve against it

    def get(self, dotted: str, default=None):
        node = self.raw
        for part in dotted.split("."):
            if not isinstance(node, dict) or part not in node:
                return default
            node = node[part]
        return node

    def path(self, dotted: str, default: str | None = None) -> Path:
        value = self.get(dotted, default)
        p = Path(value)
        return p if p.is_absolute() else (self.root / p)

    @property
    def workspace(self) -> Path:
        return self.path("workspace", "./workspace")

    def dirs(self) -> dict[str, Path]:
        ws = self.workspace
        d = {
            "inbox": ws / "inbox",
            "processed": ws / "processed",
            "work": ws / "work",
            "queue": ws / "queue",
            "ready": ws / "ready",
        }
        for p in d.values():
            p.mkdir(parents=True, exist_ok=True)
        return d


def load(path: str | Path = "config.yaml") -> Config:
    path = Path(path).resolve()
    if not path.exists():
        raise SystemExit(f"{path} not found. Copy config.example.yaml to config.yaml and fill it in.")
    with open(path) as f:
        raw = yaml.safe_load(f) or {}
    return Config(raw=raw, root=path.parent)
