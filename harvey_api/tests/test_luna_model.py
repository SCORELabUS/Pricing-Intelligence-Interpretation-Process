from types import SimpleNamespace
from unittest.mock import Mock

from harvey_api.config import Settings
from harvey_api.llm_client import OpenAIClient, OpenAIClientConfig


def test_default_luna_model_sends_a_text_request(monkeypatch, tmp_path):
    monkeypatch.setenv("HARVEY_STATIC_DIR", str(tmp_path))
    monkeypatch.delenv("OPENAI_MODEL", raising=False)
    settings = Settings(_env_file=None)
    assert settings.openai_model == "gpt-6-luna"

    client = OpenAIClient(OpenAIClientConfig(api_key="test-key", model=settings.openai_model))
    create = Mock(
        return_value=SimpleNamespace(
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(content='{"plan": []}'),
                    finish_reason="stop",
                )
            ]
        )
    )
    monkeypatch.setattr(client._client.chat.completions, "create", create)

    assert client.make_full_request("Draft a plan") == '{"plan": []}'
    create.assert_called_once_with(
        model="gpt-6-luna",
        messages=[{"role": "user", "content": "Draft a plan"}],
        reasoning_effort="high",
    )
