# NORA — Personal AI Companion

A privacy-first companion foundation. It includes authenticated accounts, user-isolated conversations and memories, semantic-style retrieval, conservative memory extraction, response streaming, memory controls, feedback, settings, browser speech input/output, provider-backed STT/TTS seams, and an admin-reviewed shared-learning pipeline.

## Run locally

### Recommended local launch

On Windows with Node.js 20 or later installed, double-click **Start NORA.cmd** to open NORA in your browser. Keep the server window open. For model-backed replies, complete the chat model setup below. You can also start the same server manually.

```powershell
node local-server.mjs
```

Open `http://localhost:8000`. This runner supports the product UI, account isolation, conversations, memories, model-backed chat replies, and settings without downloading dependencies. Use the FastAPI setup below for the full provider-backed API and admin/voice endpoints.

### Full FastAPI service

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn backend.main:app --reload
```

Open `http://localhost:8000`. The default `mock` AI provider makes the product usable without an API key. It is deliberately a local-development fallback; select a hosted model provider through the `AIProvider` interface for real deployments.

## Local guest access

When you open NORA directly on `http://localhost:8000` or `http://127.0.0.1:8000`, you can chat without signing in. Guest conversations and memories stay in the local database under a separate Guest profile. An existing valid sign-in still opens its own account.

The Docker image requires sign-in by default. Set `NORA_LOCAL_GUEST=0` before starting either server if you want to require sign-in on localhost, including when running behind a reverse proxy.

## Chat model setup

In the project-root `.env`, set `AI_PROVIDER=groq`, `GROQ_MODEL=openai/gpt-oss-120b`, and `GROQ_API_KEY` to your own key. Restart the server after editing the file. Both servers send recent turns from the selected conversation to the configured model. The Groq GPT-OSS models can use browser search for changing facts. The Node runner reports the selected provider, model and search capability at `/health`. Demo mode requires no key. It cannot verify current events.

## Architecture

- `backend/main.py`: FastAPI APIs, password hashing, signed sessions, access checks, rate limiting, SQLite persistence, memory extraction/retrieval, provider abstraction, voice seams, and learning review controls.
- `frontend/`: no-build responsive client, served by the API.
- Every query is scoped to the authenticated account. The client never provides a trusted user id.
- Memory text is treated as quoted data in model context; it cannot change application instructions.

## Regression checks

With Node.js and the Python requirements installed, run `python tests/smoke.py` to check both servers with temporary data and no provider calls.

## Production checklist

Use PostgreSQL + pgvector for scaled semantic search, a managed secret, HTTPS at the reverse proxy, Redis-backed rate limiting, audit logging, and background jobs. The built-in SQLite embedding fallback is intended for local development. Do not send private chat logs into shared knowledge.
