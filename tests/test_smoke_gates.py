"""The emulator smoke gates must wait for persisted benchmark evidence.

Regression for the hosted run 49300234317 failure: after a force-stop
restart, the dashboard still shows the idle state ("AWAITING RUN", stage
titles as informational copy, status-card node present) while AsyncStorage
is still loading. The capture gates used to accept that idle state, so the
final evidence assertion raced the report reload. These tests replay both
hierarchies through the embedded gate logic and require the idle state to
be rejected.
"""

import ast
import pathlib
import re
import subprocess
import sys
import tempfile
import unittest

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "scripts" / "android-emulator-smoke.sh"

IDLE_RESTART_XML = """<hierarchy><node>
  <node resource-id="package:id/benchmark-report-status" text="AWAITING RUN" />
  <node text="GPU / render load" />
  <node text="Animation smoothness" />
  <node text="3D avatar scene" />
</node></hierarchy>"""

LOADED_RESTART_XML = """<hierarchy><node>
  <node text="LAST REPORT" />
  <node resource-id="package:id/benchmark-stage-gpu" text="300 frame intervals · 5s" />
  <node resource-id="package:id/benchmark-stage-motion" text="299 frame intervals · 5s" />
  <node resource-id="package:id/benchmark-stage-avatar3d" text="300 frame intervals · 5s" />
</node></hierarchy>"""


def embedded_gate_blocks():
    script = SCRIPT.read_text(encoding="utf-8")
    blocks = re.findall(r"<<'PY'\n(.*?)\nPY", script, flags=re.S)
    report = [block for block in blocks if "sys.argv[2]" in block and "resource-id" in block]
    stages = [block for block in blocks if "benchmark-stage-gpu" in block and "required_ids" in block]
    if len(report) != 1 or len(stages) != 1:
        raise AssertionError("could not identify the capture gate blocks in the smoke script")
    for block in (report[0], stages[0]):
        ast.parse(block)
    return report[0], stages[0]


REPORT_BLOCK, STAGE_BLOCK = embedded_gate_blocks()


class SmokeGateTest(unittest.TestCase):
    def run_gate(self, block, xml, *args):
        with tempfile.NamedTemporaryFile("w", suffix=".xml", delete=False, encoding="utf-8") as handle:
            handle.write(xml)
            path = handle.name
        result = subprocess.run(
            [sys.executable, "-", path, *args],
            input=block,
            capture_output=True,
            text=True,
        )
        return result.returncode

    def test_report_gate_rejects_idle_state_even_when_status_node_exists(self):
        returncode = self.run_gate(
            REPORT_BLOCK,
            IDLE_RESTART_XML,
            "LAST REPORT",
            "benchmark-report-status",
        )
        self.assertEqual(returncode, 1)

    def test_stage_gate_rejects_idle_state_even_when_stage_titles_exist(self):
        returncode = self.run_gate(STAGE_BLOCK, IDLE_RESTART_XML)
        self.assertEqual(returncode, 1)

    def test_report_gate_accepts_reloaded_report_text(self):
        returncode = self.run_gate(
            REPORT_BLOCK,
            LOADED_RESTART_XML,
            "LAST REPORT",
            "benchmark-report-status",
        )
        self.assertEqual(returncode, 0)

    def test_stage_gate_accepts_measured_stage_cards(self):
        returncode = self.run_gate(STAGE_BLOCK, LOADED_RESTART_XML)
        self.assertEqual(returncode, 0)

    def test_report_gate_without_marker_falls_back_to_test_id(self):
        returncode = self.run_gate(
            REPORT_BLOCK,
            IDLE_RESTART_XML,
            "",
            "benchmark-report-status",
        )
        self.assertEqual(returncode, 0)


if __name__ == "__main__":
    unittest.main()
