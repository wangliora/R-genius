import tempfile
import unittest
import shutil
import subprocess
from pathlib import Path


@unittest.skipUnless(shutil.which("Rscript"), "Rscript unavailable")
class RAcceptance(unittest.TestCase):
    def trusted(self, code):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "course.R"
            path.write_text(code, encoding="utf-8")
            return subprocess.run(["Rscript", "--vanilla", str(path)], cwd=directory,
                                  capture_output=True, text=True, encoding="utf-8",
                                  errors="replace", timeout=12, check=False)

    def test_mean_with_missing_values(self):
        result = self.trusted("x <- c(1, NA, 3)\nmean(x)\nmean(x, na.rm = TRUE)")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.splitlines(), ["[1] NA", "[1] 2"])

    def test_syntax_error(self):
        result = self.trusted("x <- c(1, 2, 3\n")
        self.assertEqual(result.returncode, 1)
        self.assertIn("unexpected end of input", result.stderr)
        self.assertEqual(result.stdout, "")

    def test_regression_teaching_reference(self):
        result = self.trusted(
            "fit <- lm(mpg ~ wt, data = mtcars)\n"
            "cat(sprintf('%.3f %.4f\\n', coef(fit)[['wt']], summary(fit)$r.squared))"
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "-5.344 0.7528")
