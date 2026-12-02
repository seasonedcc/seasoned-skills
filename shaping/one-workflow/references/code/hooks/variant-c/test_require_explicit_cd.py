"""The explicit-cd hook, run the way Claude Code runs it: a JSON payload on stdin.

The gate under test here is the one the own-line `cd` shape opened: a first-line
`cd` into a path that is not there fails, the lines after it still run in the
directory the session drifted from, and every `gh`/`git` call in them reads the
wrong repository with exit code 0. The hook refuses that command before it runs.

Standard library only, no workspace needed beyond a temporary directory. Run it
from this directory:

    python3 -B test_require_explicit_cd.py
"""

import json
import os
import subprocess
import sys
import tempfile
import unittest

HOOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "require_explicit_cd.py")

sys.path.insert(0, os.path.dirname(HOOK))
import require_explicit_cd as hook  # noqa: E402  (the hook has no import side effects)


class HookResult:
    def __init__(self, completed):
        self.code = completed.returncode
        self.stdout = completed.stdout
        self.stderr = completed.stderr

    def context(self):
        if not self.stdout.strip():
            return None
        return json.loads(self.stdout)["hookSpecificOutput"]["additionalContext"]


def run_hook(command, tool_name="Bash", cwd="/workspace", raw=None, project_directory=None):
    payload = raw if raw is not None else json.dumps(
        {"tool_name": tool_name, "tool_input": {"command": command}, "cwd": cwd}
    )
    env = dict(os.environ)
    env.pop("CLAUDE_PROJECT_DIR", None)
    if project_directory:
        env["CLAUDE_PROJECT_DIR"] = project_directory
    completed = subprocess.run(
        [sys.executable, "-B", HOOK],
        input=payload,
        capture_output=True,
        text=True,
        env=env,
    )
    return HookResult(completed)


class MissingTargetTest(unittest.TestCase):
    def test_a_command_into_an_existing_directory_passes(self):
        with tempfile.TemporaryDirectory() as directory:
            result = run_hook(f"cd {directory}\nls")
            self.assertEqual(result.code, 0)
            self.assertEqual(result.stderr, "")

    def test_a_missing_directory_is_refused_before_the_command_runs(self):
        with tempfile.TemporaryDirectory() as directory:
            missing = os.path.join(directory, "not-cloned-yet")
            result = run_hook(f"cd {missing}\ngh pr view 12")
            self.assertEqual(result.code, 2)
            self.assertIn(missing, result.stderr)
            self.assertIn("does not exist", result.stderr)
            self.assertIn("Nothing ran", result.stderr)

    def test_a_missing_directory_is_refused_even_with_a_single_line_and_list(self):
        with tempfile.TemporaryDirectory() as directory:
            missing = os.path.join(directory, "not-cloned-yet")
            result = run_hook(f"cd {missing} && echo hi")
            self.assertEqual(result.code, 2)
            self.assertIn(missing, result.stderr)

    def test_a_file_target_is_refused_as_not_a_directory(self):
        handle, path = tempfile.mkstemp()
        os.close(handle)
        try:
            result = run_hook(f"cd {path}\ngit status")
            self.assertEqual(result.code, 2)
            self.assertIn(path, result.stderr)
            self.assertIn("is not a directory", result.stderr)
        finally:
            os.unlink(path)

    def test_a_quoted_path_with_spaces_is_checked(self):
        with tempfile.TemporaryDirectory() as directory:
            missing = os.path.join(directory, "no such checkout")
            result = run_hook(f'cd "{missing}"\ngh api repos/o/r')
            self.assertEqual(result.code, 2)
            self.assertIn(missing, result.stderr)

    def test_an_escaped_space_is_unescaped_before_the_check(self):
        with tempfile.TemporaryDirectory() as directory:
            missing = os.path.join(directory, "no such checkout")
            escaped = missing.replace(" ", "\\ ")
            result = run_hook(f"cd {escaped}\ngit fetch")
            self.assertEqual(result.code, 2)
            self.assertIn(missing, result.stderr)
            self.assertNotIn("\\ ", result.stderr)

    def test_a_single_quoted_path_is_taken_literally(self):
        with tempfile.TemporaryDirectory() as directory:
            spaced = os.path.join(directory, "a checkout")
            os.mkdir(spaced)
            result = run_hook(f"cd '{spaced}'\nls")
            self.assertEqual(result.code, 0, result.stderr)

    def test_a_variable_target_is_left_to_the_shell(self):
        result = run_hook('cd "$WORKSPACE/repo"\nls')
        self.assertEqual(result.code, 0)
        self.assertEqual(result.stderr, "")

    def test_a_glob_target_is_left_to_the_shell(self):
        result = run_hook("cd /tmp/*/repo\nls")
        self.assertEqual(result.code, 0)
        self.assertEqual(result.stderr, "")

    def test_a_relative_cd_is_refused_by_the_rule_as_before(self):
        result = run_hook("cd some/repo\ngit status")
        self.assertEqual(result.code, 2)
        self.assertIn("every shell command starts with an explicit", result.stderr)

    def test_a_command_without_a_cd_still_gets_the_corrected_command(self):
        result = run_hook("gh pr view 12", cwd="/workspace/product")
        self.assertEqual(result.code, 2)
        self.assertIn("cd /workspace/product", result.stderr)

    def test_a_non_bash_tool_passes_untouched(self):
        result = run_hook("cd /nowhere", tool_name="Read")
        self.assertEqual(result.code, 0)

    def test_a_payload_that_is_not_json_passes_untouched(self):
        result = run_hook(None, raw="not json at all")
        self.assertEqual(result.code, 0)


class AdvisoryWarningsTest(unittest.TestCase):
    """The gate grew a refusal; the warnings that ride back on exit 0 stay."""

    def test_the_pipe_masked_exit_code_warning_still_rides_along(self):
        with tempfile.TemporaryDirectory() as directory:
            result = run_hook(f'cd {directory}\ncat x | tail -n 1; echo "exit=$?"')
            self.assertEqual(result.code, 0, result.stderr)
            self.assertIn("pipeline", result.context())

    def test_the_gh_at_the_workspace_root_warning_still_rides_along(self):
        with tempfile.TemporaryDirectory() as directory:
            result = run_hook(
                f"cd {directory}\ngh pr view 12", project_directory=directory
            )
            self.assertEqual(result.code, 0, result.stderr)
            self.assertIn("workspace root", result.context())


class TargetParsingTest(unittest.TestCase):
    def test_a_quoted_target_loses_its_quotes(self):
        self.assertEqual(hook.target_directory('cd "/a b/c"\nls'), "/a b/c")
        self.assertEqual(hook.target_directory("cd '/a b/c'\nls"), "/a b/c")

    def test_an_escaped_space_survives_as_a_space(self):
        self.assertEqual(hook.target_directory("cd /a\\ b/c\nls"), "/a b/c")

    def test_a_home_target_is_expanded(self):
        self.assertEqual(hook.target_directory("cd ~\nls"), os.path.expanduser("~"))

    def test_a_subshell_cd_is_still_read(self):
        self.assertEqual(hook.target_directory("(cd /a/b\nls)"), "/a/b")

    def test_a_target_the_shell_must_resolve_is_unknown_rather_than_guessed(self):
        self.assertIsNone(hook.target_directory("cd $HOME/x\nls"))
        self.assertIsNone(hook.target_directory("cd $(pwd)/x\nls"))
        self.assertIsNone(hook.target_directory("cd /a/*\nls"))
        self.assertIsNone(hook.target_directory("cd /a/{b,c}\nls"))


if __name__ == "__main__":
    unittest.main()