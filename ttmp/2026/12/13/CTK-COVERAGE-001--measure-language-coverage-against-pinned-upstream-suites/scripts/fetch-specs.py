"""Restore local reading copies for the December 13 tickets with Python 3.12+ and curl."""
import hashlib
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import zipfile

ticket = Path(__file__).resolve().parents[1]


def verify(path, expected):
    actual = hashlib.sha256(path.read_bytes()).hexdigest()
    if actual != expected:
        raise ValueError(f"SHA-256 mismatch for {path.name}, got {actual}, expected {expected}")


for pin in json.loads((ticket / "sources/specs.json").read_text()):
    folder, = ticket.parent.glob(pin["ticket"] + "--*")
    dest = folder / "sources/specs"
    dest.mkdir(parents=True, exist_ok=True)
    path = dest / pin["file"]
    with tempfile.TemporaryDirectory(dir=dest) as tmp:
        staging = Path(tmp)
        if not path.exists():
            part = staging / path.name
            subprocess.run(["curl", "-fsSL", "--proto", "=https", "--proto-redir", "=https",
                            "-o", part, pin["url"]], check=True)
            verify(part, pin["sha256"])
            part.rename(path)
        verify(path, pin["sha256"])
        print("Verified", pin["ticket"], path.name)
        if path.suffix == ".gz" and not (dest / "HyperSpec").exists():
            with tarfile.open(path) as archive:
                archive.extractall(staging, filter="data")
            (staging / "HyperSpec").rename(dest / "HyperSpec")
        if path.suffix == ".zip" and not (dest / "elixir-1.15.1").exists():
            with zipfile.ZipFile(path) as archive:
                archive.extractall(staging / "elixir")
            (staging / "elixir").rename(dest / "elixir-1.15.1")
