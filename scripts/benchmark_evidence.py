#!/usr/bin/env python3
"""Validate FrameCheck benchmark evidence from Android UIAutomator XML."""

import argparse
import re
import sys
import xml.etree.ElementTree as ET

STAGES = (
    ("gpu", "benchmark-stage-gpu", "GPU / render load"),
    ("motion", "benchmark-stage-motion", "Animation smoothness"),
    ("avatar3d", "benchmark-stage-avatar3d", "3D avatar scene"),
)
COUNT = re.compile(r"([0-9][0-9,]*)\s+frame intervals\s*(?:·|,|;)?\s*5\s*s(?:econds)?", re.I)


def values(node):
    return [node.attrib.get(key, "") for key in ("text", "content-desc") if node.attrib.get(key, "")]


def normalize(text):
    return text.replace("\u00a0", "").replace("\u202f", "")


def resource_id(node):
    return node.attrib.get("resource-id", "").split("/")[-1]


def count_in(node):
    text = normalize("\n".join(dict.fromkeys(value for child in node.iter("node") for value in values(child))))
    match = COUNT.search(text)
    return int(match.group(1).replace(",", "")) if match else None


def collect(paths):
    roots = [ET.parse(path).getroot() for path in paths]
    texts = list(dict.fromkeys(value for root in roots for node in root.iter("node") for value in values(node)))
    ids = {resource_id(node) for root in roots for node in root.iter("node")}
    counts = {}
    for root in roots:
        parents = {child: parent for parent in root.iter() for child in parent}
        for node in root.iter("node"):
            for stage, test_id, title in STAGES:
                if stage in counts:
                    continue
                if resource_id(node) == test_id:
                    count = count_in(node)
                    if count is not None:
                        counts[stage] = count
                        continue
                if not any(title.casefold() in value.casefold() for value in values(node)):
                    continue
                current = node
                while current is not None:
                    subtree = "\n".join(value for child in current.iter("node") for value in values(child)).casefold()
                    if any(other.casefold() in subtree for other_stage, _, other in STAGES if other_stage != stage):
                        break
                    count = count_in(current)
                    if count is not None:
                        counts[stage] = count
                        break
                    current = parents.get(current)
    return texts, ids, counts


def assert_report(paths, status):
    texts, ids, counts = collect(paths)
    joined = normalize("\n".join(texts))
    required = ("RUN COMPLETE", "SAVED LOCALLY") if status == "complete" else ("LAST REPORT",)
    missing = [label for label in required if label.casefold() not in joined.casefold()]
    if missing:
        raise ValueError(f"Missing report status: {missing}; visible: {joined[:1200]}")
    missing_stages = [title for _, test_id, title in STAGES if title.casefold() not in joined.casefold() and test_id not in ids]
    if missing_stages:
        raise ValueError(f"Missing benchmark stages: {missing_stages}; visible: {joined[:1200]}")
    if len(counts) != len(STAGES) or any(value <= 0 for value in counts.values()):
        raise ValueError(f"Expected three measured 5-second stages with samples; got {counts}; visible: {joined[:1200]}")
    return [counts[stage] for stage, _, _ in STAGES]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--status", choices=("complete", "restart"), required=True)
    parser.add_argument("paths", nargs="+")
    args = parser.parse_args()
    try:
        counts = assert_report(args.paths, args.status)
    except (OSError, ET.ParseError, ValueError) as error:
        print(error, file=sys.stderr)
        return 1
    print(f"{'Completed benchmark verified' if args.status == 'complete' else 'Persisted report reloaded'} with frame counts: {counts}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
