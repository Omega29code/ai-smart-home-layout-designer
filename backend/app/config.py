"""Application configuration and filesystem paths."""

from pathlib import Path

BACKEND_DIR: Path = Path(__file__).resolve().parent.parent
WORKSPACE_ROOT: Path = BACKEND_DIR.parent
DATA_DIR: Path = BACKEND_DIR / "data"
DB_PATH: Path = DATA_DIR / "projects.db"
DXF_STORAGE_DIR: Path = DATA_DIR / "dxf_files"


def ensure_data_dirs() -> None:
    """Create required data and DXF storage directories if missing."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    DXF_STORAGE_DIR.mkdir(parents=True, exist_ok=True)


ensure_data_dirs()
