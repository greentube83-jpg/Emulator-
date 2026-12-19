#!/usr/bin/env python3
"""
Termux Bridge - Let ChatGPT run commands in Termux without copy-paste
Zero dependencies - uses only Python stdlib so it works instantly in Termux.

Run in Termux:
    python server.py

Then expose with ngrok/cloudflare and connect to Custom GPT.
"""

import os
import sys
import json
import subprocess
import shlex
import time
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

# --- CONFIG ---
PORT = int(os.environ.get("PORT", "8000"))
API_KEY = os.environ.get("API_KEY", "change-me-12345")  # Change this!
MODE = os.environ.get("MODE", "full")  # "full" or "safe"
TIMEOUT = int(os.environ.get("TIMEOUT", "30"))
MAX_OUTPUT = 8000  # chars
# Fail closed: with the default API key, only accept loopback connections
# (ngrok/cloudflared tunnel localhost just fine). Set a real API_KEY to
# allow binding beyond the device, or override explicitly with HOST=.
DEFAULT_KEY = API_KEY == "change-me-12345"
HOST = os.environ.get("HOST", "127.0.0.1" if DEFAULT_KEY else "0.0.0.0")

# Safe whitelist - only these commands allowed in safe mode
SAFE_COMMANDS = {
    "ls", "pwd", "cat", "echo", "whoami", "date", "uname", "df", "du",
    "ps", "env", "printenv", "which", "find", "grep", "head", "tail",
    "wc", "sort", "uniq", "cut", "tr", "python", "python3", "pip",
    "node", "curl", "wget", "ping", "ifconfig", "ip", "termux-info",
    "termux-battery-status", "termux-wake-lock", "termux-wake-unlock",
    "termux-notification", "termux-toast", "termux-vibrate", "termux-clipboard-get",
    "termux-clipboard-set", "termux-tts-speak", "termux-location",
    "pkg", "apt", "git", "ssh", "scp", "tar", "zip", "unzip", "chmod",
    "mkdir", "touch", "cp", "mv", "rm", "clear", "history", "alias",
    "id", "hostname", "uptime", "free", "top", "kill", "jobs", "fg", "bg"
}

BLOCKED_PATTERNS = ["rm -rf /", "mkfs", ":(){:|:&};:", "dd if=", "> /dev/sda"]

def is_safe(command: str) -> tuple[bool, str]:
    if MODE == "full":
        # Still block obviously destructive patterns
        for pat in BLOCKED_PATTERNS:
            if pat in command:
                return False, f"Blocked pattern: {pat}"
        return True, ""
    
    # Safe mode: check first word
    try:
        parts = shlex.split(command)
        if not parts:
            return False, "Empty command"
        cmd = os.path.basename(parts[0])
        if cmd not in SAFE_COMMANDS:
            return False, f"Command '{cmd}' not in whitelist. Switch MODE=full to allow."
        # Block chaining to dangerous commands in safe mode
        if any(x in command for x in [";", "&&", "||", "|", "`", "$("]):
            # Allow simple chaining but check each part
            for part in command.replace("&&", ";").replace("||", ";").replace("|", ";").split(";"):
                part = part.strip()
                if not part:
                    continue
                p = shlex.split(part)
                if p and os.path.basename(p[0]) not in SAFE_COMMANDS:
                    return False, f"Chained command '{p[0]}' not allowed in safe mode"
        return True, ""
    except Exception as e:
        return False, str(e)

def run_command(command: str) -> dict:
    safe, reason = is_safe(command)
    if not safe:
        return {"success": False, "error": reason, "command": command, "stdout": "", "stderr": "", "exit_code": -1}
    
    print(f"\n[{time.strftime('%H:%M:%S')}] Running: {command}")
    try:
        result = subprocess.run(
            command,
            shell=True,
            capture_output=True,
            text=True,
            timeout=TIMEOUT,
            cwd=os.path.expanduser("~"),
            env={**os.environ, "TERM": "xterm-256color"}
        )
        stdout = result.stdout[:MAX_OUTPUT]
        stderr = result.stderr[:MAX_OUTPUT]
        print(f"  Exit: {result.returncode} | stdout: {len(stdout)} chars")
        return {
            "success": result.returncode == 0,
            "command": command,
            "stdout": stdout,
            "stderr": stderr,
            "exit_code": result.returncode,
            "cwd": os.getcwd()
        }
    except subprocess.TimeoutExpired:
        return {"success": False, "error": f"Command timed out after {TIMEOUT}s", "command": command, "stdout": "", "stderr": "", "exit_code": -1}
    except Exception as e:
        return {"success": False, "error": str(e), "command": command, "stdout": "", "stderr": "", "exit_code": -1}

class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        sys.stderr.write(f"[{time.strftime('%H:%M:%S')}] {self.address_string()} - {format%args}\n")

    def send_json(self, data, status=200):
        body = json.dumps(data, indent=2).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-API-Key")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def check_auth(self):
        # Allow health check without auth
        if self.path.startswith("/health"):
            return True
        auth = self.headers.get("Authorization", "")
        api_key = self.headers.get("X-API-Key", "")
        # Accept Bearer token or X-API-Key
        token = auth.replace("Bearer ", "").strip() if auth.startswith("Bearer ") else api_key.strip()
        if token == API_KEY:
            return True
        # Also allow if API_KEY is default and no auth provided for local testing? No - require it
        return False

    def do_OPTIONS(self):
        self.send_json({"ok": True})

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            self.send_json({"status": "ok", "mode": MODE, "port": PORT, "time": time.time()})
            return
        if parsed.path == "/":
            self.send_json({
                "name": "Termux Bridge",
                "status": "running",
                "mode": MODE,
                "endpoints": {
                    "POST /run": "Run command - {\"command\": \"ls -la\"}",
                    "GET /run?cmd=ls": "Run command via GET",
                    "GET /health": "Health check",
                    "GET /commands": "List safe commands"
                },
                "usage": "Set Authorization: Bearer YOUR_API_KEY header"
            })
            return
        if parsed.path == "/commands":
            if not self.check_auth():
                self.send_json({"error": "Unauthorized - provide API key"}, 401)
                return
            self.send_json({"mode": MODE, "safe_commands": sorted(SAFE_COMMANDS) if MODE == "safe" else "all commands allowed"})
            return
        if parsed.path == "/run":
            if not self.check_auth():
                self.send_json({"error": "Unauthorized"}, 401)
                return
            qs = parse_qs(parsed.query)
            cmd = qs.get("cmd", [""])[0]
            if not cmd:
                self.send_json({"error": "Missing ?cmd="}, 400)
                return
            self.send_json(run_command(cmd))
            return
        self.send_json({"error": "Not found"}, 404)

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path not in ["/run", "/execute", "/command"]:
            self.send_json({"error": "Not found. Use POST /run"}, 404)
            return
        if not self.check_auth():
            self.send_json({"error": "Unauthorized - provide Authorization: Bearer API_KEY"}, 401)
            return
        
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length) if length else b"{}"
        try:
            data = json.loads(body)
        except:
            self.send_json({"error": "Invalid JSON"}, 400)
            return
        
        command = data.get("command") or data.get("cmd") or data.get("input") or ""
        if not command:
            self.send_json({"error": "Missing 'command' field"}, 400)
            return
        
        result = run_command(command)
        self.send_json(result)

if __name__ == "__main__":
    print("=" * 60)
    print("  TERMUX BRIDGE - ChatGPT Command Runner")
    print("=" * 60)
    print(f"  Port:    {PORT}")
    print(f"  Mode:    {MODE} ({'Whitelist only' if MODE=='safe' else 'Full shell access'})")
    print(f"  API Key: {API_KEY}")
    print(f"  Timeout: {TIMEOUT}s")
    print()
    print("  Local URL: http://localhost:%d" % PORT)
    print("  Test:      curl -H 'Authorization: Bearer %s' http://localhost:%d/run?cmd=pwd" % (API_KEY, PORT))
    print()
    print("  Next: Expose with ngrok/cloudflare, then paste openapi.yaml into Custom GPT")
    print("  Press Ctrl+C to stop")
    print("=" * 60)
    
    if DEFAULT_KEY:
        print("\n  ⚠️  WARNING: Using the default API_KEY — binding to loopback only.")
        print("     Set a real key to allow LAN access: API_KEY=your-secret python server.py\n")
    
    print(f"  Bind:    {HOST}:{PORT}")
    server = HTTPServer((HOST, PORT), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
