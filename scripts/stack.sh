#!/usr/bin/env bash
# Day-to-day commands for either stack, independently of the other.
#   ./scripts/stack.sh <buzz|ai> <command> [service]
# Commands:
#   ps                 containers and their state
#   logs [svc]         follow logs (Ctrl+C to leave); LINES=200 to change the backlog
#   stop [svc]         stop containers (kept, data untouched)        start [svc]   start them again
#   restart [svc]      restart                                          up            create/update containers (no build)
#   down               remove this stack's containers and its private network (data dirs and external networks stay)
#   pull               buzz: pull nginx/mongo/redis + rebuild api/worker/web · ai: pull model-server images
#   health             state + internal checks (buzz: /healthz and AI reachability; ai: each service's API)
#   ai-check           (buzz) check that api and worker can reach all three AI services over ai-stack
#   model [name]       (ai) download/update an Ollama model (default: AI_LLM_MODEL from ai/.env) and list models
#   config             print the resolved compose configuration
. "$(dirname "$0")/lib.sh"
stack="${1:-}"; cmd="${2:-}"; svc="${3:-}"
case "$stack" in buzz) dc=buzz_dc; need_file .env; need_file buzz/.env;; ai) dc=ai_dc; need_file ai/.env;; *) sed -n 2,16p "$0"; exit 2;; esac

ai_check() { # from api and worker, over ai-stack, using Node's fetch (no extra tools in the image)
  local js='const u=[["ai-rembg","http://ai-rembg:7000/api"],["ai-llm","http://ai-llm:11434/api/tags"],["ai-translate","http://ai-translate:5000/languages"]];let bad=0;(async()=>{for(const[n,x]of u){try{const r=await fetch(x,{signal:AbortSignal.timeout(5000)});console.log((r.ok?"  ok   ":"  FAIL ")+n+" "+r.status);if(!r.ok)bad++}catch(e){console.log("  FAIL "+n+" "+(e.cause?.code||e.message));bad++}}process.exit(bad?1:0)})()'
  local rc=0
  for s in api worker; do echo "$s →"; buzz_dc exec -T "$s" node -e "$js" || rc=1; done
  return $rc
}
probe_ai() { # each AI service checks its own port from inside its container
  local py='import sys,urllib.request;print("  ok   " if urllib.request.urlopen(sys.argv[1],timeout=5).status==200 else "  FAIL ", sys.argv[1])'
  ai_dc exec -T ai-rembg python -c "$py" http://127.0.0.1:7000/api 2>/dev/null || echo "  FAIL ai-rembg (starting, or model download in progress)"
  ai_dc exec -T ai-llm ollama list 2>/dev/null | sed 's/^/  /' || echo "  FAIL ai-llm"
  ai_dc exec -T ai-translate /app/venv/bin/python -c "$py" http://127.0.0.1:5000/languages 2>/dev/null || echo "  FAIL ai-translate (first start downloads language models — can take minutes)"
}

case "$cmd" in
  ps) $dc ps ;;
  logs) $dc logs -f --tail="${LINES:-100}" ${svc:+"$svc"} ;;
  stop|start|restart) $dc "$cmd" ${svc:+"$svc"} ;;
  up) $dc up -d --remove-orphans ;;
  down) $dc down ;;   # never add -v: volumes are not used, and host data dirs are never touched by compose
  pull) if [ "$stack" = buzz ]; then buzz_dc pull sampbuzz mongo redis && buzz_dc build --pull; else ai_dc pull; fi
        ok "images updated — apply with: ./scripts/stack.sh $stack up" ;;
  health)
    $dc ps
    if [ "$stack" = buzz ]; then
      buzz_dc exec -T sampbuzz wget -qO- http://127.0.0.1/healthz && echo || warn "/healthz did not answer"
      ai_check || warn "some AI services are not reachable (fine if the ai stack is not deployed)"
    else probe_ai; fi ;;
  ai-check) [ "$stack" = buzz ] || die "ai-check runs on the buzz stack"; ai_check ;;
  model) [ "$stack" = ai ] || die "model runs on the ai stack"
         m="${svc:-$(env_get ai/.env AI_LLM_MODEL)}"; m="${m:-qwen2.5:3b}"
         info "pulling Ollama model $m"; ai_dc exec -T ai-llm ollama pull "$m" && ai_dc exec -T ai-llm ollama list
         [ "$m" = "$(env_get .env AI_LLM_MODEL)" ] || [ -z "$(env_get .env AI_LLM_MODEL)" ] || warn "AI_LLM_MODEL in .env is '$(env_get .env AI_LLM_MODEL)' — set it (or Connect apps → AI tools) to '$m' so the app uses it" ;;
  config) $dc config ;;
  *) sed -n 2,16p "$0"; exit 2 ;;
esac
