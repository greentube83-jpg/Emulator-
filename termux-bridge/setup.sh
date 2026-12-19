#!/data/data/com.termux/files/usr/bin/bash
# Termux setup script - run once in Termux
# Usage: bash setup.sh

echo "=== Termux Bridge Setup ==="
echo ""

# Update and install Python
pkg update -y
pkg install -y python git curl

# Install ngrok for public URL (choose one method)
echo ""
echo "Installing ngrok..."
curl -sSL https://ngrok-agent.s3.amazonaws.com/ngrok.asc | sudo tee /etc/apt/trusted.gpg.d/ngrok.asc >/dev/null 2>&1 || true
# Alternative: download binary directly
if ! command -v ngrok &> /dev/null; then
  echo "Downloading ngrok binary..."
  curl -L -o /data/data/com.termux/files/usr/bin/ngrok https://bin.equinox.io/c/bNyjgHFD3hN/ngrok-v3-stable-linux-arm64.tgz 2>/dev/null || \
  curl -L -o /tmp/ngrok.tgz https://bin.equinox.io/c/bNyjgHFD3hN/ngrok-v3-stable-linux-arm64.tgz
  tar -xzf /tmp/ngrok.tgz -C /data/data/com.termux/files/usr/bin/ 2>/dev/null || true
  chmod +x /data/data/com.termux/files/usr/bin/ngrok 2>/dev/null || true
fi

echo ""
echo "✅ Setup complete!"
echo ""
echo "Next steps:"
echo "1. Set your API key: export API_KEY='your-secret-key-123'"
echo "2. Start server: python server.py"
echo "3. In another Termux session: ngrok http 8000"
echo "4. Copy ngrok URL into openapi.yaml and Custom GPT"
echo ""
echo "Or use Cloudflare Tunnel (no account needed for quick tunnel):"
echo "  cloudflare tunnel --url http://localhost:8000"
