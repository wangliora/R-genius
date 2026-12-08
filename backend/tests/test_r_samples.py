import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

CASES = [
    ("x <- c(1,2,3,4,5)\n\nmean(x)", "[1] 3", None),
    ("x <- c(1,2,3)\n\nmean(y)", None, "object 'y' not found"),
    ("x <- c(1,2,3,4,5)\n\nsum(x) / 4", "[1] 3.75", None),
]


@unittest.skipUnless(shutil.which("Rscript"), "Rscript unavailable")
class TrustedRSamples(unittest.TestCase):
    def test_three_fixed_course_scripts(self):
        for source, expected_output, expected_error in CASES:
            with self.subTest(code=source), tempfile.TemporaryDirectory() as workdir:
                script = Path(workdir) / "submission.R"
                script.write_text(source, encoding="utf-8")
                actual = subprocess.run(
                    ["Rscript", "--vanilla", str(script)], cwd=workdir, capture_output=True,
                    text=True, encoding="utf-8", errors="replace", timeout=10, check=False,
                )
                print(f"\nexit={actual.returncode} stdout={actual.stdout.strip()!r} stderr={actual.stderr.strip()!r}")
                if expected_error:
                    self.assertEqual(actual.returncode, 1)
                    self.assertIn(expected_error, actual.stderr)
                    self.assertEqual(actual.stdout, "")
                else:
                    self.assertEqual(actual.returncode, 0)
                    self.assertEqual(actual.stdout.strip(), expected_output)
