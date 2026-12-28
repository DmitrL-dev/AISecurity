#!/usr/bin/env python3
"""Reduce OSV exports (npm.zip, PyPI.zip in the given folder) to {ecosystem: {name: 1 | [versions]}}.

Only MAL- records count. A record without a version list, or one that says "from 0 with no fix", covers the whole
package; otherwise only the listed versions are bad, because the package itself is legitimate.
"""
import json, re, sys, zipfile


def verdict(affected):
    for r in affected.get("ranges", []):
        events = r.get("events", [])
        if any(e.get("introduced") == "0" for e in events) and not any("fixed" in e or "last_affected" in e for e in events):
            return 1
    versions = sorted(set(affected.get("versions", [])))
    # Bounded ranges without a list say nothing we can match exactly, so they are left out.
    return versions if versions or affected.get("ranges") else 1


def main(folder, out):
    packages = {}
    for eco in ("npm", "PyPI"):
        names = packages[eco] = {}
        with zipfile.ZipFile(f"{folder}/{eco}.zip") as z:
            for entry in z.namelist():
                if not entry.startswith("MAL-"):
                    continue
                record = json.loads(z.read(entry))
                if record.get("withdrawn"):
                    continue
                for a in record.get("affected", []):
                    if a.get("package", {}).get("ecosystem") != eco:
                        continue
                    name = a["package"]["name"]
                    if eco == "PyPI":
                        name = re.sub(r"[-_.]+", "-", name).lower()
                    now, old = verdict(a), names.get(name)
                    if now or old:
                        names[name] = 1 if 1 in (now, old) else sorted(set((old or []) + now))
    with open(out, "w", encoding="utf-8") as f:
        json.dump(packages, f, ensure_ascii=False, separators=(",", ":"))
    for eco, names in packages.items():
        print(eco, len(names), "names,", sum(v == 1 for v in names.values()), "bad in every version")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
