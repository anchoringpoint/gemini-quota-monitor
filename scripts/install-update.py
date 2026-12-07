"""Compatibility entry point for an explicitly selected ZIP and directory."""

from pathlib import Path
from runpy import run_path


if __name__ == '__main__':
    run_path(str(Path(__file__).with_name('auto-update.py')), run_name='__main__')
