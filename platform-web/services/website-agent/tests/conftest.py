import sys
import os
from pathlib import Path

os.environ["AI_STUB"] = "true"
os.environ["DEPLOY_STUB"] = "true"
os.environ["USE_IN_MEMORY_REPO"] = "true"

# Ensure src is in sys.path
SRC_DIR = Path(__file__).resolve().parent.parent / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))
