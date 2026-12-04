import subprocess
import sys


def git(*args):
    return subprocess.check_output(["git", *args], text=True)


def remote_refs(remote):
    refs = git("ls-remote", "--refs", remote, "refs/heads/main", "refs/entire/checkpoints/*")
    return {ref: oid for oid, ref in (line.split("\t") for line in refs.splitlines())}


def is_ancestor(older, newer):
    result = subprocess.run(["git", "merge-base", "--is-ancestor", older, newer])
    if result.returncode not in (0, 1):
        result.check_returncode()
    return result.returncode == 0


def sync(left, right):
    refs = {remote: remote_refs(remote) for remote in (left, right)}
    changed = sorted(ref for ref in refs[left].keys() | refs[right].keys()
                     if refs[left].get(ref) != refs[right].get(ref))
    if not changed:
        print("Main and session checkpoints match.")
        return

    for remote in (left, right):
        needed = [ref for ref in changed if ref in refs[remote]]
        if needed:
            git("fetch", "--no-tags", "--no-recurse-submodules", remote, *needed)

    updates = {left: [], right: []}
    conflicts = []
    for ref in changed:
        a, b = refs[left].get(ref), refs[right].get(ref)
        if b is None or (a and is_ancestor(b, a)):
            updates[right].append(f"{a}:{ref}")
        elif a is None or is_ancestor(a, b):
            updates[left].append(f"{b}:{ref}")
        else:
            conflicts.append(ref)

    for remote, refspecs in updates.items():
        if refspecs:
            git("push", remote, *refspecs)
    if conflicts:
        sys.exit("Divergent history. Reconcile these refs: " + ", ".join(conflicts))


if __name__ == "__main__":
    sync(*sys.argv[1:])
