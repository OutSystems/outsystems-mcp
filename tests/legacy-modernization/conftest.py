"""Put guards/ on the import path: the plugin-text checks there are plain scripts."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "guards"))
