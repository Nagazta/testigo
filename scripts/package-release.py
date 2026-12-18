"""Create a source + prebuilt UI bundle from tracked files (never live data)."""
from pathlib import Path
import hashlib
import json
import subprocess
import zipfile

root = Path(__file__).resolve().parent.parent
version = json.loads((root / "package.json").read_text())["version"]
prefix = f"Testigo-v{version}"
release = root / "release"
release.mkdir(exist_ok=True)
archive = release / f"{prefix}.zip"
assert (root / "dist/index.html").is_file(), "Build the UI first"
tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=root).decode().strip("\0").split("\0")
forbidden = {"node_modules", "data", "backups", "release", ".git"}
paths = []
for name in tracked:
    path = Path(name)
    if path.parts[0] in forbidden or any(part.startswith(".env") and part != ".env.example" for part in path.parts):
        raise RuntimeError(f"Unexpected sensitive tracked path: {name}")
    paths.append(root / path)
paths.extend(path for path in (root / "dist").rglob("*") if path.is_file() or path.is_symlink())
with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as bundle:
    for path in sorted(paths):
        if path.is_symlink() or not path.is_file() or root not in path.resolve().parents:
            raise RuntimeError(f"Unsafe packaging path: {path}")
        bundle.write(path, f"{prefix}/{path.relative_to(root).as_posix()}")
with zipfile.ZipFile(archive) as bundle:
    assert bundle.testzip() is None
    for required in ("package.json", "package-lock.json", "dist/index.html", "LICENSE", "Setup-Testigo.cmd"):
        assert f"{prefix}/{required}" in bundle.namelist()
digest = hashlib.sha256(archive.read_bytes()).hexdigest()
(release / "SHA256SUMS.txt").write_text(f"{digest}  {archive.name}\n")
print(f"{archive.name}: {archive.stat().st_size} bytes, SHA-256 {digest}")
