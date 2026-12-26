import importlib.util
from pathlib import Path
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "wait-for-ci.py"
SPEC = importlib.util.spec_from_file_location("wait_for_ci", SCRIPT)
assert SPEC and SPEC.loader
wait_for_ci = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(wait_for_ci)


class WaitForCITests(unittest.TestCase):
    def test_passes_immediately_when_ci_and_checks_are_green(self):
        decision, _ = wait_for_ci.evaluate_state(
            [{"id": 10, "status": "completed", "conclusion": "success", "created_at": "2026-12-26T10:00:00Z"}],
            [{"status": "completed", "conclusion": "success", "started_at": "2026-12-26T10:03:00Z"}],
            elapsed=0,
        )
        self.assertEqual(decision, "pass")

    def test_waits_while_ci_run_in_progress_and_checks_not_yet_created(self):
        decision, msg = wait_for_ci.evaluate_state(
            [{"id": 11, "status": "in_progress", "conclusion": None, "created_at": "2026-12-26T10:00:00Z"}],
            [],
            elapsed=60,
        )
        self.assertEqual(decision, "wait")
        self.assertIn("in_progress", msg)

    def test_fails_fast_when_latest_ci_run_cancelled_or_failed(self):
        for conclusion in ("failure", "cancelled"):
            decision, msg = wait_for_ci.evaluate_state(
                [{"id": 12, "status": "completed", "conclusion": conclusion, "created_at": "2026-12-26T10:00:00Z"}],
                [],
                elapsed=0,
            )
            self.assertEqual(decision, "fail", msg=conclusion)
            self.assertIn(conclusion, msg)

    def test_missing_run_waits_during_grace_then_fails(self):
        d1, _ = wait_for_ci.evaluate_state([], [], elapsed=5, missing_grace=30)
        d2, _ = wait_for_ci.evaluate_state([], [], elapsed=35, missing_grace=30)
        self.assertEqual(d1, "wait")
        self.assertEqual(d2, "fail")

    def test_polling_loop_waits_until_checks_turns_green(self):
        clock = [0.0]
        step = [0]

        def fetch(endpoint: str):
            is_runs = "workflows/ci.yml/runs" in endpoint
            if step[0] == 0:
                return {"workflow_runs": [{"id": 20, "status": "in_progress", "created_at": "2026-12-26T10:00:00Z"}]} if is_runs else {"check_runs": []}
            return (
                {"workflow_runs": [{"id": 20, "status": "completed", "conclusion": "success", "created_at": "2026-12-26T10:00:00Z"}]}
                if is_runs
                else {"check_runs": [{"status": "completed", "conclusion": "success", "started_at": "2026-12-26T10:03:00Z"}]}
            )

        def fake_sleep(seconds: float):
            clock[0] += seconds
            step[0] += 1

        ok, msg = wait_for_ci.wait_for_ci(
            "mderkach/metabox",
            "deadbeef",
            timeout_seconds=120,
            poll_seconds=15,
            fetch=fetch,
            sleep=fake_sleep,
            monotonic=lambda: clock[0],
        )
        self.assertTrue(ok)
        self.assertIn("success", msg)
        self.assertEqual(step[0], 1)

    def test_polling_loop_times_out_cleanly(self):
        clock = [0.0]

        def fetch(endpoint: str):
            if "workflows/ci.yml/runs" in endpoint:
                return {"workflow_runs": [{"id": 21, "status": "queued", "created_at": "2026-12-26T10:00:00Z"}]}
            return {"check_runs": []}

        def fake_sleep(seconds: float):
            clock[0] += seconds

        ok, msg = wait_for_ci.wait_for_ci(
            "mderkach/metabox",
            "deadbeef",
            timeout_seconds=30,
            poll_seconds=15,
            fetch=fetch,
            sleep=fake_sleep,
            monotonic=lambda: clock[0],
        )
        self.assertFalse(ok)
        self.assertIn("timed out", msg)


if __name__ == "__main__":
    unittest.main()
