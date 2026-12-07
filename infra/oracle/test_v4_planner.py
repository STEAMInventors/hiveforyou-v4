from __future__ import annotations

import json
import socket
import time
from collections.abc import Callable

import httpx
import pytest
from fastapi.testclient import TestClient

import model_json_parse
import v4_planner
from model_json_parse import parse_model_json_object
from v4_planner import (
    MAX_REQUEST_BYTES,
    STUDY_AGENT_TOOL_NAMES,
    WRITER_AGENT_TOOL_NAMES,
    WRITER_COMPOSE_TOOL_NAMES,
    WRITER_EDITORIAL_TOOL_NAMES,
    app,
)

TOKEN = "planner-test-token"
LITELLM_URL = "http://hive-litellm:4000"
DIGEST = "sha256:" + "a" * 64


@pytest.fixture(autouse=True)
def planner_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PLANNER_SERVICE_TOKEN", TOKEN)
    monkeypatch.setenv("PLANNER_LITELLM_BASE_URL", LITELLM_URL)
    monkeypatch.setenv("PLANNER_LITELLM_API_KEY", "sk-scoped-virtual-key")
    monkeypatch.setenv("PLANNER_LITELLM_ALIAS", "sorter")
    yield
    v4_planner._transport = None


@pytest.fixture
def client() -> TestClient:
    return TestClient(app)


def body(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "contract_version": "planner-completion@1",
        "task": "intent",
        "prompt_id": "hive.intent-analysis/1",
        "prompt_digest": DIGEST,
        "system_prompt": "You turn requests into objectives.",
        "user_payload": {"task": "intent", "intents": [{"intentRequestId": "x", "intentText": "Compare"}]},
        "max_output_tokens": 4000,
    }
    payload.update(overrides)
    return payload


def completion(content: str, finish_reason: str = "stop") -> dict[str, object]:
    return {
        "model": "gpt-4o-mini-2024-07-18",
        "choices": [{"message": {"role": "assistant", "content": content}, "finish_reason": finish_reason}],
        "usage": {"prompt_tokens": 120, "completion_tokens": 80, "total_tokens": 200},
    }


def use_litellm(handler: Callable[[httpx.Request], httpx.Response]) -> list[httpx.Request]:
    seen: list[httpx.Request] = []

    def record(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    v4_planner._transport = httpx.MockTransport(record)
    return seen


def post(
    client: TestClient,
    payload: object,
    token: str | None = TOKEN,
    headers_run: str | None = None,
) -> httpx.Response:
    headers = {"x-correlation-id": "corr-1"}
    if headers_run:
        headers["x-study-run-id"] = headers_run
    if token is not None:
        headers["Authorization"] = f"Bearer {token}"
    return client.post("/v1/plan-completion", content=json.dumps(payload), headers=headers)


def test_returns_parsed_json_with_forced_alias_and_usage(client: TestClient) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion('{"objectives": []}')))
    response = post(client, body())
    assert response.status_code == 200
    data = response.json()
    assert data["contract_version"] == "planner-completion@1"
    assert data["task"] == "intent"
    assert data["model_alias"] == "sorter"
    assert data["resolved_model"] == "gpt-4o-mini-2024-07-18"
    assert data["content_json"] == {"objectives": []}
    assert data["usage"] == {"prompt_tokens": 120, "completion_tokens": 80, "total_tokens": 200}
    assert isinstance(data["latency_ms"], int)

    sent = json.loads(seen[0].content)
    assert str(seen[0].url) == f"{LITELLM_URL}/v1/chat/completions"
    assert seen[0].headers["authorization"] == "Bearer sk-scoped-virtual-key"
    assert sent["model"] == "sorter"
    assert sent["response_format"] == {"type": "json_object"}
    assert sent["messages"][0] == {"role": "system", "content": "You turn requests into objectives."}
    assert json.loads(sent["messages"][1]["content"])["task"] == "intent"


def test_intelligence_task_uses_its_own_model_alias(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(v4_planner.TASK_MODEL_ALIASES, "intelligence", "harvester")
    seen = use_litellm(lambda _: httpx.Response(200, json=completion('{"questions": []}')))
    intelligence = post(
        client,
        body(
            task="intelligence",
            prompt_id="hive-intent-intelligence/1",
            user_payload={"task": "intelligence"},
            max_output_tokens=12000,
        ),
    )
    plan = post(client, body(task="plan", prompt_id="hive-plan/1", user_payload={"task": "plan"}))
    assert intelligence.status_code == 200
    assert intelligence.json()["model_alias"] == "harvester"
    assert plan.json()["model_alias"] == "sorter"
    assert [json.loads(request.content)["model"] for request in seen] == ["harvester", "sorter"]
    assert json.loads(seen[0].content)["max_tokens"] == 12000


def test_caller_cannot_choose_the_model(client: TestClient) -> None:
    use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    assert post(client, body(model="gpt-4o")).status_code == 400


@pytest.mark.parametrize("token", [None, "wrong-token"])
def test_rejects_missing_or_wrong_token(client: TestClient, token: str | None) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    response = post(client, body(), token=token)
    assert response.status_code == 401
    assert response.json()["error_code"] == "AUTH_FAILED"
    assert seen == []


def test_fails_closed_without_configured_token(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PLANNER_SERVICE_TOKEN", "")
    response = post(client, body(), token="")
    assert response.status_code == 503


@pytest.mark.parametrize(
    "overrides",
    [
        {"task": "extract"},
        {"prompt_id": "hive-plan/1"},
        {"prompt_digest": "md5:abc"},
        {"max_output_tokens": 9000},
        {"task": "intelligence", "prompt_id": "hive-intent-intelligence/1", "max_output_tokens": 12001},
        {"task": "intelligence", "prompt_id": "hive-plan/1"},
        {"contract_version": "planner-completion@2"},
    ],
)
def test_rejects_invalid_requests(client: TestClient, overrides: dict[str, object]) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    response = post(client, body(**overrides))
    assert response.status_code == 400
    assert response.json()["error_code"] == "INVALID_REQUEST"
    assert seen == []


def test_rejects_oversized_body(client: TestClient) -> None:
    response = post(client, body(system_prompt="x", user_payload={"blob": "y" * (MAX_REQUEST_BYTES + 10)}))
    assert response.status_code == 413


@pytest.mark.parametrize(
    "content,finish_reason",
    [("not json at all", "stop"), ('["a list"]', "stop"), ('{"objectives": [', "length")],
)
def test_rejects_non_object_or_truncated_completion(client: TestClient, content: str, finish_reason: str) -> None:
    use_litellm(lambda _: httpx.Response(200, json=completion(content, finish_reason)))
    response = post(client, body())
    assert response.status_code == 422
    assert response.json()["error_code"] == "MODEL_OUTPUT_INVALID"
    assert response.headers["x-planner-error-code"] == "MODEL_OUTPUT_INVALID"


def test_maps_timeout(client: TestClient, caplog: pytest.LogCaptureFixture) -> None:
    def timeout(_: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow")

    use_litellm(timeout)
    with caplog.at_level("WARNING", logger="hive_planner"):
        response = post(client, body(), headers_run="325193b3-826e-4583-897e-71d1086530a0")
    assert response.status_code == 504
    assert response.json() == {
        "contract_version": "planner-error@1",
        "error_code": "MODEL_TIMEOUT",
        "category": "dependency",
        "retryable": True,
        "message_safe": "The planning model timed out.",
        "correlation_id": "corr-1",
        "processing_run_id": "325193b3-826e-4583-897e-71d1086530a0",
        "task": "intent",
        "component": "planner",
        "operation": "plan_completion",
        "diagnostic_reason": "litellm_timeout",
    }
    assert "v4_plan_completion_failed" in caplog.text
    assert "corr-1" in caplog.text
    assert "litellm_timeout" in caplog.text
    assert "325193b3-826e-4583-897e-71d1086530a0" in caplog.text


@pytest.mark.parametrize("status,retryable", [(500, True), (429, True), (401, False)])
def test_maps_upstream_failures(client: TestClient, status: int, retryable: bool) -> None:
    use_litellm(lambda _: httpx.Response(status, json={"error": {"message": "upstream"}}))
    response = post(client, body())
    assert response.status_code == 503
    assert response.json()["error_code"] == "MODEL_UNAVAILABLE"
    assert response.json()["retryable"] is retryable
    assert response.json()["diagnostic_reason"] == "litellm_http_error"
    assert "upstream" not in response.text


@pytest.mark.parametrize(
    ("content", "finish_reason", "reason"),
    [
        (None, "stop", "model_content_missing"),
        ("", "stop", "model_content_missing"),
        ("not json at all", "stop", "model_output_not_json"),
        ('{"objectives": [', "length", "model_output_truncated"),
        ('["a list"]', "stop", "model_response_contract"),
    ],
)
def test_distinguishes_completion_failures(
    client: TestClient, content: str | None, finish_reason: str, reason: str
) -> None:
    payload = completion("{}", finish_reason)
    choice = payload["choices"][0]
    assert isinstance(choice, dict)
    message = choice["message"]
    assert isinstance(message, dict)
    message["content"] = content
    use_litellm(lambda _: httpx.Response(200, json=payload))
    response = post(client, body())
    assert response.status_code == 422
    assert response.json()["error_code"] == "MODEL_OUTPUT_INVALID"
    assert response.json()["diagnostic_reason"] == reason
    assert response.json()["retryable"] is False
    assert response.headers["x-planner-diagnostic-reason"] == reason
    assert response.headers["x-planner-retryable"] == "false"


def test_max_tokens_finish_reason_is_truncated(client: TestClient) -> None:
    use_litellm(lambda _: httpx.Response(200, json=completion('{"schema":', "max_tokens")))
    response = post(client, body())
    assert response.status_code == 422
    assert response.json()["diagnostic_reason"] == "model_output_truncated"
    assert response.headers["x-planner-diagnostic-reason"] == "model_output_truncated"


def test_model_output_failure_logs_safe_diagnostics(client: TestClient, caplog: pytest.LogCaptureFixture) -> None:
    payload = completion("not json", "stop")
    payload["usage"] = {"prompt_tokens": 1, "completion_tokens": 99, "total_tokens": 100}
    use_litellm(lambda _: httpx.Response(200, json=payload))
    with caplog.at_level("WARNING", logger="hive_planner"):
        response = post(client, body())
    assert response.json()["diagnostic_reason"] == "model_output_not_json"
    assert "not json" not in caplog.text
    assert "content_char_count" in caplog.text
    assert "completion_tokens" in caplog.text
    assert "json_error_category" in caplog.text
    assert "finish_reason" in caplog.text
    assert "content_start_category" in caplog.text
    assert "content_end_category" in caplog.text
    assert "json_error_line" in caplog.text
    assert "json_error_column" in caplog.text
    assert "json_error_position" in caplog.text


@pytest.mark.parametrize(
    ("content", "start", "end"),
    [
        ('{"schema": "hive.study-investigation/1"}', "json_object", "json_object_close"),
        ("```json\n{}\n```", "markdown_fence", "markdown_fence_close"),
        ("# Canonical Study\n\nAnswer in prose.", "other", "other"),
    ],
)
def test_json_failure_content_categories(content: str, start: str, end: str) -> None:
    assert v4_planner._first_content_category(content) == start
    assert v4_planner._ending_structure_category(content) == end


def test_network_failure_is_not_an_http_failure(client: TestClient) -> None:
    def offline(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused")

    use_litellm(offline)
    response = post(client, body())
    assert response.status_code == 503
    assert response.json()["error_code"] == "MODEL_UNAVAILABLE"
    assert response.json()["diagnostic_reason"] == "litellm_network_error"


def test_non_json_gateway_body_is_a_contract_error(client: TestClient) -> None:
    use_litellm(lambda _: httpx.Response(200, content=b"not-json"))
    response = post(client, body())
    assert response.json()["diagnostic_reason"] == "model_response_contract"


def test_maps_context_length_errors(client: TestClient) -> None:
    use_litellm(
        lambda _: httpx.Response(400, json={"error": {"message": "This model's maximum context length is exceeded"}})
    )
    assert post(client, body()).json()["error_code"] == "MODEL_CONTEXT_EXCEEDED"


def test_unconfigured_litellm_is_unavailable(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PLANNER_LITELLM_API_KEY", "")
    response = post(client, body())
    assert response.status_code == 503
    assert response.json()["error_code"] == "MODEL_UNAVAILABLE"


def test_health_reveals_no_secrets(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PLANNER_STUDY_LITELLM_ALIAS", "heavy_lifter")
    monkeypatch.setenv("PLANNER_WRITER_LITELLM_ALIAS", "harvester")
    monkeypatch.setenv("PLANNER_ASSISTANT_LITELLM_ALIAS", "heavy_lifter")
    for task, alias in PIPELINE_ALIASES.items():
        monkeypatch.setenv(PIPELINE_ALIAS_ENV[task], alias)
    data = client.get("/health").json()
    assert data["status"] == "ok"
    assert data["model_alias"] == "sorter"
    assert data["task_model_aliases"] == {
        "intent": "sorter",
        "domain": "sorter",
        "intelligence": "sorter",
        "plan": "sorter",
        "study": "heavy_lifter",
        "writer": "harvester",
        "checklist_tailor": "sorter",
        "assistant_reply": "heavy_lifter",
        "judgment_check": "harvester",
        "table_extract": "harvester",
        "table_spec": "harvester",
        **PIPELINE_ALIASES,
    }
    assert data["task_aliases_configured"] is True
    assert data["field_mapping_alias"] is None
    assert "external_mapping_hive_count" not in data
    assert data["litellm_configured"] is True
    assert data["service_token_configured"] is True
    assert data["contracts"] == ["planner-completion@1", "study-agent-turn@1", "planner-job@1"]
    assert "study_structured_output" not in data
    assert "sk-scoped-virtual-key" not in json.dumps(data)


# ---------------------------------------------------------------------------
# Tool-free pipeline tasks on planner-completion@1: extract, canonicalize, write.
# ---------------------------------------------------------------------------
PIPELINE_PROMPT_IDS = {"extract": "hive-extract/1", "canonicalize": "hive-canonicalize/1", "write": "hive-write/1"}
PIPELINE_ALIAS_ENV = {
    "extract": "PLANNER_EXTRACT_LITELLM_ALIAS",
    "canonicalize": "PLANNER_CANONICALIZE_LITELLM_ALIAS",
    "write": "PLANNER_WRITE_LITELLM_ALIAS",
}
PIPELINE_ALIASES = {"extract": "harvester", "canonicalize": "heavy_lifter", "write": "harvester"}
PIPELINE_MAX_OUTPUT_TOKENS = {"extract": 16000, "canonicalize": 32000, "write": 16000}
PIPELINE_MAX_REQUEST_BYTES = {"extract": 1536 * 1024, "canonicalize": 2048 * 1024, "write": 1024 * 1024}


@pytest.fixture
def pipeline_aliases(monkeypatch: pytest.MonkeyPatch) -> None:
    for task, alias in PIPELINE_ALIASES.items():
        monkeypatch.setenv(PIPELINE_ALIAS_ENV[task], alias)


def pipeline_body(task: str, **overrides: object) -> dict[str, object]:
    return body(
        task=task,
        prompt_id=PIPELINE_PROMPT_IDS[task],
        system_prompt=f"Return the {task} JSON.",
        user_payload={"task": task},
        max_output_tokens=PIPELINE_MAX_OUTPUT_TOKENS[task],
    ) | overrides


@pytest.mark.parametrize("task", list(PIPELINE_PROMPT_IDS))
def test_pipeline_task_returns_json_with_its_required_alias(client: TestClient, pipeline_aliases: None, task: str) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion('{"schema": "synthetic"}')))
    near_limit = {"task": task, "blob": "p" * (PIPELINE_MAX_REQUEST_BYTES[task] - 4096)}
    response = post(client, pipeline_body(task, user_payload=near_limit))
    assert response.status_code == 200
    data = response.json()
    assert data["task"] == task
    assert data["model_alias"] == PIPELINE_ALIASES[task]
    assert data["content_json"] == {"schema": "synthetic"}
    sent = json.loads(seen[0].content)
    assert sent["model"] == PIPELINE_ALIASES[task]
    assert sent["max_tokens"] == PIPELINE_MAX_OUTPUT_TOKENS[task]
    assert sent["response_format"] == {"type": "json_object"}
    assert "tools" not in sent
    assert "tool_choice" not in sent


@pytest.mark.parametrize(
    ("task", "wrong_prompt_id"),
    [("extract", "hive-canonicalize/1"), ("canonicalize", "hive-write/1"), ("write", "hive-writer/1")],
)
def test_pipeline_task_rejects_wrong_prompt_id(
    client: TestClient, pipeline_aliases: None, task: str, wrong_prompt_id: str
) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    response = post(client, pipeline_body(task, prompt_id=wrong_prompt_id))
    assert response.status_code == 400
    assert response.json()["error_code"] == "INVALID_REQUEST"
    assert seen == []


PACK_GUIDED_CANONICALIZE_PROMPT_ID = "hive.pack-guided-canonicalize/1"


READ_STUDY_PROMPT_ID = "hive-canonicalize/3"


def test_canonicalize_accepts_read_study_prompt(client: TestClient, pipeline_aliases: None) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion('{"schema": "synthetic"}')))
    response = post(client, pipeline_body("canonicalize", prompt_id=READ_STUDY_PROMPT_ID))
    assert response.status_code == 200
    sent = json.loads(seen[0].content)
    assert sent["max_tokens"] == PIPELINE_MAX_OUTPUT_TOKENS["canonicalize"]


def test_write_accepts_hive_write_v7(client: TestClient, pipeline_aliases: None) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion('{"schema": "synthetic"}')))
    response = post(client, pipeline_body("write", prompt_id="hive-write/7"))
    assert response.status_code == 200
    sent = json.loads(seen[0].content)
    assert sent["max_tokens"] == 16000


def test_write_accepts_hive_write_v6(client: TestClient, pipeline_aliases: None) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion('{"schema": "synthetic"}')))
    response = post(client, pipeline_body("write", prompt_id="hive-write/6"))
    assert response.status_code == 200
    sent = json.loads(seen[0].content)
    assert sent["max_tokens"] == 16000


def test_write_accepts_hive_write_v5(client: TestClient, pipeline_aliases: None) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion('{"schema": "synthetic"}')))
    response = post(client, pipeline_body("write", prompt_id="hive-write/5"))
    assert response.status_code == 200
    sent = json.loads(seen[0].content)
    assert sent["max_tokens"] == 16000


def test_health_does_not_call_the_model(client: TestClient) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("OK")))
    response = client.get("/health")
    assert response.status_code == 200
    assert seen == []


def test_health_models_probes_each_alias(client: TestClient) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        sent = json.loads(request.content)
        if sent["model"] == "harvester":
            return httpx.Response(503, json={"error": {"message": "down"}})
        return httpx.Response(200, json=completion("OK"))

    seen = use_litellm(handler)
    refused = client.get("/health/models")
    assert refused.status_code == 401
    assert seen == []

    response = client.get("/health/models", headers={"Authorization": f"Bearer {TOKEN}"})
    assert response.status_code == 200
    body = response.json()
    assert body["sorter"]["ok"] is True
    assert isinstance(body["sorter"]["latencyMs"], int)
    assert body["harvester"]["ok"] is False
    assert body["harvester"]["error"] == "litellm_http_error"
    sent = [json.loads(request.content) for request in seen]
    assert {row["model"] for row in sent} == {"sorter", "harvester"}
    assert all(row["max_tokens"] == 5 for row in sent)
    assert all(row["messages"] == [{"role": "user", "content": "Reply with OK"}] for row in sent)
    assert all("temperature" not in row and "top_p" not in row and "top_k" not in row for row in sent)


def test_judgment_check_accepts_its_prompt(client: TestClient) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion('{"judgments": []}')))
    response = post(
        client,
        body(
            task="judgment_check",
            prompt_id="hive-judgment-check/1",
            user_payload={"task": "judgment_check"},
            max_output_tokens=2000,
        ),
    )
    assert response.status_code == 200
    assert response.json()["model_alias"] == "harvester"
    sent = json.loads(seen[0].content)
    assert sent["max_tokens"] == 2000
    assert sent["model"] == "harvester"
    assert "temperature" not in sent
    assert v4_planner.TASK_LITELLM_TIMEOUT_SECONDS["judgment_check"] == 90.0

    accepted = post(
        client,
        body(
            task="judgment_check",
            prompt_id="hive-judgment-check/2",
            user_payload={"task": "judgment_check"},
            max_output_tokens=2000,
        ),
    )
    assert accepted.status_code == 200
    rejected = post(
        client,
        body(
            task="write",
            prompt_id="hive-judgment-check/2",
            user_payload={"task": "write"},
            max_output_tokens=2000,
        ),
    )
    assert rejected.status_code == 400


def test_table_extract_accepts_only_its_prompt(client: TestClient) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    accepted = post(
        client,
        body(
            task="table_extract",
            prompt_id="hive-table-extract/1",
            user_payload={"message": "rows"},
            max_output_tokens=16000,
        ),
    )
    assert accepted.status_code == 200
    assert accepted.json()["model_alias"] == "harvester"
    sent = json.loads(seen[0].content)
    assert sent["model"] == "harvester"
    assert sent["max_tokens"] == 16000
    assert v4_planner.TASK_MODEL_ALIASES["table_extract"] == "harvester"
    assert v4_planner.TASK_MAX_OUTPUT_TOKENS["table_extract"] == 16000
    assert v4_planner.TASK_MAX_REQUEST_BYTES["table_extract"] == 1536 * 1024
    assert v4_planner.TASK_MAX_SYSTEM_PROMPT_CHARS["table_extract"] == 64_000
    assert v4_planner.TASK_LITELLM_TIMEOUT_SECONDS["table_extract"] == 260.0
    for task in ("extract", "write"):
        rejected = post(
            client,
            body(
                task=task,
                prompt_id="hive-table-extract/1",
                user_payload={"message": "rows"},
                max_output_tokens=2000,
            ),
        )
        assert rejected.status_code == 400
    other = post(
        client,
        body(
            task="table_extract",
            prompt_id="hive-extract/1",
            user_payload={"message": "rows"},
            max_output_tokens=16000,
        ),
    )
    assert other.status_code == 400
    too_many = post(
        client,
        body(
            task="table_extract",
            prompt_id="hive-table-extract/1",
            user_payload={"message": "rows"},
            max_output_tokens=16001,
        ),
    )
    assert too_many.status_code == 400


def test_table_spec_accepts_only_its_prompt(client: TestClient) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    accepted = post(
        client,
        body(
            task="table_spec",
            prompt_id="hive-table-spec/1",
            user_payload={"message": "one row per shipment"},
            max_output_tokens=8000,
        ),
    )
    assert accepted.status_code == 200
    assert accepted.json()["model_alias"] == "harvester"
    sent = json.loads(seen[0].content)
    assert sent["model"] == "harvester"
    assert sent["max_tokens"] == 8000
    assert v4_planner.TASK_MODEL_ALIASES["table_spec"] == "harvester"
    assert v4_planner.TASK_MAX_OUTPUT_TOKENS["table_spec"] == 8000
    assert v4_planner.TASK_MAX_REQUEST_BYTES["table_spec"] == 256 * 1024
    assert v4_planner.TASK_MAX_SYSTEM_PROMPT_CHARS["table_spec"] == 64_000
    assert v4_planner.TASK_LITELLM_TIMEOUT_SECONDS["table_spec"] == 120.0
    for task in ("extract", "write", "table_extract"):
        rejected = post(
            client,
            body(
                task=task,
                prompt_id="hive-table-spec/1",
                user_payload={"message": "rows"},
                max_output_tokens=2000,
            ),
        )
        assert rejected.status_code == 400
    other = post(
        client,
        body(
            task="table_spec",
            prompt_id="hive-table-extract/1",
            user_payload={"message": "rows"},
            max_output_tokens=8000,
        ),
    )
    assert other.status_code == 400
    too_many = post(
        client,
        body(
            task="table_spec",
            prompt_id="hive-table-spec/1",
            user_payload={"message": "rows"},
            max_output_tokens=8001,
        ),
    )
    assert too_many.status_code == 400


def test_write_accepts_hive_write_v4(client: TestClient, pipeline_aliases: None) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion('{"schema": "synthetic"}')))
    response = post(client, pipeline_body("write", prompt_id="hive-write/4"))
    assert response.status_code == 200
    sent = json.loads(seen[0].content)
    assert sent["max_tokens"] == PIPELINE_MAX_OUTPUT_TOKENS["write"]
    assert sent["max_tokens"] == 16000


def test_write_rejects_hive_write_v4_on_canonicalize(client: TestClient, pipeline_aliases: None) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    response = post(client, pipeline_body("canonicalize", prompt_id="hive-write/4"))
    assert response.status_code == 400
    assert seen == []


def test_write_accepts_hive_write_v3(client: TestClient, pipeline_aliases: None) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion('{"schema": "synthetic"}')))
    response = post(client, pipeline_body("write", prompt_id="hive-write/3"))
    assert response.status_code == 200
    sent = json.loads(seen[0].content)
    assert sent["max_tokens"] == PIPELINE_MAX_OUTPUT_TOKENS["write"]


def test_write_rejects_read_study_prompt(client: TestClient, pipeline_aliases: None) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    response = post(client, pipeline_body("write", prompt_id=READ_STUDY_PROMPT_ID))
    assert response.status_code == 400
    assert response.json()["error_code"] == "INVALID_REQUEST"
    assert seen == []


@pytest.mark.parametrize("prompt_id", ["hive-read-study-case/1", "hive-read-study-reader/1", "hive-read-study-case/2", "hive-read-study-reader/2"])
def test_canonicalize_accepts_read_study_part_prompt(client: TestClient, pipeline_aliases: None, prompt_id: str) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion('{"schema": "synthetic"}')))
    response = post(client, pipeline_body("canonicalize", prompt_id=prompt_id))
    assert response.status_code == 200
    sent = json.loads(seen[0].content)
    assert sent["max_tokens"] == PIPELINE_MAX_OUTPUT_TOKENS["canonicalize"]


@pytest.mark.parametrize("prompt_id", ["hive-read-study-case/1", "hive-read-study-reader/1", "hive-read-study-case/2", "hive-read-study-reader/2"])
def test_write_rejects_read_study_part_prompt(client: TestClient, pipeline_aliases: None, prompt_id: str) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    response = post(client, pipeline_body("write", prompt_id=prompt_id))
    assert response.status_code == 400
    assert response.json()["error_code"] == "INVALID_REQUEST"
    assert seen == []


def test_canonicalize_accepts_pack_guided_prompt(client: TestClient, pipeline_aliases: None) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion('{"schema": "synthetic"}')))
    response = post(client, pipeline_body("canonicalize", prompt_id=PACK_GUIDED_CANONICALIZE_PROMPT_ID))
    assert response.status_code == 200
    assert response.json()["model_alias"] == "heavy_lifter"
    sent = json.loads(seen[0].content)
    assert sent["model"] == "heavy_lifter"
    assert "tools" not in sent


@pytest.mark.parametrize("task", ["extract", "write"])
def test_other_tasks_reject_pack_guided_prompt(client: TestClient, pipeline_aliases: None, task: str) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    response = post(client, pipeline_body(task, prompt_id=PACK_GUIDED_CANONICALIZE_PROMPT_ID))
    assert response.status_code == 400
    assert response.json()["error_code"] == "INVALID_REQUEST"
    assert seen == []


def test_pack_guided_prompt_requires_the_service_token(client: TestClient, pipeline_aliases: None) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    response = post(client, pipeline_body("canonicalize", prompt_id=PACK_GUIDED_CANONICALIZE_PROMPT_ID), token=None)
    assert response.status_code == 401
    assert seen == []


@pytest.mark.parametrize("task", ["study", "writer", "mapping", "investigation"])
def test_study_agent_rejects_pack_guided_prompt(client: TestClient, task: str) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    response = post_agent(client, agent_body(task=task, prompt_id=PACK_GUIDED_CANONICALIZE_PROMPT_ID))
    assert response.status_code == 400
    assert response.json()["error_code"] == "INVALID_REQUEST"
    assert seen == []


def test_pack_guided_prompt_requires_the_canonicalize_alias(
    client: TestClient, pipeline_aliases: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("PLANNER_CANONICALIZE_LITELLM_ALIAS", raising=False)
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    response = post(client, pipeline_body("canonicalize", prompt_id=PACK_GUIDED_CANONICALIZE_PROMPT_ID))
    assert response.status_code == 503
    assert response.json()["diagnostic_reason"] == "model_alias_unconfigured"
    assert seen == []


@pytest.mark.parametrize(
    "prompt_id",
    ["hive.field-mapping-proposal/1", "hive.domain-investigation/1", "hive.domain-investigation/2"],
)
def test_plan_completion_still_rejects_mapping_and_investigation_prompts(
    client: TestClient, pipeline_aliases: None, prompt_id: str
) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    response = post(client, pipeline_body("canonicalize", prompt_id=prompt_id))
    assert response.status_code == 400
    assert seen == []


@pytest.mark.parametrize("task", list(PIPELINE_PROMPT_IDS))
def test_pipeline_task_fails_closed_without_its_alias(
    client: TestClient, pipeline_aliases: None, monkeypatch: pytest.MonkeyPatch, task: str
) -> None:
    monkeypatch.delenv(PIPELINE_ALIAS_ENV[task], raising=False)
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    response = post(client, pipeline_body(task))
    assert response.status_code == 503
    assert response.json()["error_code"] == "MODEL_UNAVAILABLE"
    assert response.json()["diagnostic_reason"] == "model_alias_unconfigured"
    assert response.json()["task"] == task
    assert seen == []
    assert client.get("/health").json()["task_aliases_configured"] is False


@pytest.mark.parametrize("task", list(PIPELINE_PROMPT_IDS))
def test_pipeline_task_enforces_its_own_limits(client: TestClient, pipeline_aliases: None, task: str) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    too_many_tokens = post(client, pipeline_body(task, max_output_tokens=PIPELINE_MAX_OUTPUT_TOKENS[task] + 1))
    assert too_many_tokens.status_code == 400
    too_large = post(client, pipeline_body(task, user_payload={"blob": "p" * PIPELINE_MAX_REQUEST_BYTES[task]}))
    assert too_large.status_code == 413
    assert seen == []


def test_completion_caps_mirror_the_wire_contract() -> None:
    assert v4_planner.TASK_MAX_OUTPUT_TOKENS == {
        "intent": 4000,
        "domain": 4000,
        "intelligence": 12000,
        "plan": 12000,
        "checklist_tailor": 4000,
        "assistant_reply": 1500,
        "judgment_check": 2000,
        "table_extract": 16000,
        "table_spec": 8000,
        **PIPELINE_MAX_OUTPUT_TOKENS,
    }


@pytest.mark.parametrize(
    ("task", "expected_read_timeout"),
    [("extract", 260.0), ("canonicalize", 1200.0), ("write", 600.0), ("intent", 150.0), ("domain", 150.0), ("intelligence", 150.0), ("plan", 150.0)],
)
def test_completion_uses_the_per_task_litellm_timeout(
    client: TestClient, pipeline_aliases: None, task: str, expected_read_timeout: float
) -> None:
    timeouts: list[dict[str, float]] = []

    def record(request: httpx.Request) -> httpx.Response:
        timeouts.append(request.extensions["timeout"])
        return httpx.Response(200, json=completion("{}"))

    use_litellm(record)
    payload = (
        pipeline_body(task)
        if task in PIPELINE_PROMPT_IDS
        else body(task=task, prompt_id=v4_planner.TASK_PROMPT_IDS[task], max_output_tokens=4000)
    )
    assert post(client, payload).status_code == 200
    assert timeouts[0]["read"] == expected_read_timeout


@pytest.mark.parametrize("task", list(PIPELINE_PROMPT_IDS))
def test_pipeline_timeout_maps_to_model_timeout(client: TestClient, pipeline_aliases: None, task: str) -> None:
    def timeout(_: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow")

    use_litellm(timeout)
    response = post(client, pipeline_body(task))
    assert response.status_code == 504
    assert response.json()["error_code"] == "MODEL_TIMEOUT"
    assert response.json()["diagnostic_reason"] == "litellm_timeout"
    assert response.json()["retryable"] is True
    assert response.json()["task"] == task


@pytest.mark.parametrize("task", list(PIPELINE_PROMPT_IDS))
def test_pipeline_completion_logs_task_tokens_latency_and_finish_reason(
    client: TestClient, pipeline_aliases: None, caplog: pytest.LogCaptureFixture, task: str
) -> None:
    use_litellm(lambda _: httpx.Response(200, json=completion('{"secret": "PAGE TEXT 4242"}')))
    with caplog.at_level("INFO", logger="hive_planner"):
        assert post(client, pipeline_body(task)).status_code == 200
    events = [json.loads(record.getMessage()) for record in caplog.records]
    succeeded = [event for event in events if event["event"] == "v4_plan_completion_succeeded"]
    assert len(succeeded) == 1
    assert succeeded[0]["task"] == task
    assert succeeded[0]["completion_tokens"] == 80
    assert isinstance(succeeded[0]["latency_ms"], int)
    assert succeeded[0]["finish_reason"] == "stop"
    assert "PAGE TEXT 4242" not in caplog.text
    assert "Return the" not in caplog.text


def test_pipeline_task_maps_truncation_like_other_completions(client: TestClient, pipeline_aliases: None) -> None:
    use_litellm(lambda _: httpx.Response(200, json=completion('{"observations": [', "length")))
    response = post(client, pipeline_body("extract"))
    assert response.status_code == 422
    assert response.json()["diagnostic_reason"] == "model_output_truncated"


def test_plan_completion_no_longer_runs_the_study_or_writer(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PLANNER_STUDY_LITELLM_ALIAS", "heavy_lifter")
    monkeypatch.setenv("PLANNER_WRITER_LITELLM_ALIAS", "harvester")
    seen = use_litellm(lambda _: httpx.Response(200, json=completion('{"answers": []}')))
    study = body(task="study", prompt_id="hive-study-preview/1", user_payload={"task": "study"}, max_output_tokens=4000)
    writer = body(task="writer", prompt_id="hive-writer/1", user_payload={"task": "writer"}, max_output_tokens=4000)
    for invalid in (study, writer):
        response = post(client, invalid)
        assert response.status_code == 400
        assert response.json()["diagnostic_reason"] == "planner_invalid_request"
    assert seen == []
    pages = "p" * (400 * 1024)
    assert post(client, body(user_payload={"blob": pages})).status_code == 413


@pytest.mark.parametrize(
    "content",
    [
        '{"objectives": []}',
        '\ufeff{"objectives": []}',
        '```json\n{"objectives": []}\n```',
        '  {"objectives": []}  ',
    ],
)
def test_accepts_strict_json_shapes(client: TestClient, content: str) -> None:
    use_litellm(lambda _: httpx.Response(200, json=completion(content)))
    response = post(client, body())
    assert response.status_code == 200
    assert response.json()["content_json"] == {"objectives": []}


@pytest.mark.parametrize(
    "content,reason",
    [
        ('Here is JSON:\n{"objectives": []}', "model_response_contract"),
        ('{"objectives": []}\nThanks.', "model_output_not_json"),
        ('{"a":1}{"b":2}', "model_output_not_json"),
        ("```json\n{}\n```\nextra", "model_response_contract"),
        ("```json\n{}\n```\n```json\n{}\n```", "model_response_contract"),
        ("```json\n{", "model_output_not_json"),
    ],
)
def test_rejects_non_strict_json_shapes(client: TestClient, content: str, reason: str) -> None:
    use_litellm(lambda _: httpx.Response(200, json=completion(content)))
    response = post(client, body())
    assert response.status_code == 422
    assert response.json()["diagnostic_reason"] == reason


def test_parse_model_json_object_unit() -> None:
    assert parse_model_json_object('{"a": 1}') == {"a": 1}
    assert parse_model_json_object('\ufeff{"a": 1}') == {"a": 1}
    assert parse_model_json_object('```json\n{"a": 1}\n```') == {"a": 1}
    with pytest.raises(model_json_parse.ModelJsonParseError):
        parse_model_json_object("Answer:\n{}")


# ---------------------------------------------------------------------------
# study-agent-turn@1 (D-042, D-045): relay only; the planner never executes a Hive tool.
# ---------------------------------------------------------------------------
SECRET_PAGE = "CONFIDENTIAL PAGE TEXT 4242"


def agent_tools(names: frozenset[str] = STUDY_AGENT_TOOL_NAMES) -> list[dict[str, object]]:
    return [
        {
            "type": "function",
            "function": {
                "name": name,
                "description": f"Tool {name}.",
                "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
            },
        }
        for name in sorted(names)
    ]


def agent_body(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "contract_version": "study-agent-turn@1",
        "prompt_id": "hive-study-preview/1",
        "prompt_digest": DIGEST,
        "system_prompt": "Investigate the case with the tools.",
        "messages": [
            {"role": "user", "content": "Begin."},
            {
                "role": "assistant",
                "content": None,
                "tool_calls": [
                    {"id": "toolu_1", "type": "function", "function": {"name": "read_pages", "arguments": '{"documentId":"d","fromPage":1,"toPage":1}'}}
                ],
            },
            {"role": "tool", "tool_call_id": "toolu_1", "content": json.dumps({"ok": True, "pages": [{"text": SECRET_PAGE}]})},
        ],
        "tools": agent_tools(),
        "max_output_tokens": 8000,
        "timeout_seconds": 120,
    }
    payload.update(overrides)
    return payload


def tool_completion(tool_calls: list[dict[str, object]] | None, finish_reason: str = "tool_calls", content: str | None = None) -> dict[str, object]:
    message: dict[str, object] = {"role": "assistant", "content": content}
    if tool_calls is not None:
        message["tool_calls"] = tool_calls
    return {
        "model": "claude-synthetic",
        "choices": [{"message": message, "finish_reason": finish_reason}],
        "usage": {"prompt_tokens": 900, "completion_tokens": 60, "total_tokens": 960},
    }


def wire_call(call_id: str = "toolu_2", name: str = "record_evidence", arguments: str = '{"quote":"x"}') -> dict[str, object]:
    return {"id": call_id, "type": "function", "function": {"name": name, "arguments": arguments}}


def post_agent(client: TestClient, payload: object, token: str | None = TOKEN) -> httpx.Response:
    headers = {"x-correlation-id": "corr-2", "x-study-run-id": "325193b3-826e-4583-897e-71d1086530a0"}
    if token is not None:
        headers["Authorization"] = f"Bearer {token}"
    return client.post("/v1/study-agent-turn", content=json.dumps(payload), headers=headers)


@pytest.fixture
def study_alias(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PLANNER_STUDY_LITELLM_ALIAS", "heavy_lifter")


def test_agent_turn_relays_tools_and_returns_unexecuted_tool_calls(
    client: TestClient, study_alias: None, caplog: pytest.LogCaptureFixture
) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=tool_completion([wire_call()])))
    with caplog.at_level("INFO", logger="hive_planner"):
        response = post_agent(client, agent_body())
    assert response.status_code == 200
    assert response.json() == {
        "contract_version": "study-agent-turn@1",
        "model_alias": "heavy_lifter",
        "resolved_model": "claude-synthetic",
        "message": {"content": None, "tool_calls": [{"id": "toolu_2", "name": "record_evidence", "arguments": '{"quote":"x"}'}]},
        "usage": {"prompt_tokens": 900, "completion_tokens": 60, "total_tokens": 960},
        "latency_ms": response.json()["latency_ms"],
        "finish_reason": "tool_calls",
    }
    assert len(seen) == 1
    sent = json.loads(seen[0].content)
    assert sent["model"] == "heavy_lifter"
    assert sent["tool_choice"] == "required"
    assert "temperature" not in sent
    assert "top_p" not in sent
    assert "top_k" not in sent
    assert sent["max_tokens"] == 8000
    assert "response_format" not in sent
    assert {tool["function"]["name"] for tool in sent["tools"]} == STUDY_AGENT_TOOL_NAMES
    assert sent["messages"][0] == {"role": "system", "content": "Investigate the case with the tools."}
    assert sent["messages"][2]["tool_calls"][0]["id"] == "toolu_1"
    assert sent["messages"][3] == {"role": "tool", "tool_call_id": "toolu_1", "content": agent_body()["messages"][2]["content"]}
    assert "v4_study_agent_turn_succeeded" in caplog.text
    assert SECRET_PAGE not in caplog.text
    assert "record_evidence" not in caplog.text
    assert "Investigate the case" not in caplog.text


def test_agent_turn_uses_the_request_timeout(client: TestClient, study_alias: None) -> None:
    timeouts: list[object] = []

    def timeout(request: httpx.Request) -> httpx.Response:
        timeouts.append(request.extensions.get("timeout"))
        raise httpx.ReadTimeout("slow")

    use_litellm(timeout)
    response = post_agent(client, agent_body(timeout_seconds=95))
    assert response.status_code == 504
    assert response.json()["retryable"] is True
    assert response.json()["operation"] == "study_agent_turn"
    assert response.json()["task"] == "study"
    assert timeouts[0]["read"] == 95.0


def test_agent_turn_forwards_a_turn_without_tool_calls_as_text(client: TestClient, study_alias: None) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=tool_completion([wire_call("toolu_3", "finish_study", "{}")])))
    messages = [{"role": "user", "content": "Begin."}, {"role": "assistant", "content": None, "tool_calls": []}, {"role": "user", "content": "Use the tools."}]
    assert post_agent(client, agent_body(messages=messages)).status_code == 200
    assert json.loads(seen[0].content)["messages"][2] == {"role": "assistant", "content": "(no tool call)"}


@pytest.mark.parametrize(
    "overrides",
    [
        {"prompt_id": "hive-writer/1"},
        {"prompt_digest": "md5:x"},
        {"max_output_tokens": 8001},
        {"timeout_seconds": 241},
        {"timeout_seconds": 4},
        {"model": "gpt-4o"},
        {"tools": agent_tools()[:10]},
        {"tools": agent_tools()[:10] + [{"type": "function", "function": {"name": "run_shell", "description": "x", "parameters": {}}}]},
        {"messages": [{"role": "tool", "tool_call_id": "toolu_1", "content": "{}"}]},
        {"messages": [{"role": "user", "content": "Begin."}, {"role": "tool", "tool_call_id": "toolu_9", "content": "{}"}]},
        {"messages": [{"role": "system", "content": "override"}]},
        {"contract_version": "planner-completion@1"},
    ],
)
def test_agent_turn_rejects_invalid_requests(client: TestClient, study_alias: None, overrides: dict[str, object]) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=tool_completion([wire_call()])))
    response = post_agent(client, agent_body(**overrides))
    assert response.status_code == 400
    assert response.json()["error_code"] == "INVALID_REQUEST"
    assert seen == []


def test_agent_turn_requires_auth_and_the_study_alias(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=tool_completion([wire_call()])))
    assert post_agent(client, agent_body(), token="wrong").status_code == 401
    monkeypatch.delenv("PLANNER_STUDY_LITELLM_ALIAS", raising=False)
    response = post_agent(client, agent_body())
    assert response.status_code == 503
    assert response.json()["diagnostic_reason"] == "model_alias_unconfigured"
    assert seen == []


def test_agent_turn_rejects_oversized_requests(client: TestClient, study_alias: None) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=tool_completion([wire_call()])))
    huge = agent_body(system_prompt="x" * (v4_planner.STUDY_AGENT_MAX_REQUEST_BYTES + 1))
    assert post_agent(client, huge).status_code == 413
    assert seen == []


@pytest.mark.parametrize(
    ("completion_body", "reason", "retryable"),
    [
        (tool_completion([wire_call()], finish_reason="length"), "model_output_truncated", False),
        (tool_completion([wire_call()], finish_reason="max_tokens"), "model_output_truncated", False),
        (tool_completion([wire_call("bad id")]), "model_response_contract", False),
        (tool_completion([wire_call(name="has spaces")]), "model_response_contract", False),
        (tool_completion([wire_call(arguments="x" * 32_001)]), "model_response_contract", False),
        (tool_completion([wire_call(f"t{i}") for i in range(33)]), "model_response_contract", False),
        ({"choices": []}, "model_response_contract", True),
    ],
)
def test_agent_turn_rejects_unusable_model_turns(
    client: TestClient, study_alias: None, completion_body: dict[str, object], reason: str, retryable: bool, caplog: pytest.LogCaptureFixture
) -> None:
    use_litellm(lambda _: httpx.Response(200, json=completion_body))
    with caplog.at_level("WARNING", logger="hive_planner"):
        response = post_agent(client, agent_body())
    assert response.status_code == 422
    assert response.json()["diagnostic_reason"] == reason
    assert response.json()["retryable"] is retryable
    assert response.headers["x-planner-error-code"] == "MODEL_OUTPUT_INVALID"
    assert response.headers["x-planner-diagnostic-reason"] == reason
    assert response.headers["x-planner-retryable"] == ("true" if retryable else "false")
    assert "v4_study_agent_turn_failed" in caplog.text
    assert SECRET_PAGE not in caplog.text


def test_agent_turn_passes_unknown_tool_names_through_for_the_ledger(client: TestClient, study_alias: None) -> None:
    use_litellm(lambda _: httpx.Response(200, json=tool_completion([wire_call(name="delete_case", arguments="")])))
    response = post_agent(client, agent_body())
    assert response.status_code == 200
    assert response.json()["message"]["tool_calls"] == [{"id": "toolu_2", "name": "delete_case", "arguments": ""}]


@pytest.mark.parametrize("status,retryable", [(500, True), (429, True), (401, False)])
def test_agent_turn_maps_upstream_failures_without_bodies(client: TestClient, study_alias: None, status: int, retryable: bool) -> None:
    use_litellm(lambda _: httpx.Response(status, json={"error": {"message": f"upstream {SECRET_PAGE}"}}))
    response = post_agent(client, agent_body())
    assert response.status_code == 503
    assert response.json()["retryable"] is retryable
    assert SECRET_PAGE not in response.text


def writer_agent_body(**overrides: object) -> dict[str, object]:
    return agent_body(
        task="writer",
        prompt_id="hive-writer/1",
        system_prompt="Write the report with the five tools.",
        messages=[{"role": "user", "content": '{"task":"writer","audience":"CUSTOMER"}'}],
        tools=agent_tools(WRITER_AGENT_TOOL_NAMES),
    ) | overrides


def test_writer_semantic_review_turn_accepts_empty_tools_and_returns_json_content(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("PLANNER_WRITER_LITELLM_ALIAS", "harvester")
    findings_json = json.dumps({"schema": "hive.writer-semantic-review/1", "findings": []})
    seen = use_litellm(
        lambda _: httpx.Response(
            200,
            json={
                "model": "claude-synthetic",
                "choices": [{"message": {"role": "assistant", "content": findings_json}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 100, "completion_tokens": 20, "total_tokens": 120},
            },
        )
    )
    payload = {
        "contract_version": "study-agent-turn@1",
        "task": "writer",
        "prompt_id": "hive.writer-semantic-review/1",
        "prompt_digest": DIGEST,
        "system_prompt": "Review assertions.",
        "messages": [{"role": "user", "content": '{"schema":"hive.writer-semantic-review/1","assertions":[]}'}],
        "tools": [],
        "max_output_tokens": 4000,
        "timeout_seconds": 120,
    }
    response = post_agent(client, payload)
    assert response.status_code == 200
    assert response.json()["message"]["tool_calls"] == []
    assert response.json()["message"]["content"] == findings_json
    sent = json.loads(seen[0].content)
    assert sent["model"] == "harvester"
    assert sent["response_format"] == {"type": "json_object"}
    assert "tool_choice" not in sent
    assert sent.get("tools", []) == []


def test_writer_agent_turn_rejects_empty_tools(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PLANNER_WRITER_LITELLM_ALIAS", "harvester")
    assert post_agent(client, writer_agent_body(tools=[])).status_code == 400


def test_writer_agent_turn_relays_writer_tools_with_configured_alias(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("PLANNER_WRITER_LITELLM_ALIAS", "harvester")
    seen = use_litellm(
        lambda _: httpx.Response(
            200,
            json=tool_completion([wire_call("toolu_w1", "set_report_outline", '{"title":"Report","summary":[]}')]),
        )
    )
    with caplog.at_level("INFO", logger="hive_planner"):
        response = post_agent(client, writer_agent_body())
    assert response.status_code == 200
    assert response.json()["model_alias"] == "harvester"
    assert response.json()["message"]["tool_calls"] == [
        {"id": "toolu_w1", "name": "set_report_outline", "arguments": '{"title":"Report","summary":[]}'}
    ]
    sent = json.loads(seen[0].content)
    assert sent["model"] == "harvester"
    assert sent["tool_choice"] == "required"
    assert {tool["function"]["name"] for tool in sent["tools"]} == WRITER_AGENT_TOOL_NAMES
    assert "v4_study_agent_turn_succeeded" in caplog.text
    assert '"task":"writer"' in caplog.text


def test_writer_agent_turn_fails_closed_without_writer_alias_and_validates_writer_tools(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("PLANNER_WRITER_LITELLM_ALIAS", raising=False)
    seen = use_litellm(lambda _: httpx.Response(200, json=tool_completion([wire_call()])))
    unconfigured = post_agent(client, writer_agent_body())
    assert unconfigured.status_code == 503
    assert unconfigured.json()["diagnostic_reason"] == "model_alias_unconfigured"
    assert unconfigured.json()["task"] == "writer"

    monkeypatch.setenv("PLANNER_WRITER_LITELLM_ALIAS", "harvester")
    # Rejects Study tools on task="writer", wrong prompt_id, or non-closed parameter schemas.
    assert post_agent(client, writer_agent_body(tools=agent_tools(STUDY_AGENT_TOOL_NAMES))).status_code == 400
    assert post_agent(client, writer_agent_body(prompt_id="hive-study-preview/1")).status_code == 400
    unclosed_tools = agent_tools(WRITER_AGENT_TOOL_NAMES)
    unclosed_tools[0] = {
        "type": "function",
        "function": {
            "name": sorted(WRITER_AGENT_TOOL_NAMES)[0],
            "description": "Unclosed schema.",
            "parameters": {"type": "object", "properties": {}, "additionalProperties": True},
        },
    }
    assert post_agent(client, writer_agent_body(tools=unclosed_tools)).status_code == 400
    assert seen == []

    # Accepts the D-047 compose tool set and combined tool set.
    seen_compose = use_litellm(
        lambda _: httpx.Response(
            200,
            json=tool_completion([wire_call("toolu_c1", "compose_writer_report", '{"title":"Report"}')]),
        )
    )
    assert post_agent(client, writer_agent_body(tools=agent_tools(WRITER_COMPOSE_TOOL_NAMES))).status_code == 200
    assert post_agent(client, writer_agent_body(tools=agent_tools(WRITER_COMPOSE_TOOL_NAMES | WRITER_AGENT_TOOL_NAMES))).status_code == 200
    assert len(seen_compose) == 2

    seen_editorial = use_litellm(
        lambda _: httpx.Response(
            200,
            json=tool_completion([wire_call("toolu_e1", "submit_editorial_plan", '{"audience":"CUSTOMER","title":"T"}')]),
        )
    )
    assert post_agent(client, writer_agent_body(tools=agent_tools(WRITER_EDITORIAL_TOOL_NAMES))).status_code == 200
    assert (
        post_agent(
            client,
            writer_agent_body(tools=agent_tools(WRITER_EDITORIAL_TOOL_NAMES | WRITER_COMPOSE_TOOL_NAMES | WRITER_AGENT_TOOL_NAMES)),
        ).status_code
        == 200
    )
    assert len(seen_editorial) == 2


def test_writer_agent_turn_accepts_real_multi_question_claim_catalog_over_32k_chars(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("PLANNER_WRITER_LITELLM_ALIAS", "harvester")
    seen = use_litellm(
        lambda _: httpx.Response(
            200,
            json=tool_completion([wire_call("toolu_w1", "set_report_outline", '{"title":"Report","summary":[]}')]),
        )
    )
    large_claims = [
        {
            "id": f"P{(i % 6) + 1}.F{i}",
            "kind": "FACT",
            "text": f"Documented finding {i} regarding service minutes and progress measurement: " + ("x" * 240),
            "quotes": [
                f"Verbatim quotation {i}a from the authorized record page: " + ("q" * 260),
                f"Verbatim quotation {i}b from the authorized record page: " + ("r" * 260),
            ],
            "pages": ["Maya IEP 2025.pdf p.1", "Speech service log.xlsx p.1"],
        }
        for i in range(60)
    ]
    user_payload_json = json.dumps(
        {
            "task": "writer",
            "audience": "CUSTOMER",
            "audienceProfile": {
                "role": "Parent",
                "status": "STATED",
                "tone": "Plain, calm and practical",
                "detailLevel": "PLAIN",
                "guidance": ["Explain progress and service minutes clearly."],
            },
            "requests": [{"intentRequestId": "5a5a5a5a-0000-4000-8000-0000000000a1", "text": "Prepare for the IEP meeting"}],
            "domain": {"label": "Special education", "uncertain": False},
            "coverage": {"complete": True, "notes": []},
            "claims": large_claims,
        }
    )
    assert len(user_payload_json) > v4_planner.STUDY_AGENT_MAX_CONTENT_CHARS
    assert len(user_payload_json) < v4_planner.STUDY_AGENT_MAX_USER_CONTENT_CHARS

    response = post_agent(
        client,
        writer_agent_body(messages=[{"role": "user", "content": user_payload_json}]),
    )
    assert response.status_code == 200
    assert len(seen) == 1

    # Still fails closed if a user message exceeds STUDY_AGENT_MAX_USER_CONTENT_CHARS.
    too_long_user = "u" * (v4_planner.STUDY_AGENT_MAX_USER_CONTENT_CHARS + 1)
    rejected = post_agent(
        client,
        writer_agent_body(messages=[{"role": "user", "content": too_long_user}]),
    )
    assert rejected.status_code == 400
    assert rejected.json()["diagnostic_reason"] == "planner_invalid_request"


def test_writer_editorial_wire_compatibility_and_rebuild_requirement(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("PLANNER_WRITER_LITELLM_ALIAS", "harvester")
    editorial_tools = [
        {
            "type": "function",
            "function": {
                "name": "submit_editorial_plan",
                "description": (
                    "Submits a compact hive.editorial-plan/1 for deterministic compilation into hive.writer-report/1. "
                    "Trusted code validates claim selections, compiles DOCUMENTED blocks and A2UI props, preserves "
                    "model-authored interpretation and uncertainty prose, and finishes the report only when buildReport() succeeds."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "schema": {"type": "string", "enum": ["hive.editorial-plan/1"]},
                        "audience": {"type": "string", "enum": ["CUSTOMER", "PRO"]},
                        "title": {"type": "string", "maxLength": 160},
                        "audienceObjective": {"type": "string", "maxLength": 600},
                        "summaryDetailLevel": {"type": "string", "enum": ["CONCISE", "BALANCED", "COMPREHENSIVE"]},
                        "priorityFindings": {"type": "array", "maxItems": 24, "items": {"type": "object"}},
                        "summary": {"type": "object"},
                        "sections": {"type": "array", "minItems": 1, "maxItems": 12, "items": {"type": "object"}},
                        "components": {"type": "array", "minItems": 1, "maxItems": 30, "items": {"type": "object"}},
                    },
                    "required": [
                        "audience",
                        "title",
                        "audienceObjective",
                        "summaryDetailLevel",
                        "priorityFindings",
                        "summary",
                        "sections",
                        "components",
                    ],
                    "additionalProperties": False,
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "patch_editorial_plan",
                "description": (
                    "Repairs rejected editorial units by stable section id or zero-based component index after "
                    "submit_editorial_plan, preserving all unmentioned plan elements. Returns compile diagnostics "
                    "separately from tool argument schema failures."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "sections": {"type": "array", "maxItems": 12, "items": {"type": "object"}},
                        "components": {"type": "array", "maxItems": 30, "items": {"type": "object"}},
                    },
                    "required": [],
                    "additionalProperties": False,
                },
            },
        },
    ]
    repair_messages = [
        {"role": "user", "content": '{"task":"writer","audience":"PRO"}'},
        {
            "role": "assistant",
            "content": None,
            "tool_calls": [
                {
                    "id": "toolu_editorial_pro_1",
                    "type": "function",
                    "function": {
                        "name": "submit_editorial_plan",
                        "arguments": '{"audience":"PRO","title":"Maya Carter Initial IEP Review"}',
                    },
                }
            ],
        },
        {
            "role": "tool",
            "tool_call_id": "toolu_editorial_pro_1",
            "content": '{"ok":false,"finished":false,"compileFailed":true,"error":"writer_number_ungrounded"}',
        },
    ]
    seen = use_litellm(
        lambda _: httpx.Response(
            200,
            json=tool_completion([wire_call("toolu_editorial_pro_2", "patch_editorial_plan", '{"sections":[]}')]),
        )
    )
    accepted = post_agent(client, writer_agent_body(tools=editorial_tools, messages=repair_messages))
    assert accepted.status_code == 200
    assert accepted.json()["message"]["tool_calls"] == [
        {"id": "toolu_editorial_pro_2", "name": "patch_editorial_plan", "arguments": '{"sections":[]}'}
    ]
    assert len(seen) == 1

    # Simulate an un-rebuilt Oracle Planner without WRITER_EDITORIAL_TOOL_NAMES in WRITER_ALLOWED_TOOL_SETS:
    monkeypatch.setattr(
        v4_planner,
        "WRITER_ALLOWED_TOOL_SETS",
        (
            WRITER_COMPOSE_TOOL_NAMES,
            WRITER_AGENT_TOOL_NAMES,
            WRITER_COMPOSE_TOOL_NAMES | WRITER_AGENT_TOOL_NAMES,
        ),
    )
    stale_response = post_agent(client, writer_agent_body(tools=editorial_tools, messages=repair_messages))
    assert stale_response.status_code == 400
    assert stale_response.json()["error_code"] == "INVALID_REQUEST"
    assert stale_response.json()["diagnostic_reason"] == "planner_invalid_request"
    assert stale_response.json()["retryable"] is False


def test_planner_job_lifecycle(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    reset_job_store()
    monkeypatch.setenv("PLANNER_EXTRACT_LITELLM_ALIAS", "harvester")
    use_litellm(lambda _: httpx.Response(200, json=completion('{"facts": []}', finish_reason="stop")))
    job_body = body(task="extract", prompt_id="hive-extract/1", max_output_tokens=16000)
    submit = client.post(
        "/v1/jobs",
        content=json.dumps(job_body),
        headers={"Authorization": f"Bearer {TOKEN}", "x-correlation-id": "job-1"},
    )
    assert submit.status_code == 202
    job_id = submit.json()["job_id"]
    for _ in range(50):
        poll = client.get(
            f"/v1/jobs/{job_id}",
            headers={"Authorization": f"Bearer {TOKEN}", "x-correlation-id": "job-1"},
        )
        assert poll.status_code == 200
        data = poll.json()
        if data["status"] in ("succeeded", "failed"):
            break
        time.sleep(0.05)  # noqa: S101
    assert data["status"] == "succeeded"
    assert data["result"]["task"] == "extract"
    assert data["result"]["content_json"] == {"facts": []}


def test_planner_job_requires_auth(client: TestClient) -> None:
    response = client.post("/v1/jobs", content=json.dumps(body(task="extract", prompt_id="hive-extract/1")))
    assert response.status_code == 401


def test_planner_job_not_found(client: TestClient) -> None:
    response = client.get(
        "/v1/jobs/not-a-real-job",
        headers={"Authorization": f"Bearer {TOKEN}", "x-correlation-id": "job-miss"},
    )
    assert response.status_code == 404


def test_assistant_reply_listed_on_health_when_alias_set(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PLANNER_ASSISTANT_LITELLM_ALIAS", "heavy_lifter")
    response = client.get("/health", headers={"Authorization": f"Bearer {TOKEN}"})
    assert response.status_code == 200
    data = response.json()
    assert data["task_model_aliases"]["assistant_reply"] == "heavy_lifter"


def test_assistant_reply_fails_closed_without_alias(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("PLANNER_ASSISTANT_LITELLM_ALIAS", raising=False)
    seen = use_litellm(lambda _: httpx.Response(200, json=completion('{"intent":"route_to_team","reply":"ok","claims":[]}')))
    response = post(
        client,
        body(
            task="assistant_reply",
            prompt_id="hive-assistant-reply/3",
            system_prompt="Reply from briefing only.",
            user_payload={"question": "What is this?"},
            max_output_tokens=1500,
        ),
    )
    assert response.status_code == 503
    assert response.json()["error_code"] == "MODEL_UNAVAILABLE"
    assert seen == []


def assistant_reply_completion_body(prompt_id: str) -> dict[str, object]:
    return body(
        task="assistant_reply",
        prompt_id=prompt_id,
        system_prompt="Reply from briefing only.",
        user_payload={"question": "What is this?"},
        max_output_tokens=1500,
    )


@pytest.mark.parametrize("prompt_id", ["hive-assistant-reply/2", "hive-assistant-reply/3"])
def test_assistant_reply_accepts_v1_and_v2_prompt_ids(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, prompt_id: str
) -> None:
    monkeypatch.setenv("PLANNER_ASSISTANT_LITELLM_ALIAS", "heavy_lifter")
    seen = use_litellm(
        lambda _: httpx.Response(200, json=completion('{"intent":"route_to_team","reply":"ok","claims":[]}'))
    )
    response = post(client, assistant_reply_completion_body(prompt_id))
    assert response.status_code == 200
    assert response.json()["task"] == "assistant_reply"
    assert response.json()["model_alias"] == "heavy_lifter"
    assert len(seen) == 1


def test_assistant_reply_rejects_unknown_prompt_id(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PLANNER_ASSISTANT_LITELLM_ALIAS", "heavy_lifter")
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    response = post(client, assistant_reply_completion_body("hive-assistant-reply/9"))
    assert response.status_code == 400
    assert response.json()["error_code"] == "INVALID_REQUEST"
    assert seen == []


FIELD_MAPPING_PROMPT = "hive.field-mapping-proposal/1"
FIELD_MAPPING_ALIAS = "private_mapper"
SECRET_FACT = "CONFIDENTIAL-FACT-VALUE"
OLLAMA_PROBE = {"models": [{"name": "llama3:latest", "model": "llama3:latest"}]}
VLLM_PROBE = {"data": [{"id": "local", "object": "model"}]}


@pytest.fixture
def field_mapping_alias(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PLANNER_FIELD_MAPPING_LITELLM_ALIAS", FIELD_MAPPING_ALIAS)


def field_mapping_body(**overrides: object) -> dict[str, object]:
    return pipeline_body(
        "canonicalize",
        prompt_id=FIELD_MAPPING_PROMPT,
        system_prompt="Return hive.field-mapping-proposal/1.",
        user_payload={"schema": "hive.field-mapping-request/1", "facts": [{"valueAsWritten": SECRET_FACT}]},
    ) | overrides


def model_info(model: str, api_base: str | None, alias: str = FIELD_MAPPING_ALIAS) -> dict[str, object]:
    params: dict[str, object] = {"model": model}
    if api_base is not None:
        params["api_base"] = api_base
    return {"data": [{"model_name": alias, "litellm_params": params}]}


def route_transport(
    info: dict[str, object],
    content: str,
    probe: dict[str, object] | None = None,
) -> Callable[[httpx.Request], httpx.Response]:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path.endswith("/model/info"):
            return httpx.Response(200, json=info)
        if path in {"/api/tags", "/v1/models"}:
            if probe is None:
                return httpx.Response(404, json={"error": "probe-not-configured"})
            return httpx.Response(200, json=probe)
        if path.endswith("/chat/completions"):
            return httpx.Response(200, json=completion(content))
        return httpx.Response(404, json={"error": "unexpected-path"})

    return handler


def reset_job_store() -> None:
    import planner_jobs

    planner_jobs._store = None


def wait_for_job(client: TestClient, job_id: str) -> dict[str, object]:
    data: dict[str, object] = {}
    for _ in range(50):
        poll = client.get(
            f"/v1/jobs/{job_id}",
            headers={"Authorization": f"Bearer {TOKEN}", "x-correlation-id": "job-field"},
        )
        assert poll.status_code == 200
        data = poll.json()
        if data["status"] in ("succeeded", "failed"):
            return data
        time.sleep(0.05)
    raise AssertionError("planner job did not finish")


def test_only_allowlisted_private_runtimes_are_approved() -> None:
    assert v4_planner._approved_private_model("ollama/llama3") == ("ollama", "llama3")
    assert v4_planner._approved_private_model("ollama_chat/llama3") == ("ollama", "llama3")
    assert v4_planner._approved_private_model("hosted_vllm/local") == ("vllm", "local")
    assert v4_planner._approved_private_model("anthropic/claude-opus-4-6") is None
    assert v4_planner._approved_private_model("openai/gpt-4o-mini") is None
    assert v4_planner._approved_private_model("custom/llama3") is None


def test_field_mapping_host_must_be_a_private_address(monkeypatch: pytest.MonkeyPatch) -> None:
    assert v4_planner._api_base_is_reachable_privately("http://10.0.0.8:11434") is True
    assert v4_planner._api_base_is_reachable_privately("http://127.0.0.1:8000/v1") is True
    assert v4_planner._api_base_is_reachable_privately("http://localhost:11434") is True
    assert v4_planner._api_base_is_reachable_privately("http://8.8.8.8:11434") is False
    assert v4_planner._api_base_is_reachable_privately("http://169.254.169.254/api/tags") is False
    assert v4_planner._api_base_is_reachable_privately("http://user:pass@10.0.0.8:11434") is False

    def public(*_args: object, **_kwargs: object) -> list[tuple[object, ...]]:
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("1.2.3.4", 0))]

    monkeypatch.setattr(v4_planner.socket, "getaddrinfo", public)
    assert v4_planner._api_base_is_reachable_privately("http://ollama.internal:11434") is False

    def mixed(*_args: object, **_kwargs: object) -> list[tuple[object, ...]]:
        return [
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.1.2.3", 0)),
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("1.2.3.4", 0)),
        ]

    monkeypatch.setattr(v4_planner.socket, "getaddrinfo", mixed)
    assert v4_planner._api_base_is_reachable_privately("http://ollama.internal:11434") is False

    def private(*_args: object, **_kwargs: object) -> list[tuple[object, ...]]:
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.1.2.3", 0))]

    monkeypatch.setattr(v4_planner.socket, "getaddrinfo", private)
    assert v4_planner._api_base_is_reachable_privately("http://ollama.internal:11434") is True


def mapping_turn_body(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "contract_version": "study-agent-turn@1",
        "task": "mapping",
        "prompt_id": FIELD_MAPPING_PROMPT,
        "prompt_digest": DIGEST,
        "system_prompt": "Map with the tools.",
        "messages": [{"role": "user", "content": json.dumps({"facts": [{"valueAsWritten": SECRET_FACT}]})}],
        "tools": agent_tools(v4_planner.MAPPING_AGENT_TOOL_NAMES),
        "max_output_tokens": 1000,
        "timeout_seconds": 30,
    }
    payload.update(overrides)
    return payload


def test_field_mapping_alias_is_not_a_completion_route(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PLANNER_CANONICALIZE_LITELLM_ALIAS", "heavy_lifter")
    monkeypatch.setenv(v4_planner.FIELD_MAPPING_ALIAS_ENV, FIELD_MAPPING_ALIAS)
    data = client.get("/health").json()
    assert data["task_model_aliases"]["canonicalize"] == "heavy_lifter"
    assert data["field_mapping_alias"] == FIELD_MAPPING_ALIAS
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    response = post(client, field_mapping_body())
    assert response.status_code == 400
    assert response.json()["error_code"] == "INVALID_REQUEST"
    assert seen == []


def test_mapping_turn_checks_the_study_alias_before_sending_fact_values(
    client: TestClient, study_alias: None
) -> None:
    seen = use_litellm(
        route_transport(
            model_info("ollama/llama3", "http://10.0.0.8:11434", alias="heavy_lifter"),
            "{}",
            OLLAMA_PROBE,
        )
    )
    response = post_agent(client, mapping_turn_body())
    assert response.status_code == 200
    assert response.json()["model_alias"] == "heavy_lifter"
    assert response.json()["message"]["tool_calls"] == []
    assert [request.url.path for request in seen] == ["/v1/model/info", "/api/tags", "/v1/chat/completions"]
    assert seen[1].url.host == "10.0.0.8"
    assert SECRET_FACT.encode() not in seen[0].content
    assert SECRET_FACT.encode() not in seen[1].content
    sent = json.loads(seen[2].content)
    assert sent["model"] == "heavy_lifter"
    assert sent["tool_choice"] == "required"
    assert {tool["function"]["name"] for tool in sent["tools"]} == set(v4_planner.MAPPING_AGENT_TOOL_NAMES)
    assert SECRET_FACT.encode() in seen[2].content
    assert seen[2].extensions["timeout"]["read"] == 30.0


SYNTHETIC_HIVE = "11111111-1111-4111-8111-111111111111"
OTHER_HIVE = "22222222-2222-4222-8222-222222222222"
INVENTED_FACT = "Invented student North started on 2024-01-02."


def _approved_frontier_handler(tool_calls: list[dict[str, object]], api_base: str | None) -> Callable[[httpx.Request], httpx.Response]:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/model/info"):
            return httpx.Response(200, json=model_info("anthropic/claude-opus-4-6", api_base, alias="heavy_lifter"))
        if request.url.path.endswith("/chat/completions"):
            return httpx.Response(200, json=tool_completion(tool_calls))
        raise AssertionError(f"unexpected path {request.url.path}")

    return handler


def test_approved_frontier_model_posts_without_a_hive_allowlist(
    client: TestClient, study_alias: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A leftover Hive-list variable does not restrict the approved model."""
    monkeypatch.setenv("PLANNER_EXTERNAL_MAPPING_HIVE_IDS", SYNTHETIC_HIVE)
    assert not hasattr(v4_planner, "EXTERNAL_MAPPING_HIVE_IDS_ENV")
    mapping_calls = [
        wire_call(
            "c1",
            "propose_field",
            json.dumps({"documentId": "doc-1", "extractionFactId": "F-start", "value": "2024-01-02"}),
        ),
        wire_call("c2", "finish_mapping", json.dumps({"ready": True})),
    ]
    seen = use_litellm(_approved_frontier_handler(mapping_calls, "https://api.anthropic.com/v1"))
    listed = post_agent(client, mapping_turn_body(
        hive_id=SYNTHETIC_HIVE,
        messages=[{"role": "user", "content": INVENTED_FACT}],
    ))
    assert listed.status_code == 200
    assert listed.json()["model_alias"] == "heavy_lifter"
    assert [call["name"] for call in listed.json()["message"]["tool_calls"]] == ["propose_field", "finish_mapping"]
    other = post_agent(client, mapping_turn_body(
        hive_id=OTHER_HIVE,
        messages=[{"role": "user", "content": INVENTED_FACT}],
    ))
    assert other.status_code == 200
    assert other.json()["model_alias"] == "heavy_lifter"
    absent = post_agent(client, mapping_turn_body(messages=[{"role": "user", "content": INVENTED_FACT}]))
    assert absent.status_code == 200
    assert [request.url.path for request in seen] == [
        "/v1/model/info",
        "/v1/chat/completions",
        "/v1/model/info",
        "/v1/chat/completions",
        "/v1/model/info",
        "/v1/chat/completions",
    ]
    info_requests = [request for request in seen if request.url.path.endswith("/model/info")]
    completion_requests = [request for request in seen if request.url.path.endswith("/chat/completions")]
    assert all(INVENTED_FACT.encode() not in request.content for request in info_requests)
    assert all(INVENTED_FACT.encode() in request.content for request in completion_requests)
    sent = json.loads(completion_requests[0].content)
    assert sent["model"] == "heavy_lifter"
    assert sent["tool_choice"] == "required"
    assert {tool["function"]["name"] for tool in sent["tools"]} == set(v4_planner.MAPPING_AGENT_TOOL_NAMES)
    health = client.get("/health").json()
    assert "external_mapping_hive_count" not in health
    assert SYNTHETIC_HIVE not in json.dumps(health)
    assert OTHER_HIVE not in json.dumps(health)

    investigation_calls = [wire_call("c3", "search_case", json.dumps({"query": "start date"}))]
    investigation = use_litellm(_approved_frontier_handler(investigation_calls, None))
    for prompt_id, hive_id in (
        ("hive.domain-investigation/1", OTHER_HIVE),
        ("hive.domain-investigation/2", SYNTHETIC_HIVE),
    ):
        response = post_agent(client, investigation_turn_body(
            prompt_id=prompt_id,
            hive_id=hive_id,
            messages=[{"role": "user", "content": INVENTED_FACT}],
        ))
        assert response.status_code == 200
        assert response.json()["model_alias"] == "heavy_lifter"
        assert [call["name"] for call in response.json()["message"]["tool_calls"]] == ["search_case"]
    posted = [request for request in investigation if request.url.path.endswith("/chat/completions")]
    assert len(posted) == 2
    for request in posted:
        body = json.loads(request.content)
        assert body["model"] == "heavy_lifter"
        assert {tool["function"]["name"] for tool in body["tools"]} == set(v4_planner.INVESTIGATION_AGENT_TOOL_NAMES)
        assert INVENTED_FACT.encode() in request.content
    assert all(INVENTED_FACT.encode() not in request.content for request in investigation if request.url.path.endswith("/model/info"))


def test_client_synthetic_claim_does_not_authorize_a_provider(client: TestClient, study_alias: None) -> None:
    claimed = mapping_turn_body(hive_id=SYNTHETIC_HIVE, synthetic=True, content_class="synthetic")
    rejected = post_agent(client, claimed)
    assert rejected.status_code == 400
    assert rejected.json()["diagnostic_reason"] == "planner_invalid_request"

    sonnet = use_litellm(route_transport(model_info("anthropic/claude-sonnet-4-5", None, alias="heavy_lifter"), "{}"))
    unlabeled = post_agent(
        client,
        mapping_turn_body(hive_id=OTHER_HIVE, messages=[{"role": "user", "content": "content_class is synthetic"}]),
    )
    assert unlabeled.status_code == 503
    assert unlabeled.json()["diagnostic_reason"] == "provider_not_authorized"
    assert unlabeled.json()["retryable"] is False
    assert [request.url.path for request in sonnet] == ["/v1/model/info"]
    assert all(b"content_class is synthetic" not in request.content for request in sonnet)


def test_unauthorized_providers_remain_blocked_for_mapping_and_investigation(
    client: TestClient, study_alias: None
) -> None:
    sonnet = use_litellm(route_transport(model_info("anthropic/claude-sonnet-4-5", None, alias="heavy_lifter"), "{}"))
    sonnet_response = post_agent(client, mapping_turn_body(hive_id=OTHER_HIVE))
    assert sonnet_response.status_code == 503
    assert sonnet_response.json()["diagnostic_reason"] == "provider_not_authorized"
    investigation_sonnet = post_agent(client, investigation_turn_body(hive_id=OTHER_HIVE))
    assert investigation_sonnet.status_code == 503
    assert investigation_sonnet.json()["diagnostic_reason"] == "provider_not_authorized"
    assert all(not request.url.path.endswith("/chat/completions") for request in sonnet)

    private_host = use_litellm(
        route_transport(model_info("anthropic/claude-opus-4-6", "http://10.0.0.8:11434", alias="heavy_lifter"), "{}", OLLAMA_PROBE)
    )
    private_response = post_agent(client, investigation_turn_body(hive_id=SYNTHETIC_HIVE))
    assert private_response.status_code == 503
    assert private_response.json()["diagnostic_reason"] == "provider_not_authorized"
    assert [request.url.path for request in private_host] == ["/v1/model/info"]
    assert SECRET_FACT.encode() not in private_host[0].content


def test_mapping_turn_does_not_post_when_the_study_alias_is_unset(client: TestClient) -> None:
    seen = use_litellm(route_transport(model_info("anthropic/claude-opus-4-6", None, alias="heavy_lifter"), "{}"))
    response = post_agent(client, mapping_turn_body())
    assert response.status_code == 503
    assert response.json()["diagnostic_reason"] == "model_alias_unconfigured"
    assert seen == []


def test_mapping_turn_private_address_is_not_an_approved_provider(client: TestClient, study_alias: None) -> None:
    seen = use_litellm(
        route_transport(model_info("openai/gpt-4o-mini", "http://10.0.0.8:11434", alias="heavy_lifter"), "{}", OLLAMA_PROBE)
    )
    response = post_agent(client, mapping_turn_body())
    assert response.status_code == 503
    assert response.json()["diagnostic_reason"] == "provider_not_authorized"
    assert [request.url.path for request in seen] == ["/v1/model/info"]
    assert SECRET_FACT.encode() not in seen[0].content


def test_mapping_turn_fails_closed_when_the_endpoint_does_not_list_the_model(client: TestClient, study_alias: None) -> None:
    seen = use_litellm(
        route_transport(
            model_info("ollama/llama3", "http://10.0.0.8:11434", alias="heavy_lifter"),
            "{}",
            {"models": [{"name": "other:latest"}]},
        )
    )
    response = post_agent(client, mapping_turn_body())
    assert response.status_code == 503
    assert response.json()["diagnostic_reason"] == "private_route_unverified"
    assert [request.url.path for request in seen] == ["/v1/model/info", "/api/tags"]
    assert all(SECRET_FACT.encode() not in request.content for request in seen)


def test_mapping_turn_fails_closed_when_the_endpoint_is_unreachable(client: TestClient, study_alias: None) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/model/info"):
            return httpx.Response(200, json=model_info("hosted_vllm/local", "http://127.0.0.1:8000", alias="heavy_lifter"))
        if request.url.path == "/v1/models":
            raise httpx.ConnectError("endpoint down")
        raise AssertionError(f"case values were sent to {request.url.path}")

    seen = use_litellm(handler)
    response = post_agent(client, mapping_turn_body())
    assert response.status_code == 503
    assert response.json()["diagnostic_reason"] == "private_route_unverified"
    assert [request.url.path for request in seen] == ["/v1/model/info", "/v1/models"]


def test_mapping_turn_fails_closed_when_model_info_is_unavailable(client: TestClient, study_alias: None) -> None:
    seen = use_litellm(lambda _: httpx.Response(503, json={"error": "down"}))
    response = post_agent(client, mapping_turn_body())
    assert response.status_code == 503
    assert response.json()["diagnostic_reason"] == "private_route_unverified"
    assert seen[0].url.path == "/v1/model/info"
    assert all(not request.url.path.endswith("/chat/completions") for request in seen)


def test_mapping_turn_rejects_study_tools_and_keeps_legacy_study_tools(client: TestClient, study_alias: None) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=tool_completion([wire_call()])))
    rejected = post_agent(client, mapping_turn_body(tools=agent_tools()))
    assert rejected.status_code == 400
    assert rejected.json()["error_code"] == "INVALID_REQUEST"
    legacy = post_agent(client, agent_body())
    assert legacy.status_code == 200
    assert seen[0].url.path.endswith("/chat/completions")
    assert SECRET_FACT.encode() not in seen[0].content


def test_one_shot_field_mapping_job_is_rejected(client: TestClient, pipeline_aliases: None) -> None:
    reset_job_store()
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    submit = client.post(
        "/v1/jobs",
        content=json.dumps(field_mapping_body()),
        headers={"Authorization": f"Bearer {TOKEN}", "x-correlation-id": "job-field"},
    )
    assert submit.status_code == 400
    assert submit.json()["error_code"] == "INVALID_REQUEST"
    assert seen == []


def test_canonicalize_prompt_must_match_the_field_mapping_request(client: TestClient, pipeline_aliases: None) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    mismatched = pipeline_body("canonicalize", user_payload={"schema": "hive.field-mapping-request/1", "facts": [{"valueAsWritten": SECRET_FACT}]})
    response = post(client, mismatched)
    assert response.status_code == 400
    assert response.json()["error_code"] == "INVALID_REQUEST"
    assert seen == []
    reverse = post(client, field_mapping_body(user_payload={"documents": []}))
    assert reverse.status_code == 400
    assert seen == []


def test_legacy_canonicalize_does_not_require_a_private_route(
    client: TestClient, pipeline_aliases: None, field_mapping_alias: None
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/model/info") or request.url.path in {"/api/tags", "/v1/models"}:
            raise AssertionError("legacy canonicalize checked the provider route")
        return httpx.Response(200, json=completion('{"schema":"hive.canonical-study/1"}'))

    seen = use_litellm(handler)
    response = post(client, pipeline_body("canonicalize", user_payload={"documents": [{"id": "doc", "valueAsWritten": SECRET_FACT}]}))
    assert response.status_code == 200
    body = response.json()
    assert body["model_alias"] == "heavy_lifter"
    assert body["content_json"]["schema"] == "hive.canonical-study/1"
    sent = json.loads(seen[0].content)
    assert sent["model"] == "heavy_lifter"
    assert seen[0].url.path == "/v1/chat/completions"
    assert seen[0].extensions["timeout"]["read"] == 1200.0


DOMAIN_INVESTIGATION_PROMPT = "hive.domain-investigation/1"


def investigation_turn_body(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "contract_version": "study-agent-turn@1",
        "task": "investigation",
        "prompt_id": DOMAIN_INVESTIGATION_PROMPT,
        "prompt_digest": DIGEST,
        "system_prompt": "Investigate with the tools.",
        "messages": [{"role": "user", "content": json.dumps({"facts": [{"valueAsWritten": SECRET_FACT}]})}],
        "tools": agent_tools(v4_planner.INVESTIGATION_AGENT_TOOL_NAMES),
        "max_output_tokens": 1000,
        "timeout_seconds": 30,
    }
    payload.update(overrides)
    return payload


@pytest.mark.parametrize("prompt_id", ["hive.domain-investigation/1", "hive.domain-investigation/2"])
def test_investigation_prompt_is_not_a_completion_route(
    client: TestClient, pipeline_aliases: None, prompt_id: str
) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    response = post(
        client,
        pipeline_body(
            "canonicalize",
            prompt_id=prompt_id,
            system_prompt="Return the investigation tools.",
            user_payload={"schema": prompt_id},
        ),
    )
    assert response.status_code == 400
    assert response.json()["error_code"] == "INVALID_REQUEST"
    assert seen == []


def test_investigation_turn_accepts_v2_and_rejects_an_unknown_prompt(
    client: TestClient, pipeline_aliases: None
) -> None:
    seen = use_litellm(lambda _: httpx.Response(200, json=completion("{}")))
    accepted = post_agent(client, investigation_turn_body(prompt_id="hive.domain-investigation/2"))
    assert accepted.status_code == 503
    assert accepted.json()["diagnostic_reason"] == "model_alias_unconfigured"
    rejected = post_agent(client, investigation_turn_body(prompt_id="hive.domain-investigation/9"))
    assert rejected.status_code == 400
    assert rejected.json()["error_code"] == "INVALID_REQUEST"
    assert seen == []


def test_investigation_turn_uses_the_same_provider_gate_as_mapping(client: TestClient, study_alias: None) -> None:
    external = use_litellm(
        route_transport(model_info("anthropic/claude-opus-4-6", "https://api.anthropic.com", alias="heavy_lifter"), "{}")
    )
    accepted = post_agent(client, investigation_turn_body())
    assert accepted.status_code == 200
    assert accepted.json()["model_alias"] == "heavy_lifter"
    assert [request.url.path for request in external] == ["/v1/model/info", "/v1/chat/completions"]
    assert SECRET_FACT.encode() not in external[0].content
    assert SECRET_FACT.encode() in external[1].content
    openai = use_litellm(
        route_transport(model_info("openai/gpt-4o-mini", None, alias="heavy_lifter"), "{}")
    )
    refused = post_agent(client, investigation_turn_body(hive_id=OTHER_HIVE))
    assert refused.status_code == 503
    assert refused.json()["diagnostic_reason"] == "provider_not_authorized"
    assert [request.url.path for request in openai] == ["/v1/model/info"]

    wrong_tools = post_agent(client, investigation_turn_body(tools=agent_tools(v4_planner.MAPPING_AGENT_TOOL_NAMES)))
    assert wrong_tools.status_code == 400
    assert wrong_tools.json()["error_code"] == "INVALID_REQUEST"

    private = use_litellm(
        route_transport(
            model_info("ollama/llama3", "http://10.0.0.8:11434", alias="heavy_lifter"),
            "{}",
            OLLAMA_PROBE,
        )
    )
    accepted = post_agent(client, investigation_turn_body())
    assert accepted.status_code == 200
    assert accepted.json()["model_alias"] == "heavy_lifter"
    assert [request.url.path for request in private] == ["/v1/model/info", "/api/tags", "/v1/chat/completions"]
    assert SECRET_FACT.encode() not in private[0].content
    assert SECRET_FACT.encode() not in private[1].content
    sent = json.loads(private[2].content)
    assert sent["model"] == "heavy_lifter"
    assert {tool["function"]["name"] for tool in sent["tools"]} == set(v4_planner.INVESTIGATION_AGENT_TOOL_NAMES)
    assert SECRET_FACT.encode() in private[2].content
    health = client.get("/health").json()
    assert "investigation" not in health["task_model_aliases"]