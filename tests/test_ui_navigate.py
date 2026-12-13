import ast
import importlib.util
import pathlib
import re
import unittest
import xml.etree.ElementTree as ET


path = pathlib.Path(__file__).resolve().parents[1] / "scripts" / "ui_navigate.py"
spec = importlib.util.spec_from_file_location("ui_navigate", path)
ui = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ui)


class NavigationTest(unittest.TestCase):
    def test_targets_clickable_tab_ancestor_not_label(self):
        root = ET.fromstring('''<hierarchy><node bounds="[0,0][1080,1920]">
          <node clickable="true" selected="false" bounds="[540,1700][1080,1900]">
            <node text="Sample Test" bounds="[700,1840][920,1880]" />
          </node>
        </node></hierarchy>''')
        tab = ui.find_tab(root, "sample test")
        self.assertEqual(tab["press_box"], (540, 1700, 1080, 1900))
        self.assertEqual(tab["label_box"], (700, 1840, 920, 1880))
        self.assertEqual(tab["selected"], "false")
        self.assertEqual(ui.tap_points(tab)[0], ("press-centre", (810, 1800)))

    def test_prefers_explicit_tab_label_in_bottom_bar(self):
        root = ET.fromstring('''<hierarchy><node bounds="[0,0][1080,1920]">
          <node text="Sample Test" bounds="[20,100][200,130]" />
          <node clickable="true" selected="true" content-desc="Sample Test" bounds="[540,1700][1080,1900]" />
        </node></hierarchy>''')
        tab = ui.find_tab(root, "Sample Test")
        self.assertTrue(tab["in_tab_bar"])
        self.assertEqual(tab["selected"], "true")
        self.assertEqual(ui.tap_points(tab)[0], ("press-centre", (810, 1800)))

    def test_prefers_resource_id_even_when_text_is_elsewhere(self):
        root = ET.fromstring('''<hierarchy><node bounds="[0,0][1080,1920]">
          <node text="Sample Test" bounds="[20,100][200,130]" />
          <node clickable="true" selected="false" resource-id="tab-sample-test" bounds="[540,1700][1080,1900]" />
        </node></hierarchy>''')
        tab = ui.find_tab(root, "Sample Test", "tab-sample-test")
        self.assertEqual(tab["press_box"], (540, 1700, 1080, 1900))
        self.assertEqual(tab["resource_id"], "tab-sample-test")
        self.assertTrue(tab["clickable"])

    def test_resource_id_accepts_android_package_prefix(self):
        node = ET.fromstring('<node resource-id="space.manus.app:id/tab-sample-test" />')
        self.assertTrue(ui.resource_matches(node, "tab-sample-test"))
        self.assertFalse(ui.resource_matches(node, "tab-platform"))

    def test_ready_marker_is_case_insensitive(self):
        root = ET.fromstring('<hierarchy><node content-desc="Start Full Suite" /></hierarchy>')
        self.assertTrue(ui.has_text(root, "START FULL SUITE"))
        self.assertFalse(ui.has_text(root, "LAST REPORT"))

    def test_destination_can_be_detected_by_resource_id(self):
        root = ET.fromstring('<hierarchy><node resource-id="benchmark-screen-title" /></hierarchy>')
        self.assertTrue(ui.has_text(root, "ON-DEVICE GRAPHICS TEST", "benchmark-screen-title"))
        self.assertFalse(ui.has_text(root, "ON-DEVICE GRAPHICS TEST", "different-id"))

    def test_smoke_script_uses_stable_navigation_markers(self):
        script = (path.parent / "android-emulator-smoke.sh").read_text(encoding="utf-8")
        self.assertIn('--test-id "tab-sample-test" --ready "ON-DEVICE GRAPHICS TEST" --ready-test-id "benchmark-screen-title"', script)
        self.assertIn('"START FULL SUITE" "benchmark-run-button"', script)

    def test_embedded_smoke_python_is_valid(self):
        script = (path.parent / "android-emulator-smoke.sh").read_text(encoding="utf-8")
        blocks = re.findall(r"<<'PY'\n(.*?)\nPY", script, flags=re.S)
        self.assertTrue(blocks)
        for block in blocks:
            ast.parse(block)


if __name__ == "__main__":
    unittest.main()
