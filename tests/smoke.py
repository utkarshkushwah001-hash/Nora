import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time

import httpx

root = Path(__file__).resolve().parents[1]


def check(client):
    def call(method, path, status=200, token=None, data=None, headers=None):
        headers = dict(headers or {})
        if token:
            headers["Authorization"] = f"Bearer {token}"
        result = client.request(method, path, headers=headers, json=data)
        assert result.status_code == status, (method, path, result.status_code, result.text)
        return result

    call("GET", "/")
    call("GET", "/app.js")
    assert call("GET", "/settings").json()["name"] == "Guest"
    call("GET", "/settings", 401, token="dev")
    for headers in ({"Host": "example.net"}, {"Origin": "https://example.net"}, {"X-Forwarded-For": "127.0.0.1"}):
        call("GET", "/settings", 401, headers=headers)
    guest = call("POST", "/conversations", data={"title": "Local guest chat"}).json()["id"]
    call("GET", f"/conversations/{guest}")
    call("POST", "/chat/stream", data={"conversation_id": guest, "content": "Hi"})
    users = [{"email": f"{name.lower()}@example.com", "name": name, "password": "test password"} for name in ["Alex", "Riley"]]
    for user in users:
        call("POST", "/auth/register", data=user)
        call("POST", "/auth/register", 409, data=user)
    a, b = [call("POST", "/auth/login", data=user).json()["token"] for user in users]
    assert a != b, "Both logins returned the same token"
    for token, user in zip((a, b), users):
        actual = call("GET", "/settings", token=token).json()
        assert actual["email"] == user["email"], (actual, user["email"])
        call("GET", f"/conversations/{guest}", 404, token=token)
    call("POST", "/auth/login", 401, data={**users[0], "password": "wrong password"})
    call("PATCH", "/settings", token=a, data={"memory_enabled": False, "id": 2, "email": users[1]["email"]})
    settings = call("GET", "/settings", token=a).json()
    assert settings["email"] == users[0]["email"] and settings["memory_enabled"] is False
    assert call("GET", "/settings", token=b).json()["memory_enabled"] is True
    call("POST", "/memories", 403, token=a, data={"content": "private"})
    memory = call("POST", "/memories", token=b, data={"content": "private"}).json()["id"]
    assert not call("GET", "/memories", token=a).json()
    call("DELETE", f"/memories/{memory}", 404, token=a)
    call("DELETE", f"/memories/{memory}", token=b)
    cid = call("POST", "/conversations", token=a, data={}).json()["id"]
    call("GET", f"/conversations/{cid}", 404)
    assert not call("GET", "/conversations", token=b).json()
    call("GET", f"/conversations/{cid}", 404, token=b)
    call("POST", "/chat/stream", 404, token=b, data={"conversation_id": cid, "content": "Hello"})
    stream = call("POST", "/chat/stream?persist_user=false", token=a, data={
        "conversation_id": cid, "content": "I am learning Spanish"
    })
    chunks = [json.loads(event[6:]) for event in stream.text.split("\n\n") if event.startswith("data: ")]
    messages = call("GET", f"/conversations/{cid}", token=a).json()["messages"]
    assert len(messages) == 2 and messages[0]["role"] == "user"
    assert " " in "".join(chunks) and "".join(chunks) == messages[1]["content"]
    assert f"id: {messages[1]['id']}\nevent: done" in stream.text
    feedback = {"message_id": messages[1]["id"], "rating": 1}
    call("POST", "/feedback", 404, token=b, data=feedback)
    call("POST", "/feedback", token=a, data=feedback)
    spare = call("POST", "/conversations", token=a, data={"title": "Keep this chat"}).json()["id"]
    call("DELETE", f"/conversations/{cid}", 404, token=b)
    call("GET", f"/conversations/{cid}", token=a)
    call("DELETE", f"/conversations/{cid}", token=a)
    call("GET", f"/conversations/{cid}", 404, token=a)
    call("DELETE", f"/conversations/{cid}", 404, token=a)
    assert [item["id"] for item in call("GET", "/conversations", token=a).json()] == [spare]
    assert [item["id"] for item in call("GET", "/conversations").json()] == [guest]
    call("DELETE", f"/conversations/{guest}")


with tempfile.TemporaryDirectory() as temp:
    sandbox = Path(temp)
    shutil.copytree(root / "frontend", sandbox / "frontend")
    shutil.copytree(root / "backend", sandbox / "backend", ignore=shutil.ignore_patterns("__pycache__", ".env", "*.db"))
    shutil.copy2(root / "local-server.mjs", sandbox)
    env = {**os.environ, "AI_PROVIDER": "mock", "NORA_LOCAL_GUEST": "1", "DATABASE_URL": f"sqlite:///{sandbox / 'test.db'}", "APP_SECRET": "smoke-test"}
    for name, command in [
        ("Node", ["node", str(sandbox / "local-server.mjs")]),
    ]:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        process = subprocess.Popen(command, cwd=sandbox, env={**env, "PORT": str(port)}, stdout=subprocess.DEVNULL)
        try:
            with httpx.Client(base_url=f"http://127.0.0.1:{port}", timeout=10, trust_env=False) as client:
                for _ in range(100):
                    assert process.poll() is None, f"{name} stopped during startup"
                    try:
                        if client.get("/health").is_success:
                            break
                    except httpx.ConnectError:
                        pass
                    time.sleep(0.1)
                else:
                    raise AssertionError(f"{name} health check timed out")
                check(client)
                print(f"{name}: startup, auth, isolation, settings, memories, SSE and feedback passed", flush=True)
        finally:
            process.terminate()
            process.wait(timeout=10)

    from fastapi.testclient import TestClient

    os.environ.update(env)
    sys.path.insert(0, str(sandbox))
    from backend.main import app, engine, Feedback, Message, SessionLocal

    with TestClient(app, base_url="http://127.0.0.1", client=("127.0.0.1", 50000)) as client:
        assert client.get("/health").is_success
        check(client)
        print("FastAPI: startup, auth, isolation, settings, memories, SSE and feedback passed", flush=True)
        assert client.get("/admin/learning").status_code == 403
    with TestClient(app, base_url="http://127.0.0.1", client=("203.0.113.9", 50000)) as client:
        assert client.get("/settings").status_code == 401
    from unittest.mock import patch
    from backend import main
    async def unavailable(*args, **kwargs):
        raise RuntimeError("synthetic provider failure")
        yield
    with TestClient(app, base_url="http://127.0.0.1", client=("127.0.0.1", 50000)) as client:
        cid = client.post("/conversations", json={}).json()["id"]
        client.post("/chat/stream", json={"conversation_id": cid, "content": "Hello"})
        path = f"/conversations/{cid}"
        before = client.get(path).json()["messages"]
        with patch.object(main.provider, "stream", unavailable):
            response = client.post(path + "/regenerate")
        assert "event: error" in response.text and "event: done" not in response.text
        assert client.get(path).json()["messages"] == before
        assert "event: done" in client.post(path + "/regenerate").text
        assert len(client.get(path).json()["messages"]) == 2
        client.delete(path)
    print("Regeneration preserved the original answer on failure and replaced it on success")
    from sqlalchemy import select
    with SessionLocal() as session:
        assert session.scalars(select(Feedback)).first() is None
        assert session.scalars(select(Message)).first() is None
    data = json.loads((sandbox / ".nora-local-data.json").read_text(encoding="utf-8"))
    assert not data["messages"] and not data["feedback"]
    print("Both runtimes: conversation deletion and dependent cleanup passed")
    engine.dispose()

with tempfile.TemporaryDirectory() as temp:
    sandbox = Path(temp)
    shutil.copy2(root / "local-server.mjs", sandbox)
    data = sandbox / ".nora-local-data.json"
    data.write_text("{broken", encoding="utf-8")
    result = subprocess.run(["node", str(sandbox / "local-server.mjs")], capture_output=True, timeout=5)
    assert result.returncode != 0 and b"Restore a readable backup" in result.stderr
    assert data.read_text(encoding="utf-8") == "{broken"
    print("Unreadable local data preserved")
