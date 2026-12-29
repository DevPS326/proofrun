#!/usr/bin/env bash
set -euo pipefail
model_dir="$HOME/.cache/proofrun-model"
model_file="$model_dir/Qwen3-4B-Instruct-2507-Q4_K_M.gguf"
model_hash=3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597
image_ref="${1:-ghcr.io/ggml-org/llama.cpp@sha256:f4f011fbe563d864a1cac994d9f12962c58ce6b2cc62eaf75da758a85e2fb6b2}"
mkdir -p "$model_dir"
if ! printf '%s  %s\n' "$model_hash" "$model_file" | sha256sum -c --status; then
  rm -f "$model_file" "$model_file.partial"
  curl --fail --location --retry 3 --connect-timeout 20 --max-time 1200 --output "$model_file.partial" 'https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_K_M.gguf'
  printf '%s  %s\n' "$model_hash" "$model_file.partial" | sha256sum -c
  mv "$model_file.partial" "$model_file"
fi
printf '%s  %s\n' "$model_hash" "$model_file" | sha256sum -c
docker pull "$image_ref"
resolved="$(docker image inspect --format '{{index .RepoDigests 0}}' "$image_ref")"
if [[ ! "$resolved" =~ ^ghcr\.io/ggml-org/llama\.cpp@sha256:[0-9a-f]{64}$ ]]; then echo 'Inference image digest unavailable'; exit 1; fi
printf 'image_ref=%s\n' "$resolved" >> "$GITHUB_OUTPUT"
printf 'PROOFRUN_BACKEND_ID=gguf-sha256:%s;server:%s;ctx:32768;threads:4;parallel:1;gpu:0\n' "$model_hash" "$resolved" >> "$GITHUB_ENV"
# Recover the same inference container after a crash, without changing trial budgets.
docker run -d --name proofrun-inference --restart=on-failure:3 --security-opt=no-new-privileges --cap-drop=ALL --memory=10g --cpus=4 -p 127.0.0.1:8080:8080 -v "$model_dir:/models:ro" "$resolved" -m /models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf --alias qwen3-4b-instruct-2507-q4-k-m --host 0.0.0.0 --port 8080 --ctx-size 32768 --threads 4 --parallel 1 --n-gpu-layers 0
for i in $(seq 1 180); do
  if curl -fsS --max-time 3 http://127.0.0.1:8080/health >/dev/null 2>&1; then echo 'Keyless local model is ready'; curl -fsS http://127.0.0.1:8080/v1/models | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{const r=JSON.parse(s);if(!r.data?.some(m=>m.id==="qwen3-4b-instruct-2507-q4-k-m"))process.exit(1);console.log("Model alias validated")})'; exit 0; fi
  if [[ $(docker inspect --format '{{.State.Running}}' proofrun-inference 2>/dev/null || true) != true ]]; then echo 'Inference container exited'; docker logs --tail 80 proofrun-inference || true; exit 1; fi
  sleep 2
done
docker logs --tail 80 proofrun-inference || true
exit 1
