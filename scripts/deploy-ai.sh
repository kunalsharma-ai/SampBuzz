#!/usr/bin/env bash
# Deploys / updates the optional AI stack (ai/compose.yml) on its own. Safe to run again.
#   ./scripts/deploy-ai.sh              check → validate → create data dirs → pull → start
#   ./scripts/deploy-ai.sh --model      also download the Ollama model named in ai/.env (AI_LLM_MODEL)
# Never deletes containers, volumes or data.
. "$(dirname "$0")/lib.sh"
PULL_MODEL=0; [ "${1:-}" = "--model" ] && PULL_MODEL=1

need_file ai/.env
AI_DATA_DIR="$(env_get ai/.env AI_DATA_DIR)"; need_abs_dir_var AI_DATA_DIR "$AI_DATA_DIR"
need_network ai-stack
check_project_owner ai "$ROOT/ai/compose.yml"

info "validating ai/compose.yml"
ai_dc config -q && ok "compose configuration is valid"

info "pulling images"
ai_dc pull

info "preparing $AI_DATA_DIR"
ensure_dir "$AI_DATA_DIR" "0:0" 0755
ensure_dir "$AI_DATA_DIR/rembg" "0:0" 0750                                             # rembg runs as root
ensure_dir "$AI_DATA_DIR/ollama" "0:0" 0750                                            # ollama runs as root
ensure_dir "$AI_DATA_DIR/translate" "$(ids_of libretranslate/libretranslate:v1.6.2 libretranslate 1032:1032)" 0750
# rembg downloads its models at image build time (into /root/.u2net); copy them in so nothing is re-downloaded
seed_from_image danielgatis/rembg:2.0.59 /root/.u2net "$AI_DATA_DIR/rembg"
seed_from_image libretranslate/libretranslate:v1.6.2 /home/libretranslate/.local "$AI_DATA_DIR/translate"

info "starting the ai stack"
ai_dc up -d --remove-orphans
ai_dc ps
[ $PULL_MODEL = 1 ] && "$ROOT/scripts/stack.sh" ai model
ok "ai stack is up. First start downloads models (LibreTranslate can take several minutes). Check: ./scripts/stack.sh ai health"
