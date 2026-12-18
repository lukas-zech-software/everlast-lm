"""Cloud Run Serverless NFS Bridge API for Google Cloud Filestore.

Provides safe, read-only HTTP endpoints to inspect directories, search patterns,
read file slices, and check POSIX metadata for mounted NFS shares.
"""

import collections
from contextlib import contextmanager
import errno
import fnmatch
import os
from pathlib import PurePosixPath
import shutil
import stat as stat_mod
from typing import Any, Dict, Optional
import re2
from fastapi import FastAPI
from fastapi import HTTPException
from fastapi import Query

app = FastAPI(
    title="Filestore NFS Bridge Service",
    description="Serverless read-only HTTP bridge for Filestore NFS shares",
    version="1.0.0",
)

MOUNT_ROOT = os.environ.get("FILESTORE_MOUNT_POINT", "/mnt/share")

BINARY_CHECK_BYTES = 1024
DEFAULT_DEPTH = 2
MIN_DEPTH = 1
MAX_DEPTH = 5
DEFAULT_MAX_ENTRIES = 100
MIN_MAX_ENTRIES = 1
MAX_MAX_ENTRIES = 500
DEFAULT_MAX_RESULTS = 25
MIN_MAX_RESULTS = 1
MAX_MAX_RESULTS = 100
MAX_SEARCH_FILE_SIZE_BYTES = 50 * 1024 * 1024
MAX_CONTEXT_SNIPPET_LENGTH = 200
DEFAULT_HEAD_LINES = 100
MIN_HEAD_LINES = 1
MAX_HEAD_LINES = 500
MIN_TAIL_LINES = 1
MAX_TAIL_LINES = 500


# Hold descriptors across checks and reads so renames cannot change the target.
_READ_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
MAX_GREP_BYTES = 1024


@contextmanager
def open_target(path: str):
  """Resolve only individual, non-link components relative to the mount."""
  relative = PurePosixPath(path.lstrip("/"))
  if ".." in relative.parts or "\0" in path:
    raise HTTPException(403, "Invalid share path")
  fd = os.open(MOUNT_ROOT, _READ_FLAGS | os.O_DIRECTORY)
  try:
    for component in relative.parts:
      child = os.open(component, _READ_FLAGS, dir_fd=fd)
      os.close(fd)
      fd = child
    mode = os.fstat(fd).st_mode
    if not (stat_mod.S_ISREG(mode) or stat_mod.S_ISDIR(mode)):
      raise HTTPException(403, "Unsupported file type")
    yield fd, relative
  except OSError as exc:
    if exc.errno in (errno.ENOENT, errno.ENOTDIR):
      raise HTTPException(404, "Path not found") from exc
    if exc.errno in (errno.ELOOP, errno.EACCES, errno.EPERM):
      raise HTTPException(403, "Access denied") from exc
    raise
  finally:
    os.close(fd)


def walk_share(fd, relative, depth=None):
  """Walk beneath a pinned directory, skipping links and special files."""
  for root, dirs, files, parent in os.fwalk(".", dir_fd=fd, follow_symlinks=False):
    names = sorted(dirs) + sorted(files)
    if depth is not None and len(PurePosixPath(root).parts) + 1 >= depth:
      dirs.clear()
    for name in names:
      try:
        info = os.stat(name, dir_fd=parent, follow_symlinks=False)
      except OSError:
        continue
      if stat_mod.S_ISREG(info.st_mode) or stat_mod.S_ISDIR(info.st_mode):
        yield parent, name, "/" + str(relative / root / name), info


def is_binary(fd: int) -> bool:
  return b"\x00" in os.pread(fd, BINARY_CHECK_BYTES, 0)


@app.get("/api/v1/health")
def health() -> Dict[str, Any]:
  is_mounted = os.path.exists(MOUNT_ROOT)
  usage = shutil.disk_usage(MOUNT_ROOT) if is_mounted else None
  return {
      "status": "healthy",
      "mount_point": MOUNT_ROOT,
      "is_mounted": is_mounted,
      "total_bytes": usage.total if usage else 0,
      "free_bytes": usage.free if usage else 0,
  }


@app.get("/api/v1/tree")
def list_tree(
    path: str = Query("/", description="Relative path in share"),
    depth: int = Query(DEFAULT_DEPTH, ge=MIN_DEPTH, le=MAX_DEPTH),
    max_entries: int = Query(
        DEFAULT_MAX_ENTRIES, ge=MIN_MAX_ENTRIES, le=MAX_MAX_ENTRIES
    ),
) -> Dict[str, Any]:
  entries = []
  with open_target(path) as (fd, relative):
    for _, name, rel, info in walk_share(fd, relative, depth):
      entry = {"name": name, "path": rel}
      if stat_mod.S_ISDIR(info.st_mode):
        entry["type"] = "directory"
      else:
        entry.update(type="file", size_bytes=info.st_size)
      entries.append(entry)
      if len(entries) >= max_entries:
        break
  return {"path": path, "entries": entries, "total_entries": len(entries)}


def _matching_lines(parent, name, rel, rgx, limit):
  """Recheck the opened file in case the share changed during the walk."""
  try:
    child = os.open(name, _READ_FLAGS, dir_fd=parent)
    with os.fdopen(child, "r", encoding="utf-8", errors="replace") as fh:
      info = os.fstat(child)
      if not stat_mod.S_ISREG(info.st_mode) or info.st_size > MAX_SEARCH_FILE_SIZE_BYTES:
        return
      if is_binary(child):
        return
      for idx, line in enumerate(fh, 1):
        if rgx.search(line):
          yield {
              "file": rel,
              "line": idx,
              "content": line.strip()[:MAX_CONTEXT_SNIPPET_LENGTH],
          }
          limit -= 1
          if limit == 0:
            return
  except OSError:
    # Matches can disappear or become inaccessible while searching a share.
    return


@app.get("/api/v1/search")
def search_files(
    path: str = Query("/", description="Search base path"),
    pattern: Optional[str] = Query(None, description="Filename glob"),
    grep: Optional[str] = Query(None, description="RE2 content pattern, up to 1024 bytes"),
    max_results: int = Query(
        DEFAULT_MAX_RESULTS, ge=MIN_MAX_RESULTS, le=MAX_MAX_RESULTS
    ),
) -> Dict[str, Any]:
  rgx = None
  if grep:
    if len(grep.encode("utf-8")) > MAX_GREP_BYTES:
      raise HTTPException(400, "Search pattern too long")
    options = re2.Options()
    options.log_errors = False
    try:
      rgx = re2.compile(grep, options=options)
    except re2.error as exc:
      raise HTTPException(400, "Invalid RE2 pattern") from exc

  matches = []
  with open_target(path) as (fd, relative):
    for parent, name, rel, info in walk_share(fd, relative):
      if not stat_mod.S_ISREG(info.st_mode) or (pattern and not fnmatch.fnmatch(name, pattern)):
        continue
      if rgx is None:
        matches.append({"file": rel})
      else:
        matches.extend(_matching_lines(parent, name, rel, rgx, max_results - len(matches)))
      if len(matches) >= max_results:
        break
  return {"matches": matches}


@app.get("/api/v1/read")
def read_file(
    path: str = Query(..., description="File path inside share"),
    head: Optional[int] = Query(None, ge=MIN_HEAD_LINES, le=MAX_HEAD_LINES),
    tail: Optional[int] = Query(None, ge=MIN_TAIL_LINES, le=MAX_TAIL_LINES),
    start_line: Optional[int] = Query(None, ge=1),
    end_line: Optional[int] = Query(None, ge=1),
) -> Dict[str, Any]:
  with open_target(path) as (fd, _):
    info = os.fstat(fd)
    if not stat_mod.S_ISREG(info.st_mode):
      raise HTTPException(400, "Expected a file")
    if is_binary(fd):
      return {
          "file": path,
          "is_binary": True,
          "size_bytes": info.st_size,
          "message": "Binary file suppressed.",
      }
    return _read_text(fd, path, head, tail, start_line, end_line)


def _read_text(fd, path, head, tail, start_line, end_line):
  s, e, tot, sel = 1, 0, 0, []
  with os.fdopen(fd, "r", encoding="utf-8", errors="replace", closefd=False) as fh:
    if tail:
      ring = collections.deque(enumerate(fh, 1), maxlen=tail)
      if ring:
        s = ring[0][0]
        e = ring[-1][0]
        tot = e
        sel = [line for _, line in ring]
      else:
        s, e, tot, sel = 1, 0, 0, []
    elif start_line and end_line:
      s = start_line
      for idx, line in enumerate(fh, 1):
        if idx >= start_line and idx <= end_line:
          sel.append(line)
        elif idx > end_line:
          break
      e = start_line + len(sel) - 1 if sel else start_line
      tot = max(e, end_line)
    else:
      limit = head if head else DEFAULT_HEAD_LINES
      for idx, line in enumerate(fh, 1):
        if idx <= limit:
          sel.append(line)
        else:
          break
      e = len(sel)
      tot = e

  return {
      "file": path,
      "start_line": s,
      "end_line": e,
      "total_lines": tot,
      "content": "".join(sel),
      "is_binary": False,
  }


@app.get("/api/v1/stat")
def stat_file(
    path: str = Query(..., description="File or folder path")
) -> Dict[str, Any]:
  with open_target(path) as (fd, _):
    st = os.fstat(fd)
  return {
      "path": path,
      "size_bytes": st.st_size,
      "mode": oct(stat_mod.S_IMODE(st.st_mode)),
      "is_dir": stat_mod.S_ISDIR(st.st_mode),
      "uid": st.st_uid,
      "gid": st.st_gid,
      "mtime": int(st.st_mtime),
  }
