#!/usr/bin/env python3
"""
Local Runner - Run commands via ChatGPT API WITHOUT ngrok/public URL.
Runs 100% on Termux. Uses OpenAI function calling.

Setup in Termux:
    pip install openai
    export OPENAI_API_KEY="sk-..."
    python local_runner.py

Then just type what you want, e.g. "list files" and it runs automatically.
No copy-paste needed!
"""

import os
import subprocess
import json

try:
    from openai import OpenAI
except ImportError:
    print("Install openai first: pip install openai")
    exit(1)

client = OpenAI(api_key=os.environ.get("OPENAI_API_KEY"))
MODEL = os.environ.get("MODEL", "gpt-4o-mini")

TOOLS = [{
    "type": "function",
    "function": {
        "name": "run_command",
        "description": "Run a shell command in Termux and return output",
        "parameters": {
            "type": "object",
            "properties": {
                "command": {"type": "string", "description": "Shell command to run"}
            },
            "required": ["command"]
        }
    }
}]

def run_command(cmd: str) -> str:
    print(f"\n▶ Running: {cmd}")
    try:
        r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=30, cwd=os.path.expanduser("~"))
        out = (r.stdout + r.stderr)[:4000] or "(no output)"
        print(f"✓ Exit {r.returncode}\n{out}\n")
        return json.dumps({"exit_code": r.returncode, "output": out})
    except Exception as e:
        return json.dumps({"error": str(e)})

def chat():
    print("Termux Local Runner — type 'exit' to quit")
    print(f"Model: {MODEL}\n")
    messages = [{"role": "system", "content": "You are a helpful Termux assistant. Use run_command to execute shell commands when the user asks. Always run commands instead of just telling the user what to type."}]
    
    while True:
        user = input("You: ").strip()
        if user.lower() in ["exit", "quit"]:
            break
        if not user:
            continue
        messages.append({"role": "user", "content": user})
        
        while True:
            resp = client.chat.completions.create(model=MODEL, messages=messages, tools=TOOLS, tool_choice="auto")
            msg = resp.choices[0].message
            messages.append(msg)
            
            if msg.tool_calls:
                for tc in msg.tool_calls:
                    args = json.loads(tc.function.arguments)
                    result = run_command(args["command"])
                    messages.append({"role": "tool", "tool_call_id": tc.id, "content": result})
                continue  # let model see result and reply
            else:
                print(f"\nAI: {msg.content}\n")
                break

if __name__ == "__main__":
    if not os.environ.get("OPENAI_API_KEY"):
        print("Set OPENAI_API_KEY first: export OPENAI_API_KEY='sk-...'")
    else:
        chat()
