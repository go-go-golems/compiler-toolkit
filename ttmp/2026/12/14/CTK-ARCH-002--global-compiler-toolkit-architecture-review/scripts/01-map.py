"""Run at repository root. Count declared workspace dependencies, not imports."""
import json
import subprocess

def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()

base = git("rev-parse", "6e5cf36^{commit}")
files = git("ls-tree", "-r", "--name-only", base, "apps", "packages").splitlines()
manifests = {path.rsplit("/",1)[0]: json.loads(git("show", base+":"+path))
             for path in files if path.endswith("/package.json") and path.count("/")==2}
names = {m["name"]:path for path,m in manifests.items()}
edges = {path: sorted(names[d] for d in m.get("dependencies",{}) if d in names)
         for path,m in manifests.items()}
print(json.dumps({"commit":base, "workspaces":len(edges),
                  "internalEdges":sum(map(len,edges.values())), "dependencies":edges}, indent=2))
