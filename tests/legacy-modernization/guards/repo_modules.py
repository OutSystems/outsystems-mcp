"""Load repo files that aren't importable packages, for the tests in this folder.

app/lib/workflows.py lives outside any package, so the tests load it by path. Each module is registered in sys.modules before it
runs, as a normal import would, so a dataclass or a relative lookup inside it
resolves the module by name.
"""

import importlib.util
import sys
from pathlib import Path
from types import ModuleType

ROOT = Path(__file__).resolve().parents[3] / "legacy-modernization"
WORKFLOWS = ROOT / "app" / "lib" / "workflows.py"


def load(path: Path, name: str) -> ModuleType:
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    try:
        spec.loader.exec_module(module)
    except BaseException:
        del sys.modules[name]
        raise
    return module


def load_workflows() -> ModuleType:
    return load(WORKFLOWS, "repo_workflows")

