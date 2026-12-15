"""NFR-SEC-01/02 / Gate v4.5: local read-only mount boundary tests."""

from pathlib import Path
import tempfile
import unittest
from unittest import mock

from fastapi import HTTPException
import main


class BridgeTest(unittest.TestCase):

  def setUp(self):
    tmp = tempfile.TemporaryDirectory()
    self.addCleanup(tmp.cleanup)
    root = Path(tmp.name) / "share"
    folder = root / "logs"
    folder.mkdir(parents=True)
    (folder / "test.txt").write_text("one\ntwo\nthree\n")
    (folder / "image").write_bytes(b"\x00")
    (root / "shortcut").symlink_to(folder)
    (folder / "alias.txt").symlink_to(folder / "test.txt")
    patch = mock.patch.object(main, "MOUNT_ROOT", str(root))
    patch.start()
    self.addCleanup(patch.stop)

  def test_read_and_stat(self):
    self.assertTrue(main.stat_file("/")["is_dir"])
    self.assertEqual(main.read_file("logs/test.txt", None, 1, None, None)["content"], "three\n")
    self.assertEqual(main.read_file("/logs/test.txt", None, None, 2, 2)["content"], "two\n")
    self.assertTrue(main.read_file("/logs/image", 1, None, None, None)["is_binary"])
    with self.assertRaises(HTTPException) as error:
      main.stat_file("missing")
    self.assertEqual(error.exception.status_code, 404)

  def test_refuses_link_components_and_parent_paths(self):
    for path in ["shortcut/test.txt", "logs/alias.txt", "logs/../logs", ".."]:
      with self.subTest(path=path):
        with self.assertRaises(HTTPException) as error:
          main.stat_file(path)
        self.assertEqual(error.exception.status_code, 403)

  def test_tree_and_glob_skip_links(self):
    entries = main.list_tree("/", 2, 100)["entries"]
    self.assertEqual([e["name"] for e in entries], ["logs", "image", "test.txt"])
    self.assertEqual(main.list_tree("/", 1, 100)["total_entries"], 1)
    self.assertEqual(main.list_tree("/", 2, 2)["total_entries"], 2)
    self.assertEqual(main.search_files("/", "*.txt", None, 5)["matches"],
                     [{"file": "/logs/test.txt"}])

  def test_bounded_regex_and_invalid_patterns(self):
    self.assertEqual(main.search_files("/logs", None, "^two|three", 1)["matches"],
                     [{"file": "/logs/test.txt", "line": 2, "content": "two"}])
    for pattern in ["[", "x" * 2048]:
      with self.subTest(pattern=pattern):
        with self.assertRaises(HTTPException) as error:
          main.search_files("/", None, pattern, 5)
        self.assertEqual(error.exception.status_code, 400)


if __name__ == "__main__":
  unittest.main()
