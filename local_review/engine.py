"""Local review transactions. Git trees are the unit of review, test and commit."""
import argparse
import codecs
from contextlib import contextmanager
import difflib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import signal
import subprocess
import sys
import tempfile

MAX_FILE = 1 << 20
DEFAULT_CHECK = "git diff --check"
STALE = "The revision changed. Keep your text, reload and review the current draft."
MOVED = "The source branch or Mac edits changed. Your draft is retained. Reconcile before committing."


class Refused(Exception):
    pass


def require(condition, message):
    if not condition:
        raise Refused(message)


def field(request, key, limit=1024):
    value = request.get(key)
    require(isinstance(value, str) and len(value) <= limit and "\0" not in value,
            "Missing or invalid " + key + ".")
    return value


def decode(data):
    require(len(data) <= MAX_FILE and b"\0" not in data, "Open a UTF-8 text file up to 1 MiB.")
    return data.decode("utf-8-sig")


def encode(previous, text):
    """A textarea normalizes separators. Preserve mixed endings on matching lines."""
    old = decode(previous)
    lines = re.split(r"\r\n?|\n", old)
    ends = re.findall(r"\r\n?|\n", old)
    incoming = re.split(r"\r\n?|\n", text)
    first = ends[0] if ends else "\n"
    styles = [first] * (len(incoming) - 1)
    if len(set(ends)) > 1:
        for _, i, end, j, stop in difflib.SequenceMatcher(None, lines, incoming).get_opcodes():
            n = min(end - i, stop - j, len(ends) - i, len(styles) - j)
            if n > 0:
                styles[j:j+n] = ends[i:i+n]
    raw = "".join(line + ending for line, ending in zip(incoming, styles + [""]))
    return (codecs.BOM_UTF8 if previous.startswith(codecs.BOM_UTF8) else b"") + raw.encode()


def private_dir(path):
    path.mkdir(parents=True, mode=0o700, exist_ok=True)
    st = path.stat()
    require(not path.is_symlink() and st.st_uid == os.getuid() and not st.st_mode & 0o077,
            "Choose a private review data directory owned by your account.")
    return path


def object_env():
    # No alternate checkout, lazy network fetch, replacements or inherited Git index.
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_") or
           k.startswith(("GIT_AUTHOR_", "GIT_COMMITTER_")) or k in ("GIT_CONFIG_NOSYSTEM", "GIT_CONFIG_GLOBAL")}
    env.update(GIT_ALLOW_PROTOCOL="", GIT_TERMINAL_PROMPT="0", GIT_NO_LAZY_FETCH="1",
               GIT_NO_REPLACE_OBJECTS="1", GIT_OPTIONAL_LOCKS="0", LC_ALL="C")
    return env


class Review:
    def __init__(self, repo, client, grove=None):
        self.repo = Path(repo).resolve(strict=True)
        require(client in ("mac", "web"), "Choose a local review client.")
        self.client, self.grove = client, grove
        self.env = object_env()
        self.private = {}
        require(self.git("rev-parse", "--show-toplevel").decode().rstrip("\n") == str(self.repo),
                "Open the root of a local Git checkout.")
        self.ref = self.git("symbolic-ref", "-q", "HEAD",
                            error="Check out a local branch before starting a review.").decode().strip()
        require(self.ref.startswith("refs/heads/"), "Choose a local branch.")
        self.branch = self.ref[len("refs/heads/"):]
        self.head = self.git("rev-parse", "--verify", "HEAD^{commit}",
                             error="Make an initial Git commit first.").decode().strip()
        home = Path(os.environ.get("GROVE_HOME", Path.home() / ".grove"))
        require(home.is_absolute(), "Use an absolute path for GROVE_HOME.")
        key = hashlib.sha256(os.fsencode(self.repo) + b"\0" + self.ref.encode()).hexdigest()
        require(self.repo not in (home.resolve(), *home.resolve().parents),
                "Store the review data outside your checkout.")
        reviews = private_dir(private_dir(home) / "reviews")
        self.root = private_dir(reviews / (client + "-" + key))
        self.path = self.root / "review.json"
        objects = self.git("rev-parse", "--path-format=absolute", "--git-path", "objects").decode().rstrip("\n")
        require(os.pathsep not in objects, "Choose a checkout path without a colon.")
        # Private drafts must not become reachable in the source repository.
        self.private = dict(GIT_OBJECT_DIRECTORY=str(private_dir(self.root / "objects")),
                            GIT_ALTERNATE_OBJECT_DIRECTORIES=objects)
        self.custom = os.environ.get("BANIAN_REVIEW_CHECK", "").strip()

    def git(self, *args, data=None, index=None, source=False, status=False,
            error="Git could not complete the operation. Check the repository and retry."):
        env = self.env.copy()
        if not source:
            env.update(self.private)
        if index:
            env["GIT_INDEX_FILE"] = str(index)
        cmd = ["git", "--literal-pathspecs", "-c", "core.hooksPath=/dev/null",
               "-c", "core.fsmonitor=false", "-c", "core.splitIndex=false",
               "-c", "core.whitespace=cr-at-eol", *args]
        result = subprocess.run(cmd, cwd=self.repo, env=env, input=data or b"",
                                capture_output=True, timeout=30)
        if status:
            return result.returncode, result.stdout
        require(result.returncode == 0, error)
        return result.stdout

    def entries(self, tree):
        items = {}
        for record in self.git("ls-tree", "-rz", tree).split(b"\0"):
            if record:
                entry, name = record.split(b"\t", 1)
                mode, kind, oid = entry.decode().split()
                items[name.decode()] = (mode, kind, oid)
        return items

    def raw(self, oid):
        size = int(self.git("cat-file", "-s", oid))
        require(size <= MAX_FILE, "Open a UTF-8 text file up to 1 MiB.")
        return self.git("cat-file", "blob", oid)

    def content(self, version, path):
        require(path in self.paths, "Select a tracked regular file.")
        if path in version["edits"]:
            return self.raw(version["edits"][path])
        if self.client == "mac":
            return self.raw(self.files[path][2])
        item = self.repo / path
        require(item.resolve() == item and item.is_file(), "The source is missing or is a link. Keep your draft.")
        with item.open("rb") as stream:
            return stream.read(MAX_FILE + 1)

    def native(self):
        if not self.grove:
            return []
        task = dict(action="export", branch=self.branch)
        result = subprocess.run([self.grove, "api", "--repo", self.repo], input=json.dumps(task).encode(),
                                capture_output=True, env=self.env, timeout=20)
        require(result.returncode == 0, "Could not read Mac private changes. Reopen Banian and try again.")
        response = json.loads(result.stdout)
        require(response["ok"] and response["data"]["branch"] == self.branch, MOVED)
        return response["data"]["changes"]

    def build_tree(self, edits, source=False):
        # Start at the exact parent, never a checkout or the user's staging area.
        with tempfile.TemporaryDirectory(dir=self.root) as tmp:
            index = Path(tmp) / "review.index"
            self.git("read-tree", self.base, source=source, index=index)
            rows = []
            for path, oid in sorted(edits.items()):
                if source:
                    actual = self.git("hash-object", "-w", "--stdin", data=self.raw(oid), source=True)
                    require(actual.decode().strip() == oid, "Could not verify a reviewed file.")
                rows.append(f"{self.files[path][0]} {oid}\t{path}\0")
            if rows:
                self.git("update-index", "-z", "--index-info", data="".join(rows).encode(),
                         source=source, index=index)
            return self.git("write-tree", source=source, index=index).decode().strip()

    def new(self, edits, issue):
        changed = sorted(p for p, oid in edits.items() if oid != self.files[p][2])
        tree = self.build_tree(edits)
        version = dict(revision=secrets.token_hex(16), base=self.base, tree=tree, issue=issue, edits=edits,
                       changed=changed, approved=False, check=None, kept=None)
        self.data["versions"].insert(0, version)
        self.v = version

    def select_parent(self, base):
        self.base = base
        self.files = self.entries(base)
        self.paths = [p for p, item in self.files.items() if item[0] in ("100644", "100755")]

    def start(self):
        self.select_parent(self.head)
        edits = {}
        for change in self.changes:
            name = change["path"]
            require(change["base"] == self.base and name in self.paths
                    and change["original"].encode() == self.raw(self.files[name][2]), MOVED)
            body = change["body"].encode()
            decode(body)
            edits[name] = self.git("hash-object", "-w", "--stdin", data=body).decode().strip()
        self.data.update(base=self.head, source=self.source)
        self.new(edits, "")
        self.stale = False

    @contextmanager
    def locked(self):
        with (self.root / "lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.changes = self.native()
            self.source = hashlib.sha256(json.dumps([self.head, self.changes], sort_keys=True).encode()).hexdigest()
            require(self.git("rev-parse", "HEAD").decode().strip() == self.head and
                    self.git("symbolic-ref", "HEAD").decode().strip() == self.ref, MOVED)
            if self.path.exists():
                self.data = json.loads(self.path.read_bytes())
                self.select_parent(self.data["base"])
                self.v = self.data["versions"][0]
                self.stale = self.source != self.data["source"]
            else:
                self.data = dict(versions=[])
                self.start()
                self.save()
            if self.v.get("intent"):
                intent = self.v.pop("intent")
                status, oid = self.git("rev-parse", "--verify", "refs/heads/" + intent["branch"], status=True)
                if status == 0 and oid.decode().strip() == intent["commit"]:
                    self.v["kept"] = intent
                self.save()
            yield

    def save(self):
        with tempfile.NamedTemporaryFile(dir=self.root, delete=False) as stream:
            stream.write(json.dumps(self.data, ensure_ascii=False).encode())
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(stream.name, self.path)

    def diff(self, version):
        return self.git("diff", "--no-ext-diff", "--no-textconv", "--no-color", "--text",
                        "--no-renames", "--full-index", version["base"], version["tree"]).decode()

    def view(self):
        def public(v):
            return {k: v[k] for k in ("revision", "base", "tree", "changed", "issue", "approved", "check", "kept")}
        return dict(public(self.v), branch=self.branch, source=self.source, head=self.head, stale=self.stale,
                    paths=self.paths, diff=self.diff(self.v), customCheck=self.custom,
                    history=[public(v) for v in self.data["versions"][1:]])

    def commit(self, req):
        v = self.v
        check = v["check"]
        require(v["approved"] and check and check["exit"] == 0 and check["tree"] == v["tree"]
                and check["revision"] == v["revision"] and check["command"] == field(req, "command"),
                "Approve this exact revision and run its check successfully before committing.")
        destination = field(req, "destination").strip()
        ref = "refs/heads/" + destination
        require(destination and not destination.startswith("-") and destination != self.branch and
                self.git("check-ref-format", ref, status=True)[0] == 0, "Choose a valid new local branch name.")
        message = field(req, "message", 16384).strip()
        require(message, "Enter a commit message.")
        tree = self.build_tree(v["edits"], source=True)
        require(tree == v["tree"], "The tree no longer matches the review. Nothing was committed.")
        commit = self.git("commit-tree", tree, "-p", self.base, data=(message+"\n").encode(), source=True,
                          error="Could not create a local commit. Check your Git author and disk space.").decode().strip()
        require(self.git("rev-parse", commit+"^{tree}", source=True).decode().strip() == tree,
                "The new commit failed verification.")
        v["intent"] = dict(branch=destination, tree=tree, commit=commit)
        self.save()
        # Git verifies and locks both refs in one transaction, even if another Git process moved the parent.
        batch = f"verify {self.ref} {self.base}\ncreate {ref} {commit}\n"
        self.git("update-ref", "--stdin", data=batch.encode(), source=True,
                 error="Cannot create this branch. Check the original tip and choose an unused branch name.")
        v["kept"] = v.pop("intent")

    def run(self, req):
        action = field(req, "action")
        with self.locked():
            v = self.v
            if action == "state":
                return self.view()
            require(field(req, "revision") == v["revision"], STALE)
            if action in ("read", "edit"):
                path = field(req, "path", 4096)
                data = self.content(v, path)
                text = decode(data)
                digest = hashlib.sha256(data).hexdigest()
                if action == "read":
                    pinned = path in v["edits"]
                    working = (not pinned and self.client == "web" and
                               self.git("hash-object", "--stdin", data=data).decode().strip() != self.files[path][2])
                    return dict(path=path, text=text, blob=digest, pinned=pinned, workingChange=working)
                require(not self.stale, MOVED)
                require(field(req, "blob") == digest, "The file changed. Keep your text and reopen the file.")
                text_input = field(req, "text", MAX_FILE)
                # Including an existing working file must preserve its bytes exactly.
                body = data if text_input == re.sub(r"\r\n?", "\n", text) else encode(data, text_input)
                decode(body)
                oid = self.git("hash-object", "-w", "--stdin", data=body).decode().strip()
                self.new({**v["edits"], path: oid}, v["issue"])
            elif action == "issue":
                require(not self.stale, MOVED)
                title = field(req, "issue").strip()
                require(title, "Give this change a title.")
                self.new(v["edits"], title)
            elif action == "start":
                require(field(req, "source") == self.source, MOVED)
                self.start()
            elif action in ("restore", "compare"):
                target = field(req, "target")
                prior = next((x for x in self.data["versions"][1:] if x["revision"] == target), None)
                require(prior, "Choose a previous revision.")
                if action == "compare":
                    return dict(revision=target, tree=prior["tree"], diff=self.diff(prior))
                require(not self.stale and prior["base"] == self.base, MOVED)
                self.new(prior["edits"], prior["issue"])
            else:
                require(not self.stale, MOVED)
                require(field(req, "tree") == v["tree"], STALE)
                require(v["changed"] and v["issue"], "Save your title and at least one changed file first.")
                require(not v["kept"], "This revision already has a local commit.")
                if action == "approve":
                    v["approved"] = True
                elif action == "check":
                    command = field(req, "command").strip()
                    run_id = secrets.token_hex(16)
                    v.update(run=run_id, check=None)
                elif action == "commit":
                    self.commit(req)
                else:
                    raise Refused("Unknown review action.")
            self.save()
            if action != "check":
                return self.view()
        # Checks never hold the draft lock. A slow or failed rerun cannot reuse a prior pass.
        code, output = self.check(v["tree"], command)
        with self.locked():
            prior = next((x for x in self.data["versions"] if x["revision"] == v["revision"]), None)
            require(prior and prior.get("run") == run_id, "A newer check superseded this run.")
            prior["check"] = dict(tree=v["tree"], revision=v["revision"], command=command,
                                  exit=code, output=output[:8192])
            self.save()
            require(self.v["revision"] == v["revision"], STALE)
            return self.view()

    def materialize(self, tree, folder):
        """Copy the actual Git objects. Checkout filters and export-ignore must not change check inputs."""
        entries = self.entries(tree)
        require(len(entries) <= 25000, "This check supports up to 25,000 files.")
        ids = []
        for name, (mode, _, oid) in entries.items():
            require(mode in ("100644", "100755") and not name.startswith("/") and
                    all(p not in ("", ".", "..", ".git") for p in name.lower().split("/")),
                    "A custom check needs a tree of regular files without links or submodules.")
            ids.append(oid)
        query = ("\n".join(ids) + "\n").encode()
        sizes = self.git("cat-file", "--batch-check=%(objectsize)", data=query).splitlines()
        require(sum(int(size) for size in sizes) <= 128 << 20, "The custom check exceeds 128 MiB.")
        blobs = self.git("cat-file", "--batch", data=query)
        offset = 0
        for name, (mode, _, oid) in entries.items():
            end = blobs.index(b"\n", offset)
            stored, kind, size = blobs[offset:end].decode().split()
            require(stored == oid and kind == "blob", "Could not read the reviewed tree.")
            offset = end + 1
            path = folder / name
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("xb") as f:
                f.write(blobs[offset:offset + int(size)])
            path.chmod(int(mode[-3:], 8))
            offset += int(size) + 1
        require(offset == len(blobs), "Could not verify the check input.")

    def check(self, tree, command):
        if command == DEFAULT_CHECK:
            code, output = self.git("diff", "--no-ext-diff", "--no-textconv", "--check",
                                    self.base, tree, status=True)
            return code, output[:8192].decode(errors="replace")
        argv = shlex.split(command)
        if len(argv) == 4 and argv[:2] == ["grep", "-Fxq"] and argv[3] in self.paths:
            blob = self.entries(tree)[argv[3]][2]
            result = subprocess.run(["grep", "-Fxq", "--", argv[2]], input=self.raw(blob),
                                    env=self.env, capture_output=True, timeout=5)
            return result.returncode, "Exact line found." if result.returncode == 0 else "No exact match."
        require(argv and command == self.custom,
                "Choose the built-in whitespace check, an exact-line grep, or the project check set at launch.")
        # A project check is explicitly configured by the local owner. Never run web-supplied shell code.
        with tempfile.TemporaryDirectory(dir=self.root) as tmp:
            home = Path(tmp)
            folder = private_dir(home / "project")
            self.materialize(tree, folder)
            with tempfile.TemporaryFile(dir=home) as log:
                process = subprocess.Popen(argv, cwd=folder, stdin=subprocess.DEVNULL, stdout=log,
                                           stderr=log, start_new_session=True,
                                           env=dict(PATH=os.environ["PATH"], HOME=tmp, TMPDIR=tmp, CI="1"))
                try:
                    code = process.wait(timeout=120)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait()
                    raise Refused("Check timed out. Your edits are still here.")
                log.seek(0)
                return code, log.read(8192).decode(errors="replace")


def handle(repo, request, *, client="web", grove=None, branch=None, head=None):
    try:
        require(isinstance(request, dict) and request.get("client", client) == client,
                "The request belongs to a different client.")
        review = Review(repo, client, grove)
        require((branch is None or branch == review.branch) and (head is None or head == review.head), MOVED)
        return review.run(request)
    except Refused as exc:
        return {"error": str(exc)}
    except UnicodeError:
        return {"error": "Use valid UTF-8 text and paths. The review could not be updated."}
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError):
        return {"error": "Could not finish the review operation. Check local files, command and disk space, then reload."}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, required=True)
    parser.add_argument("--client", choices=("mac", "web"), required=True)
    parser.add_argument("--grove", type=Path)
    parser.add_argument("--branch")
    parser.add_argument("--head")
    args = parser.parse_args()
    try:
        req = json.load(sys.stdin)
    except ValueError:
        req = None
    print(json.dumps(handle(args.repo, req, client=args.client, grove=args.grove,
                            branch=args.branch, head=args.head)))


if __name__ == "__main__":
    main()
