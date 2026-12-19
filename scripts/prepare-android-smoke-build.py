#!/usr/bin/env python3
"""Make an Expo-generated debug APK self-contained for emulator smoke testing."""

from __future__ import annotations

import re
import sys
from pathlib import Path


def main() -> int:
    if len(sys.argv) != 2:
        print(f"usage: {sys.argv[0]} android/app/build.gradle", file=sys.stderr)
        return 2

    path = Path(sys.argv[1])
    if not path.is_file():
        print(f"Generated Android Gradle file not found: {path}", file=sys.stderr)
        return 2

    source = path.read_text(encoding="utf-8")
    react_block = re.search(r"(?m)^[ \t]*react\s*\{[^\n]*\n", source)
    if not react_block:
        print("Could not locate the generated React Native `react {` block", file=sys.stderr)
        return 1

    # Existing explicit settings are handled idempotently, but ambiguous or
    # non-empty values fail closed rather than silently changing project intent.
    active_settings = list(
        re.finditer(r"(?m)^[ \t]*debuggableVariants\s*=\s*\[([^\]\n]*)\][ \t]*$", source)
    )
    if len(active_settings) > 1:
        print("Found multiple active debuggableVariants settings; refusing to guess", file=sys.stderr)
        return 1
    if active_settings:
        setting = active_settings[0]
        if setting.group(1).strip():
            source = source[: setting.start()] + "    debuggableVariants = []" + source[setting.end() :]
            path.write_text(source, encoding="utf-8")
        print("Configured generated Android debug variant to embed the JavaScript bundle")
        return 0

    insertion = react_block.end()
    source = source[:insertion] + "    debuggableVariants = []\n" + source[insertion:]
    path.write_text(source, encoding="utf-8")
    print("Configured generated Android debug variant to embed the JavaScript bundle")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
