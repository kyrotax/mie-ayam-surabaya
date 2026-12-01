"""Unit tests & static AST verification untuk konfigurasi Modal ml/modal_app.py."""

import ast
import importlib.util
import sys
import types
from pathlib import Path

ML_DIR = Path(__file__).resolve().parents[1]
MODAL_APP_PATH = ML_DIR / "modal_app.py"


class _FakeImage:
    """Mock chainable modal.Image untuk pengujian lokal tanpa paket modal."""

    def __init__(self):
        self.calls = []

    @classmethod
    def debian_slim(cls, **kwargs):
        inst = cls()
        inst.calls.append(("debian_slim", kwargs))
        return inst

    def apt_install(self, *args, **kwargs):
        self.calls.append(("apt_install", args, kwargs))
        return self

    def pip_install(self, *args, **kwargs):
        self.calls.append(("pip_install", args, kwargs))
        return self

    def env(self, env_vars):
        self.calls.append(("env", dict(env_vars)))
        return self

    def workdir(self, path):
        self.calls.append(("workdir", path))
        return self

    def add_local_dir(self, local_path, remote_path=None, ignore=None):
        self.calls.append(("add_local_dir", Path(local_path), remote_path, list(ignore or [])))
        return self


def _build_fake_modal():
    """Membangun modul tiruan modal agar modal_app.py bisa diimpor di test terisolasi."""
    recorded = {"functions": [], "secrets": [], "volumes": [], "apps": []}

    class _FakeApp:
        def __init__(self, name):
            self.name = name
            recorded["apps"].append(name)

        def function(self, **kwargs):
            def decorator(fn):
                recorded["functions"].append((kwargs, fn))
                return fn

            return decorator

    fake_modal = types.ModuleType("modal")
    fake_modal.App = _FakeApp
    fake_modal.Image = _FakeImage
    fake_modal.Volume = types.SimpleNamespace(
        from_name=lambda name, create_if_missing=False: recorded["volumes"].append(
            (name, create_if_missing)
        )
        or {"volume": name, "create_if_missing": create_if_missing}
    )
    fake_modal.Secret = types.SimpleNamespace(
        from_name=lambda name: recorded["secrets"].append(name) or {"secret": name}
    )
    fake_modal.concurrent = lambda max_inputs: (lambda fn: fn)
    fake_modal.asgi_app = lambda: (lambda fn: fn)
    return fake_modal, recorded


def test_modal_app_ast_and_syntax():
    """Memastikan ml/modal_app.py valid secara sintaks dan mendefinisikan simbol Modal utama."""
    source = MODAL_APP_PATH.read_text(encoding="utf-8")
    tree = ast.parse(source, filename=str(MODAL_APP_PATH))
    compile(tree, str(MODAL_APP_PATH), "exec")

    assigned_names = {
        target.id
        for node in tree.body
        if isinstance(node, ast.Assign)
        for target in node.targets
        if isinstance(target, ast.Name)
    }
    func_names = {
        node.name for node in tree.body if isinstance(node, ast.FunctionDef)
    }

    assert {"app", "volume", "image"}.issubset(assigned_names)
    assert "fastapi_app" in func_names
    assert "mie-ayam-surabaya-ml" in source
    assert "mie-ayam-ml-data" in source
    assert "mie-ayam-ml-secrets" in source
    assert "/data/feedback_staging" in source


def test_modal_app_configuration_and_entrypoint(monkeypatch, tmp_path):
    """Memverifikasi builder image, filter requirements, dan ASGI entrypoint dengan mock modal."""
    fake_modal, recorded = _build_fake_modal()
    monkeypatch.setitem(sys.modules, "modal", fake_modal)
    monkeypatch.setenv("FEEDBACK_STAGING_DIR", str(tmp_path / "feedback_staging"))
    monkeypatch.syspath_prepend(str(ML_DIR))

    spec = importlib.util.spec_from_file_location("test_modal_app_module", MODAL_APP_PATH)
    module = importlib.util.module_from_spec(spec)
    assert spec is not None and spec.loader is not None
    spec.loader.exec_module(module)

    assert recorded["apps"] == ["mie-ayam-surabaya-ml"]
    assert recorded["volumes"] == [("mie-ayam-ml-data", True)]
    assert recorded["secrets"] == ["mie-ayam-ml-secrets"]

    assert len(recorded["functions"]) == 1
    fn_kwargs, asgi_fn = recorded["functions"][0]
    assert fn_kwargs["cpu"] == 0.5
    assert fn_kwargs["memory"] == 1024
    assert fn_kwargs["scaledown_window"] == 60
    assert "/data" in fn_kwargs["volumes"]

    pip_calls = [c for c in module.image.calls if c[0] == "pip_install"]
    assert len(pip_calls) == 2
    assert pip_calls[0][2].get("index_url") == "https://download.pytorch.org/whl/cpu"

    other_pkgs = [p.lower() for p in pip_calls[1][1]]
    assert any(p.startswith("fastapi") for p in other_pkgs)
    assert not any(p.startswith("torch") or p.startswith("pytest") for p in other_pkgs)

    local_dir_calls = [c for c in module.image.calls if c[0] == "add_local_dir"]
    assert len(local_dir_calls) == 1
    assert local_dir_calls[0][1] == ML_DIR / "app"
    assert local_dir_calls[0][2] == "/app/app"
    assert "ocr/backups" in local_dir_calls[0][3]

    fastapi_instance = asgi_fn()
    assert (tmp_path / "feedback_staging").is_dir()
    assert getattr(fastapi_instance, "title", None) == "Mie Ayam Surabaya ML Service"
