# Repository Collaboration & Ownership Rules

This repository is actively developed by two contributors using separate Antigravity instances:
- **Rishik**: Backend, state machine, safety/privacy gates, RAG, tools, evals, and tests.
- **Ninaad**: Frontend UI/UX (`frontend/`).

Both agents MUST follow these rules to prevent merge conflicts and accidental overwrites.

## 1. Strict Directory Ownership
- **Frontend Agent (Ninaad's Antigravity)**
  - **Owns:** `frontend/`
  - **Do NOT modify:** `backend/`, `evals/`, `tests/`, `docs/`, `requirements.txt`, `pyproject.toml`, `Dockerfile` unless the user explicitly asks for a cross-stack change.
  - **API Contract:** Treat all REST and WebSocket endpoints in `backend/main.py` (`/api/*`, `/ws/voice/{journey_id}`, `/ws/supervisor`) as stable backend contracts. If a new endpoint or payload field is needed, propose the schema to the user instead of editing `backend/` unilaterally.

- **Backend Agent (Rishik's Antigravity)**
  - **Owns:** `backend/`, `evals/`, `tests/`, `docs/`
  - **Do NOT modify:** `frontend/` while frontend work is in progress unless the user explicitly asks for a frontend change.
  - **Static Serving Compatibility:** Keep `backend/main.py` compatible with serving `frontend/` at `/` and `/static` (and keep CORS enabled for local frontend dev servers). Do not change existing REST/WS response keys without noting a breaking change.

## 2. Git & Branch Hygiene
- **Separate Branches:** Work on dedicated branches rather than committing directly to `main` simultaneously:
  - Frontend work: `feat/frontend-*` (e.g. `feat/frontend-ui`)
  - Backend work: `feat/backend-*` (e.g. `feat/backend-api`)
- **Never rewrite shared history:** Do not run `git push --force`, `git reset --hard` on shared branches, or discard untracked/modified files you did not create.
- **Sync before editing:** Run `git status` and `git pull --rebase` (on your branch / from `main`) before starting a new feature so you are not working off stale code.
- **Keep generated/local files untracked:** Never commit `data/*.db`, `.env`, `node_modules/`, `__pycache__/`, or `.pytest_cache/`.

## 3. Shared Verification
- Run `pytest -v` after any `backend/`, `evals/`, or `tests/` edit and ensure all tests pass before committing.
- Ensure the frontend starts and connects cleanly against `uvicorn backend.main:app --reload --port 8000` without console or WebSocket errors.
