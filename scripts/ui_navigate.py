#!/usr/bin/env python3
"""Tap a tab in the FrameCheck app and wait for a screen to appear, with evidence.

The smoke script used to tap the centre of a label's bounds once, sleep, and
check. On the emulator that first tap did not switch tabs. This helper:

  1. polls until the tab test ID or label is on screen, instead of relying on a fixed sleep;
  2. taps the element that handles the press (the nearest clickable tab-sized
     ancestor), not the text label inside it;
  3. after each tap, polls the UI for the ready text until a timeout;
  4. tries the next tap point on the same tab only if the ready text did not appear;
  5. writes every attempt to navigation-attempts.json, including the tab's
     selected state before the tap and after it;
  6. copies the screen that showed the ready text to the requested output file.

Standard library only. Needs adb on PATH.

Usage:
  python3 scripts/ui_navigate.py --results-dir test-results \
      --label "Sample Test" --ready "START FULL SUITE"

Exit status: 0 when the ready text appears, 1 otherwise.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

REMOTE_DUMP = "/sdcard/framecheck-nav-window.xml"
BOUNDS = re.compile(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]")
TAB_BAR_FRACTION = 0.75        # tab bars sit in the bottom quarter of the screen
MAX_TAB_HEIGHT_FRACTION = 0.2  # a tab cell is at most a fifth of the screen tall


def adb(*args):
    return subprocess.run(["adb", *args], check=True, capture_output=True, text=True).stdout


def dump(results_dir, name):
    """Dump and pull a fresh UI. Returns (root, path); root is None if it failed."""
    path = os.path.join(results_dir, name)
    for attempt in range(3):
        try:
            if os.path.exists(path):
                os.remove(path)
            adb("shell", "rm", "-f", REMOTE_DUMP)
            adb("shell", "uiautomator", "dump", REMOTE_DUMP)
            adb("pull", REMOTE_DUMP, path)
            return ET.parse(path).getroot(), path
        except (subprocess.CalledProcessError, ET.ParseError, OSError):
            if attempt < 2:
                time.sleep(1)
    return None, path


def bounds_of(node):
    match = BOUNDS.fullmatch(node.attrib.get("bounds", ""))
    if not match:
        return None
    left, top, right, bottom = map(int, match.groups())
    if right <= left or bottom <= top:
        return None
    return left, top, right, bottom


def centre(box):
    left, top, right, bottom = box
    return (left + right) // 2, (top + bottom) // 2


def screen_height(root):
    bottoms = [box[3] for box in (bounds_of(n) for n in root.iter("node")) if box]
    return max(bottoms, default=0)


def labelled(node, text):
    needle = text.casefold()
    return any(needle in node.attrib.get(key, "").casefold() for key in ("text", "content-desc"))


def has_text(root, text, test_id=None):
    return any(resource_matches(node, test_id) or labelled(node, text) for node in root.iter("node"))


def resource_matches(node, test_id):
    if not test_id:
        return False
    value = node.attrib.get("resource-id", "")
    return value == test_id or value.endswith(":" + test_id) or value.endswith("/" + test_id)


def find_tab(root, label, test_id=None):
    """Return the tab to press, preferring a stable test ID over visible text."""
    height = screen_height(root)
    parents = {child: parent for parent in root.iter() for child in parent}

    matches = []
    for node in root.iter("node"):
        if labelled(node, label):
            box = bounds_of(node)
            if box:
                matches.append((node, box))
    id_matches = [(node, box) for node in root.iter("node") if resource_matches(node, test_id) and (box := bounds_of(node))]
    if not matches and not id_matches:
        return None

    # Prefer the exact RN test ID; otherwise choose a label in the bottom bar.
    in_bar = [m for m in matches if centre(m[1])[1] >= height * TAB_BAR_FRACTION]
    node, label_box = (id_matches or in_bar or matches)[0]

    # Text labels inside a tab are often not clickable. The press is handled by
    # the nearest clickable ancestor that is still tab-sized.
    press_node, press_box = node, label_box
    current = node
    while current is not None:
        box = bounds_of(current)
        if (current.attrib.get("clickable") == "true" and box
                and (box[3] - box[1]) <= height * MAX_TAB_HEIGHT_FRACTION):
            press_node, press_box = current, box
            break
        current = parents.get(current)

    return {
        "label_box": label_box,
        "press_box": press_box,
        "selected": press_node.attrib.get("selected", "unknown"),
        "in_tab_bar": bool(id_matches or in_bar),
        "resource_id": press_node.attrib.get("resource-id", ""),
        "clickable": press_node.attrib.get("clickable", "false") == "true",
    }


def tap_points(tab):
    """Tap points for one tab, in the order they are tried. Duplicates are dropped."""
    left, top, right, bottom = tab["press_box"]
    x = (left + right) // 2
    height = bottom - top
    candidates = [
        ("press-centre", centre(tab["press_box"])),
        ("label-centre", centre(tab["label_box"])),
        ("press-upper-40pct", (x, top + height * 2 // 5)),
        ("press-lower-60pct", (x, top + height * 3 // 5)),
    ]
    seen, points = set(), []
    for name, point in candidates:
        if point not in seen:
            seen.add(point)
            points.append((name, point))
    return points


def wait_for_text(results_dir, prefix, text, timeout, interval=1.0, test_id=None):
    """Poll the UI until text or a test ID appears. Returns (found, root, path)."""
    deadline = time.monotonic() + timeout
    index = 0
    while True:
        index += 1
        root, path = dump(results_dir, f"{prefix}-{index:02d}.xml")
        if root is not None and has_text(root, text, test_id):
            return True, root, path
        if time.monotonic() >= deadline:
            return False, root, path
        time.sleep(interval)


def finish(results_dir, attempts, ok, reason, attempts_file):
    report = {"ok": ok, "reason": reason, "attempts": attempts}
    with open(os.path.join(results_dir, attempts_file), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)
    print(reason)
    return 0 if ok else 1


def navigate(results_dir, label, ready, appear_timeout, ready_timeout, output="benchmark-ready.xml", attempts_file="navigation-attempts.json", test_id=None, ready_test_id=None):
    os.makedirs(results_dir, exist_ok=True)
    attempts = []

    tab = None
    deadline = time.monotonic() + appear_timeout
    while tab is None:
        root, _ = dump(results_dir, "nav-tabs.xml")
        if root is not None:
            tab = find_tab(root, label, test_id)
        if tab is None:
            if time.monotonic() >= deadline:
                return finish(results_dir, attempts, False,
                              f"'{label}' was not on screen after {appear_timeout}s", attempts_file)
            time.sleep(1)

    for number, (name, (x, y)) in enumerate(tap_points(tab), start=1):
        adb("shell", "input", "tap", str(x), str(y))
        time.sleep(0.5)
        found, root, path = wait_for_text(results_dir, f"nav-after-tap-{number}", ready, ready_timeout, test_id=ready_test_id)
        after = find_tab(root, label, test_id) if root is not None else None
        attempts.append({
            "attempt": number,
            "point": name,
            "x": x,
            "y": y,
            "tab_selected_before_tap": tab["selected"],
            "tab_selected_after_tap": after["selected"] if after else None,
            "resource_id": tab["resource_id"],
            "clickable": tab["clickable"],
            "ready_found": found,
            "dump": os.path.basename(path),
        })
        if found:
            shutil.copyfile(path, os.path.join(results_dir, output))
            return finish(results_dir, attempts, True,
                          f"'{ready}' appeared after tap '{name}' (attempt {number})", attempts_file)

    return finish(results_dir, attempts, False,
                  f"'{ready}' did not appear after {len(attempts)} taps on '{label}'", attempts_file)


def main():
    ap = argparse.ArgumentParser(description="Tap a tab and wait for a screen to appear.")
    ap.add_argument("--results-dir", default="test-results")
    ap.add_argument("--label", default="Sample Test")
    ap.add_argument("--test-id", help="Stable React Native testID/resource-id for the tab")
    ap.add_argument("--ready", default="START FULL SUITE")
    ap.add_argument("--ready-test-id", help="Stable React Native testID/resource-id for the destination screen")
    ap.add_argument("--output", default="benchmark-ready.xml")
    ap.add_argument("--attempts-file", default="navigation-attempts.json")
    ap.add_argument("--appear-timeout", type=float, default=30.0)
    ap.add_argument("--ready-timeout", type=float, default=15.0)
    args = ap.parse_args()
    sys.exit(navigate(args.results_dir, args.label, args.ready,
                      args.appear_timeout, args.ready_timeout, args.output, args.attempts_file, args.test_id, args.ready_test_id))


if __name__ == "__main__":
    main()
