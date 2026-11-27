"""Grounded hospital knowledge retrieval using TF-IDF + lexical tag scoring.

Prevents hallucination by refusing to fabricate answers when confidence falls below
the configured similarity threshold.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from backend.config import settings


KB_PATH = Path(__file__).resolve().parent / "knowledge_base.json"


@dataclass
class KnowledgeHit:
    kb_id: str
    title: str
    category: str
    score: float
    content_en: str
    content_hi: str


@dataclass
class RetrievalResult:
    grounded: bool
    hits: list[KnowledgeHit]
    best_score: float


class HospitalKnowledgeBase:
    def __init__(self, kb_path: Path = KB_PATH) -> None:
        with kb_path.open("r", encoding="utf-8") as f:
            self.entries: list[dict[str, Any]] = json.load(f)

        self._corpus = [
            f"{e['title']} {' '.join(e['tags'])} {e['content_en']} {e['content_hi']}"
            for e in self.entries
        ]
        self._vectorizer = TfidfVectorizer(
            lowercase=True,
            ngram_range=(1, 2),
            stop_words="english",
        )
        self._matrix = self._vectorizer.fit_transform(self._corpus)

    def search(self, query: str, top_k: int = 3, min_score: float | None = None) -> RetrievalResult:
        cleaned = (query or "").strip()
        if not cleaned:
            return RetrievalResult(grounded=False, hits=[], best_score=0.0)

        threshold = min_score if min_score is not None else settings.rag_min_confidence
        q_vec = self._vectorizer.transform([cleaned])
        tfidf_scores = cosine_similarity(q_vec, self._matrix)[0]

        q_tokens = set(re.findall(r"[a-z0-9]+", cleaned.lower()))
        scored: list[tuple[float, dict[str, Any]]] = []
        for idx, entry in enumerate(self.entries):
            base = float(tfidf_scores[idx])
            tags = {t.lower() for t in entry.get("tags", [])}
            title_tokens = set(re.findall(r"[a-z0-9]+", entry["title"].lower()))
            tag_overlap = sum(
                1
                for t in tags
                if (" " in t and t in cleaned.lower()) or (t in q_tokens)
            )
            title_overlap = len(q_tokens & title_tokens)
            combined = base + min(0.20, 0.05 * tag_overlap) + min(0.15, 0.05 * title_overlap)
            scored.append((round(float(combined), 4), entry))

        scored.sort(key=lambda x: x[0], reverse=True)
        top = scored[:top_k]
        best_score = top[0][0] if top else 0.0

        hits = [
            KnowledgeHit(
                kb_id=e["id"],
                title=e["title"],
                category=e["category"],
                score=s,
                content_en=e["content_en"],
                content_hi=e["content_hi"],
            )
            for s, e in top
            if s >= threshold
        ]
        return RetrievalResult(grounded=len(hits) > 0, hits=hits, best_score=best_score)

    def get_by_id(self, kb_id: str) -> dict[str, Any] | None:
        for e in self.entries:
            if e["id"] == kb_id:
                return e
        return None


knowledge_base = HospitalKnowledgeBase()
