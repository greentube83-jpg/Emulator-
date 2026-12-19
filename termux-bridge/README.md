# Termux Bridge — Let ChatGPT Run Commands in Termux (No Copy-Paste)

Run shell commands in Termux on your Android phone directly from ChatGPT. No more copying commands from chat into terminal.

## How it works

```
You (ChatGPT app)  →  Custom GPT  →  ngrok URL  →  Termux server.py  →  runs command  →  returns output
```

## Quick Start (5 minutes)

### 1. Install Termux
- Install **Termux** from F-Droid (not Play Store — it's outdated): https://f-droid.org/packages/com.termux/
- Open Termux

### 2. Copy this project to your phone
- Download the `termux-bridge` folder from here
- Move it to Termux: `cp -r ~/Download/termux-bridge ~/` or use `termux-setup-storage` then copy

### 3. Setup in Termux
```bash
cd ~/termux-bridge
bash setup.sh
```

### 4. Start the server
```bash
export API_KEY="my-secret-key-12345"   # change this!
export MODE="full"                      # "full" = any command, "safe" = whitelist only
python server.py
```

You should see:
```
TERMUX BRIDGE - ChatGPT Command Runner
Port: 8000
Mode: full
Local URL: http://localhost:8000
```

### 5. Test it works (in same Termux, new session)
```bash
curl -H "Authorization: Bearer my-secret-key-12345" http://localhost:8000/run?cmd=pwd
curl -H "Authorization: Bearer my-secret-key-12345" -X POST http://localhost:8000/run -H "Content-Type: application/json" -d '{"command":"ls -la"}'
```

### 6. Expose to internet with ngrok
Open a **second Termux session** (swipe from left edge → New Session):
```bash
ngrok http 8000
```
Copy the `https://xxxx.ngrok-free.app` URL.

> **Alternative:** Cloudflare Tunnel (no signup for quick tunnel):
> ```bash
> cloudflare tunnel --url http://localhost:8000
> ```
> Or install: `pkg install cloudflare-tunnel` / download binary

### 7. Create Custom GPT
1. Go to https://chatgpt.com/gpts → Create
2. Name it: `Termux Runner`
3. Instructions (paste this):
```
You are a Termux command runner. When the user asks you to run something, use the runCommand tool.
Always explain what you're about to run, then run it, then show the output clearly.
You can run any shell command: ls, cat, python, pip, git, termux-battery-status, etc.
If a command fails, show the error and suggest a fix.
```
4. Go to **Configure → Actions → Create new action**
5. Delete the example schema, paste the contents of `openapi.yaml`
6. Replace `https://YOUR-NGROK-URL.ngrok-free.app` with your ngrok URL
7. **Authentication:** Select `API Key`, enter your `API_KEY` value (e.g. `my-secret-key-12345`)
8. Save → Start chatting!

Now just say: *"Run ls -la in my home directory"* and ChatGPT will do it.

## Example prompts to try
- "Check my phone battery"
- "List all files in my home folder"
- "Run python3 --version"
- "Show me disk usage"
- "Create a folder called test and list it"
- "What is my current directory and user?"

## Security
- **Always set a strong API_KEY** — anyone with the ngrok URL + key can run commands
- Use `MODE=safe` if you want whitelist-only commands
- Stop ngrok when not using it: `Ctrl+C` in ngrok session
- Don't share your ngrok URL publicly
- For extra safety, use Tailscale instead of ngrok (private VPN, no public URL)

## Modes
| Mode | What it allows |
|------|---------------|
| `full` (default) | Any shell command (with basic destructive-pattern blocking) |
| `safe` | Only whitelisted commands: ls, cat, pwd, python, git, termux-* tools, etc. |

Start safe, switch to full when comfortable:
```bash
MODE=safe python server.py
```

## Troubleshooting
**"Unauthorized"** — Check API_KEY matches in server and Custom GPT Action auth
**"Failed to fetch" / ngrok warning** — Add header `ngrok-skip-browser-warning: true` in Custom GPT, or use Cloudflare Tunnel
**Server not reachable** — Make sure both `server.py` and `ngrok` are running in Termux, phone screen stays on (use `termux-wake-lock`)
**Command timeout** — Increase timeout: `TIMEOUT=60 python server.py`

## Keep Termux alive
```bash
termux-wake-lock          # prevent phone sleeping and killing Termux
termux-notification -t "Termux Bridge running"
```

## Files
- `server.py` — The bridge server (zero dependencies, Python stdlib only)
- `openapi.yaml` — Paste into Custom GPT Actions
- `setup.sh` — One-time Termux setup
- `test_client.py` — Test the server from your PC/phone browser

## Alternative: No internet needed (Local API mode)
If you don't want ngrok, use `local_runner.py` — it uses OpenAI API function-calling to run commands directly on Termux without a public URL. See README in that file.
