#!/bin/bash
# Build the venv (CPU torch, transformers, numpy) and link the unit. Does not start or enable it.
set -e
D=$(cd "$(dirname "$0")" && pwd)
[ -x "$D/.venv/bin/python" ] || uv venv "$D/.venv" -q
"$D/.venv/bin/python" -c "import torch, transformers, numpy" 2>/dev/null || {
  uv pip install -q --python "$D/.venv/bin/python" torch --index-url https://download.pytorch.org/whl/cpu
  uv pip install -q --python "$D/.venv/bin/python" transformers numpy
}
# serve.py runs offline, so fetch the model files here, once (about 130 MB)
HF_HUB_OFFLINE=0 "$D/.venv/bin/python" -c "from transformers import AutoModel, AutoTokenizer; m='BAAI/bge-small-en-v1.5'; AutoTokenizer.from_pretrained(m); AutoModel.from_pretrained(m)"
U=~/.config/systemd/user/kb-dense.service; mkdir -p ~/.config/systemd/user; rm -f "$U"
if [ -e ~/.hive-account ]; then sed -e "s|%h|$HOME|g" -e "s|^\[Service\]|&\nEnvironment=HOME=$HOME|" "$D/kb-dense.service" > "$U"   # a Hive in a folder of someone's account: systemd's %h and HOME are the account's own
else ln -s "$D/kb-dense.service" "$U"; fi
systemctl --user daemon-reload
echo "ready: systemctl --user start kb-dense"
