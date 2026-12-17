"""Exercise the desktop routes against Hermes with an isolated profile."""
import asyncio
from unittest.mock import Mock

import pytest

from agent import models_dev
from hermes_cli import inventory
from hermes_council.dashboard import plugin_api as api


@pytest.mark.parametrize("cached", [["vendor/large", "Vendor/Small"], []])
def test_full_catalog_is_cache_only_and_preserves_curated_models(monkeypatch, cached):
    lookup = Mock(return_value=cached)
    picker = Mock(return_value={"providers": [
        {"slug": "example", "models": ["vendor/small", "extra"]},
        {"slug": "other", "models": ["unrelated"]},
    ]})
    monkeypatch.setattr(models_dev, "list_provider_models", lookup)
    monkeypatch.setattr(inventory, "load_picker_context", lambda: None)
    monkeypatch.setattr(inventory, "build_models_payload", picker)

    result = api.get_full_models(" Example ")
    lookup.assert_called_once_with("example", allow_network=False)
    picker.assert_called_once_with(None, for_picker=True, non_blocking_catalogs=True,
                                   probe_custom_providers=False)
    assert result["models"] == (cached + ["extra"] if cached else ["vendor/small", "extra"])


def test_desktop_first_save_and_reload(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    preset = asyncio.run(api.get_config())["preset"]
    seat = preset["members"][0]
    assert not seat["enabled"]
    seat.update(provider="openrouter", model="vendor/custom-id", enabled=True)
    payload = {"presets": {"default": preset}, "default_preset": "default"}
    assert "error" in asyncio.run(api.save_config(payload))
    preset["chairman"].update(provider="openrouter", model="chair")
    assert asyncio.run(api.save_config(payload)) == {"ok": True}
    saved = asyncio.run(api.get_config())["preset"]
    assert saved["members"][0] == seat
    assert saved["chairman"]["model"] == "chair"
