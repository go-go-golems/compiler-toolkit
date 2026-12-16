"""Regenerate from the two measured revisions, never from a working tree."""
from contextlib import contextmanager
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import json
import shutil
import subprocess
from tempfile import TemporaryDirectory
import tarfile

here = Path(__file__).resolve().parent
root = here.parents[6]
paths = ['apps/common-lisp/package.json', 'apps/common-lisp/src']
versions = {'before': '8df03f6', 'candidate': '01ccbcf'}


def git(*args):
    return subprocess.check_output(['git', *args], cwd=root)


def digest(parts):
    h = sha256()
    for path in sorted(parts):
        h.update(path.encode() + b'\x00' + sha256(parts[path]).digest())
    return h.hexdigest()


def verified_inputs(pin):
    fixture = root/'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/47-input.lisp'
    drivers = [*here.glob('*'), root/'tools/uu/timed.sh', root/'tools/uu/calib.c']
    parts = {p.relative_to(root).as_posix(): p.read_bytes() for p in drivers if p.is_file()}
    driver = digest(parts)
    parts[fixture.relative_to(root).as_posix()] = fixture.read_bytes()
    assert digest(parts) == pin, 'Gate workload files differ from their qualification digest'
    return fixture, driver


if __name__ == '__main__':
    manifest = {}
    for name, revision in versions.items():
        commit = git('rev-parse', revision).decode().strip()
        with tarfile.open(fileobj=BytesIO(git('archive', commit, *paths))) as archive:
            files = {f.name: archive.extractfile(f).read() for f in archive if f.isfile()}
        manifest[name] = {'revision': commit, 'files': len(files), 'sha256': digest(files)}
    (here / 'sources.json').write_text(json.dumps(manifest, indent=2) + '\n')
    patch = git('-c', 'diff.suppressBlankEmpty=true', 'diff', '--full-index',
                versions['candidate'], versions['before'], '--', *paths)
    (here / 'before.patch').write_bytes(patch)


@contextmanager
def staged(version, driver):
    """Both workers import the same public package names from distinct roots."""
    manifest = json.loads((here / 'sources.json').read_text())
    with TemporaryDirectory() as tmp:
        workspace = Path(tmp)
        app = workspace / 'apps' / 'common-lisp'
        app.mkdir(parents=True)
        for path in paths:
            src, dst = root / path, workspace / path
            if src.is_dir():
                shutil.copytree(src, dst)
            else:
                shutil.copyfile(src, dst)
        if version == 'before':
            subprocess.run(['git', 'apply', str(here / 'before.patch')], cwd=workspace, check=True)
        files = {p.relative_to(workspace).as_posix(): p.read_bytes() for p in app.rglob('*') if p.is_file()}
        expected = manifest[version]
        assert len(files) == expected['files'], (len(files), expected)
        assert digest(files) == expected['sha256'], (digest(files), expected)
        for package in [app] + [root/'packages'/p for p in ('toolkit', 'mid', 'backend', 'run', 'rv32')]:
            name = json.loads((package / 'package.json').read_text())['name']
            link = workspace / 'node_modules' / name
            link.parent.mkdir(parents=True, exist_ok=True)
            link.symlink_to(package, target_is_directory=True)
        shutil.copyfile(here / driver, workspace / driver)
        yield workspace, expected
