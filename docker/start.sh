#!/usr/bin/env bash
# DevilChain Network - Master Start Script
# Optimized for low-resource VPS (2 CPU / 2GB RAM)
# Developed by Nexuzy Lab | Powered by Devil One
#
#   bash docker/start.sh all      # whole product stack (auto resource mode)
#   bash docker/start.sh node     # node + AI only
#   bash docker/start.sh test     # pytest suite against the running stack
#   bash docker/start.sh status   # detected IP + containers + resources + health
#   bash docker/start.sh urls     # detected server IP + every service IP:port
#   bash docker/start.sh logs     # follow node + AI logs
#   bash docker/start.sh stop     # stop everything
#   bash docker/start.sh clean    # remove containers, volumes, images
set -e

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'
CYAN='\033[0;36m'; RESET='\033[0m'; BOLD='\033[1m'

CD="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Git Bash reports /c/Users/... — Docker needs the native C:\Users\... form.
if command -v cygpath >/dev/null 2>&1; then
  CD="$(cygpath -w "$CD")"
fi
COMPOSE_FILE="$CD/docker-compose.yml"
LITE_COMPOSE="$CD/docker-compose.lite.yml"
# Git Bash on Windows mangles container-side paths; harmless on Linux/macOS.
export MSYS_NO_PATHCONV=1

# Auto-select the smallest stack that fits this machine's RAM.
# The full stack is tuned to ~870 MB of limits (all nine services); on a
# machine below 1.5 GB the lite stack (node, AI, scan, wallet, bridge) is used.
# Override with DEVIL_COMPOSE=lite or DEVIL_COMPOSE=full.
auto_compose() {
  local ram_kb ram_mb
  ram_kb=$(grep MemTotal /proc/meminfo 2>/dev/null | awk '{print $2}' || echo 2097152)
  ram_mb=$((ram_kb / 1024))
  case "${DEVIL_COMPOSE:-auto}" in
    lite) COMPOSE_FILE="$LITE_COMPOSE" ;;
    full) COMPOSE_FILE="$CD/docker-compose.yml" ;;
        *)    if [ "$ram_mb" -lt 1500 ]; then COMPOSE_FILE="$LITE_COMPOSE"; fi ;;
  esac
}
auto_compose

# Quote the compose file: install paths often contain spaces ("Users/Manoj Konark").
dc() { docker compose -f "$COMPOSE_FILE" "$@"; }

# Is a container from this stack running?
have() { docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$1"; }
stack_is_lite() { [ "$COMPOSE_FILE" = "$LITE_COMPOSE" ]; }

banner() {
  echo -e "${RED}${BOLD}"
  echo "  ██████╗ ███████╗██╗   ██╗██╗██╗      ██████╗██╗  ██╗ █████╗ ██╗███╗   ██╗"
  echo "  ██╔══██╗██╔════╝██║   ██║██║██║     ██╔════╝██║  ██║██╔══██╗██║████╗  ██║"
  echo "  ██║  ██║█████╗  ██║   ██║██║██║     ██║     ███████║███████║██║██╔██╗ ██║"
  echo "  ██║  ██║██╔══╝  ╚██╗ ██╔╝██║██║     ██║     ██╔══██║██╔══██║██║██║╚██╗██║"
  echo "  ██████╔╝███████╗ ╚████╔╝ ██║███████╗╚██████╗██║  ██║██║  ██║██║██║ ╚████║"
  echo "  ╚═════╝ ╚══════╝  ╚═══╝  ╚═╝╚══════╝ ╚═════╝╚═╝  ╚═╝╚═╝  ╚═╝╚═╝╚═╝  ╚═══╝"
  echo -e "${RESET}  ${CYAN}DevilChain Network — Testnet 2026${RESET}"
  echo -e "  ${YELLOW}Nexuzy Lab${RESET} (nexuzy.in) | ${YELLOW}Devil One${RESET} (devilone.in)\n"
}

check_deps() {
  for cmd in docker curl; do
    if ! command -v $cmd &>/dev/null; then
      echo -e "${RED}✗ Missing: $cmd${RESET}" && exit 1
    fi
  done
  if ! docker compose version &>/dev/null; then
    echo -e "${RED}✗ Docker Compose v2 required (docker compose, not docker-compose)${RESET}" && exit 1
  fi
}

check_resources() {
  echo -e "${CYAN}── System Resources ─────────────────────${RESET}"
  local ram_kb=$(grep MemTotal /proc/meminfo 2>/dev/null | awk '{print $2}' || echo 2097152)
  local ram_mb=$((ram_kb / 1024))
  local cpus=$(nproc 2>/dev/null || echo 2)
  local disk=$(df -BG / 2>/dev/null | awk 'NR==2{print $4}' | tr -d 'G' || echo 10)

  echo -e "  RAM : ${ram_mb}MB  CPUs: ${cpus}  Disk: ${disk}GB free"

  if [ "$ram_mb" -lt 800 ]; then
    echo -e "  ${YELLOW}⚠  Low RAM detected (<800MB). Starting minimal mode (node + AI only).${RESET}"
    export DEVIL_MODE=minimal
    COMPOSE_FILE="$CD/docker-compose.yml"
  elif stack_is_lite; then
    echo -e "  ${YELLOW}⚠  Limited RAM (<1.5GB). Using the lite stack (node, AI, storage, bridge, explorer, wallet).${RESET}"
    export DEVIL_MODE=lite
  else
    echo -e "  ${GREEN}✓  Resources OK (full stack budget ~870MB)${RESET}"
    export DEVIL_MODE=full
  fi
  echo
}

wait_healthy() {
  local name=$1 url=$2 max=${3:-60} i=0
  echo -ne "  Waiting for ${CYAN}$name${RESET} "
  until curl -sf "$url" &>/dev/null; do
    sleep 2; i=$((i+2))
    echo -ne "."
    [ $i -ge $max ] && { echo -e " ${RED}TIMEOUT${RESET}"; return 1; }
  done
  echo -e " ${GREEN}✓${RESET}"
}

# Auto-detect the public IP of this server (no hardcoded address).
detect_public_ip() {
  local ip="" url
  for url in https://api.ipify.org https://ifconfig.me/ip https://icanhazip.com; do
    ip=$(curl -fsS --max-time 3 "$url" 2>/dev/null | tr -d '[:space:]' || true)
    if [[ "$ip" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]; then
      echo "$ip"; return 0
    fi
  done
}

# Auto-detect the primary LAN / interface address of this server.
detect_lan_ip() {
  local ip=""
  ip=$(hostname -I 2>/dev/null | awk '{print $1}' || true)
  if [ -z "$ip" ]; then
    ip=$(ip -4 route get 1.1.1.1 2>/dev/null \
      | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}' || true)
  fi
  if [ -z "$ip" ]; then
    # Git Bash on Windows
    ip=$(ipconfig 2>/dev/null | grep -i 'IPv4' | head -1 | awk -F: '{print $2}' | tr -d ' \r' || true)
  fi
  echo "$ip"
}

print_urls() {
  local pub lan ip
  pub=$(detect_public_ip)
  lan=$(detect_lan_ip)
  ip="${pub:-$lan}"

  echo -e "\n${GREEN}${BOLD}═══════════════════════════════════════════${RESET}"
  echo -e "${GREEN}  DevilChain Network — All Services Ready${RESET}"
  echo -e "${GREEN}${BOLD}═══════════════════════════════════════════${RESET}"
  if [ -n "$ip" ]; then
    echo -e "  ${CYAN}Detected IP   ${RESET}   → ${BOLD}$ip${RESET}${pub:+ (public)}"
    [ -n "$pub" ] && [ -n "$lan" ] && [ "$lan" != "$pub" ] \
      && echo -e "  ${CYAN}LAN IP        ${RESET}   → $lan"
    echo -e "${GREEN}${BOLD}───────────────────────────────────────────${RESET}"
    have devilchain_node && echo -e "  ${CYAN}Node REST API ${RESET}   → http://$ip:8545"
    have devilchain_node && echo -e "  ${CYAN}GraphQL       ${RESET}   → http://$ip:8546/graphql"
    have devilguard_ai   && echo -e "  ${CYAN}DevilGuard AI ${RESET}   → http://$ip:8547"
    have devilstorage    && echo -e "  ${CYAN}DevilStorage  ${RESET}   → http://$ip:8548"
    have devilbridge     && echo -e "  ${CYAN}DevilBridge   ${RESET}   → http://$ip:8549"
    have devilscan       && echo -e "  ${CYAN}DevilScan     ${RESET}   → http://$ip:3000"
    have devilsocial     && echo -e "  ${CYAN}DevilSocial   ${RESET}   → http://$ip:3001"
    have devilchat       && echo -e "  ${CYAN}DevilChat     ${RESET}   → http://$ip:3002"
    have devilwallet     && echo -e "  ${CYAN}DevilWallet   ${RESET}   → http://$ip:3003"
    echo -e "${GREEN}${BOLD}───────────────────────────────────────────${RESET}"
    echo -e "  ${YELLOW}Open from any device: http://$ip:3003 (wallet) / :3000 (explorer)${RESET}"
    if stack_is_lite; then
      echo -e "  ${YELLOW}Firewall ports (lite stack): 8545 8546 8547 8549 3000 3003${RESET}"
    else
      echo -e "  ${YELLOW}Firewall ports: 8545 8546 8547 8548 8549 3000 3001 3002 3003${RESET}"
    fi
  fi
  echo -e "  ${CYAN}Also on this machine (localhost)${RESET}"
  have devilchain_node && echo -e "    node :8545 · graphql :8546"
  have devilguard_ai   && echo -e "    ai :8547"
  have devilstorage    && echo -e "    storage :8548"
  have devilbridge     && echo -e "    bridge :8549"
  have devilscan       && echo -e "    scan :3000"
  have devilsocial     && echo -e "    social :3001"
  have devilchat       && echo -e "    chat :3002"
  have devilwallet     && echo -e "    wallet :3003"
  echo -e "${GREEN}${BOLD}═══════════════════════════════════════════${RESET}\n"
}

cmd_start() {
  banner; check_deps; check_resources
  echo -e "${CYAN}── Building & Starting Services ─────────${RESET}"

  case "$DEVIL_MODE" in
    minimal) dc up -d --build devilchain-node devilguard-ai ;;
    lite)    dc up -d --build ;;
    *)       dc up -d --build ;;
  esac

  wait_healthy "node"     "http://localhost:8545/api/status"
  wait_healthy "AI"       "http://localhost:8547/health"  40
  if [ "$DEVIL_MODE" = "lite" ]; then
    wait_healthy "bridge"   "http://localhost:8549/health"  30
    wait_healthy "explorer" "http://localhost:3000"         60
    wait_healthy "wallet"   "http://localhost:3003"         60
  elif [ "$DEVIL_MODE" = "full" ]; then
    wait_healthy "storage"  "http://localhost:8548/stats"   30
    wait_healthy "bridge"   "http://localhost:8549/health"  30
    wait_healthy "explorer" "http://localhost:3000"         60
    wait_healthy "wallet"   "http://localhost:3003"         60
  fi
  print_urls
}

cmd_node() {
  banner; check_deps
  echo -e "${CYAN}Starting node + AI only (minimal)...${RESET}"
  dc up -d --build devilchain-node devilguard-ai
  wait_healthy "node" "http://localhost:8545/api/status"
  local ip
  ip=$(detect_public_ip); ip="${ip:-$(detect_lan_ip)}"
  echo -e "  ${GREEN}✓ Node ready at http://localhost:8545${RESET}"
  [ -n "$ip" ] && echo -e "  ${GREEN}✓ Reachable from other devices at http://$ip:8545${RESET}"
  echo
}

cmd_test() {
  banner; check_deps
  echo -e "${CYAN}── Running DevilChain Test Suite ────────${RESET}\n"
  if ! curl -sf http://localhost:8545/api/status &>/dev/null; then
    echo -e "  ${YELLOW}Node not running — starting node first...${RESET}"
    cmd_node
  fi
  # Run the tester inside the compose network so service names resolve
  # (devilchain-node:8545, devilscan:3000, ...). Falls back to host-gateway.
  local net
  net=$(docker inspect devilchain_node \
    --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{end}}' 2>/dev/null || true)

  if [ -n "$net" ]; then
    docker run --rm --network "$net" \
      -e NODE_API=http://devilchain-node:8545 \
      -e GRAPHQL_API=http://devilchain-node:8546 \
      -e AI_API=http://devilguard-ai:8547 \
      -e STORAGE_API=http://devilstorage:8548 \
      -e BRIDGE_API=http://devilbridge:8549 \
      -e SCAN_API=http://devilscan:3000 \
      -v "$CD/tests:/tests" -w /tests \
      python:3.11-slim bash -c "
        pip install -q requests pytest colorama cryptography &&
        python -m pytest . -v --tb=short
      "
  else
    docker run --rm --add-host=host.docker.internal:host-gateway \
      -e NODE_API=http://host.docker.internal:8545 \
      -e GRAPHQL_API=http://host.docker.internal:8546 \
      -e AI_API=http://host.docker.internal:8547 \
      -e STORAGE_API=http://host.docker.internal:8548 \
      -e BRIDGE_API=http://host.docker.internal:8549 \
      -e SCAN_API=http://host.docker.internal:3000 \
      -v "$CD/tests:/tests" -w /tests \
      python:3.11-slim bash -c "
        pip install -q requests pytest colorama cryptography &&
        python -m pytest . -v --tb=short
      "
  fi
}

cmd_urls() {
  print_urls
}

cmd_status() {
  local pub lan
  pub=$(detect_public_ip); lan=$(detect_lan_ip)
  echo -e "${CYAN}── Detected Address ─────────────────────${RESET}"
  echo -e "  Public IP : ${pub:-not detected}"
  echo -e "  LAN IP    : ${lan:-not detected}"
  echo
  echo -e "  Stack     : $(stack_is_lite && echo 'lite (node, AI, storage, bridge, explorer, wallet)' || echo 'full (all services)')"
  echo
  echo -e "${CYAN}── Container Status ─────────────────────${RESET}"
  dc ps
  echo
  echo -e "${CYAN}── Resource Usage ───────────────────────${RESET}"
  docker stats --no-stream --format \
    "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}" \
    2>/dev/null | head -20 || true
  echo
  echo -e "${CYAN}── Health Checks ────────────────────────${RESET}"
  for ep in \
    "Node:http://localhost:8545/api/status:devilchain_node" \
    "GraphQL:http://localhost:8546/graphql:devilchain_node" \
    "AI:http://localhost:8547/health:devilguard_ai" \
    "Storage:http://localhost:8548/stats:devilstorage" \
    "Bridge:http://localhost:8549/health:devilbridge" \
    "Explorer:http://localhost:3000:devilscan" \
    "Wallet:http://localhost:3003:devilwallet"; do
    name=${ep%%:*}; rest=${ep#*:}; url=${rest%:*}; container=${rest##*:}
    have "$container" || continue
    if curl -sf "$url" &>/dev/null; then
      echo -e "  ${GREEN}✓ $name${RESET}"
    else
      echo -e "  ${RED}✗ $name (down)${RESET}"
    fi
  done
}

cmd_logs() {
  dc logs -f --tail=50 devilchain-node devilguard-ai
}

cmd_stop()  { dc stop; echo -e "${GREEN}All services stopped.${RESET}"; }
cmd_clean() {
  dc down -v --remove-orphans
  docker system prune -f
  echo -e "${GREEN}All containers + volumes removed.${RESET}"
}

case "${1:-all}" in
  all|start) cmd_start  ;;
  node)      cmd_node   ;;
  test)      cmd_test   ;;
  status)    cmd_status ;;
  logs)      cmd_logs   ;;
  stop)      cmd_stop   ;;
  clean)     cmd_clean  ;;
  ips|urls)  cmd_urls   ;;
  *) echo -e "Usage: $0 {all|node|test|status|logs|stop|clean|urls}" ;;
esac
