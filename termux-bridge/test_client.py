#!/usr/bin/env python3
"""Test client - run from PC or phone browser to verify server works."""
import urllib.request, json, sys

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000"
KEY = sys.argv[2] if len(sys.argv) > 2 else "change-me-12345"

def req(method, path, data=None):
    r = urllib.request.Request(BASE + path, method=method)
    r.add_header("Authorization", f"Bearer {KEY}")
    if data:
        body = json.dumps(data).encode()
        r.add_header("Content-Type", "application/json")
        r.data = body
    with urllib.request.urlopen(r) as resp:
        print(resp.read().decode())

print("Health:")
req("GET", "/health")
print("\nRun pwd:")
req("POST", "/run", {"command": "pwd && whoami && uname -a"})
print("\nRun ls:")
req("POST", "/run", {"command": "ls -la ~ | head -20"})
