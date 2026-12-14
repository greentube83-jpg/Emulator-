import importlib.util
import pathlib
import tempfile
import unittest

path = pathlib.Path(__file__).resolve().parents[1] / "scripts" / "benchmark_evidence.py"
spec = importlib.util.spec_from_file_location("benchmark_evidence", path)
evidence = importlib.util.module_from_spec(spec)
spec.loader.exec_module(evidence)


class BenchmarkEvidenceTest(unittest.TestCase):
    def write(self, directory, name, content):
        target = pathlib.Path(directory) / name
        target.write_text(content, encoding="utf-8")
        return target

    def test_accessible_stage_rows_are_counted_once_even_when_children_duplicate(self):
        with tempfile.TemporaryDirectory() as directory:
            status = self.write(directory, "status.xml", '<hierarchy><node text="RUN COMPLETE"/><node text="SAVED LOCALLY"/></hierarchy>')
            stages = self.write(directory, "stages.xml", '''<hierarchy><node>
              <node resource-id="package:id/benchmark-stage-gpu" content-desc="GPU / render load, 300 frame intervals, 5 seconds"><node text="300 frame intervals · 5s"/></node>
              <node resource-id="benchmark-stage-motion" content-desc="Animation smoothness, 299 frame intervals, 5 seconds"><node text="299 frame intervals · 5s"/></node>
              <node resource-id="benchmark-stage-avatar3d" content-desc="3D avatar scene, 300 frame intervals, 5 seconds"><node text="300 frame intervals · 5s"/></node>
            </node></hierarchy>''')
            self.assertEqual(evidence.assert_report([status, stages], "complete"), [300, 299, 300])

    def test_fallback_associates_separate_title_and_count_nodes(self):
        with tempfile.TemporaryDirectory() as directory:
            target = self.write(directory, "report.xml", '''<hierarchy><node>
              <node text="LAST REPORT"/>
              <node><node text="GPU / render load"/><node text="1,200 frame intervals · 5s"/></node>
              <node><node text="Animation smoothness"/><node text="299 frame intervals · 5s"/></node>
              <node><node text="3D avatar scene"/><node text="300 frame intervals · 5s"/></node>
            </node></hierarchy>''')
            self.assertEqual(evidence.assert_report([target], "restart"), [1200, 299, 300])

    def test_rejects_zero_samples(self):
        with tempfile.TemporaryDirectory() as directory:
            target = self.write(directory, "report.xml", '''<hierarchy><node>
              <node text="LAST REPORT"/>
              <node resource-id="benchmark-stage-gpu" content-desc="GPU / render load, 0 frame intervals, 5 seconds"/>
              <node resource-id="benchmark-stage-motion" content-desc="Animation smoothness, 299 frame intervals, 5 seconds"/>
              <node resource-id="benchmark-stage-avatar3d" content-desc="3D avatar scene, 300 frame intervals, 5 seconds"/>
            </node></hierarchy>''')
            with self.assertRaisesRegex(ValueError, "three measured"):
                evidence.assert_report([target], "restart")


if __name__ == "__main__":
    unittest.main()
