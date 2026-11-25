#!/usr/bin/env bash
# DevilChain — One-line VPS Deploy Script
# Works on Ubuntu 20.04/22.04/24.04 with as little as 1GB RAM
# Usage: curl -fsSL https://raw.githubusercontent.com/david0154/DevilChain/main/docker/deploy.sh | bash

set -e
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'
CYAN='\033[0;36m'; RESET='\033[0m'; BOLD='\033[1m'

# ── Auto-detect this server's address (no hardcoded IP) ───────
detect_public_ip() {
  local ip="" url
  for url in https://api.ipify.org https://ifconfig.me/ip https://icanhazip.com; do
    ip=$(curl -fsS --max-time 3 "$url" 2>/dev/null | tr -d '[:space:]' || true)
    if [[ "$ip" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]; then echo "$ip"; return 0; fi
  done
}
detect_lan_ip() {
  local ip=""
  ip=$(hostname -I 2>/dev/null | awk '{print $1}' || true)
  if [ -z "$ip" ]; then
    ip=$(ip -4 route get 1.1.1.1 2>/dev/null \
      | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}' || true)
  fi
  echo "$ip"
}

echo -e "${RED}${BOLD}"
echo "  ██████╗ ███████╗██╗   ██╗██╗██╗      ██████╗██╗  ██╗ █████╗ ██╗███╗   ██╗"
echo -e "${RESET}"
echo -e "  ${CYAN}DevilChain Network — Auto Deploy${RESET}"
echo -e "  ${YELLOW}nexuzy.in${RESET} | ${YELLOW}devilone.in${RESET}\n"

# ── Detect OS ─────────────────────────────────────────────────
if [ -f /etc/os-release ]; then
  . /etc/os-release
  OS=$ID
else
  OS=unknown
fi
echo -e "  OS: $OS"

# ── Install Docker if missing ──────────────────────────────────
if ! command -v docker &>/dev/null; then
  echo -e "  ${YELLOW}Installing Docker...${RESET}"
  if [[ "$OS" == "ubuntu" || "$OS" == "debian" ]]; then
    apt-get update -qq
    apt-get install -y -qq ca-certificates curl gnupg lsb-release
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL https://download.docker.com/linux/$OS/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
https://download.docker.com/linux/$OS $(lsb_release -cs) stable" > /etc/apt/sources.list.d/docker.list
    apt-get update -qq
    apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-compose-plugin
  elif [[ "$OS" == "centos" || "$OS" == "rhel" || "$OS" == "fedora" ]]; then
    yum install -y docker docker-compose-plugin
    systemctl enable --now docker
  else
    curl -fsSL https://get.docker.com | sh
  fi
  echo -e "  ${GREEN}✓ Docker installed${RESET}"
fi

# ── Optimize system for blockchain node ───────────────────────
echo -e "  ${CYAN}Applying system optimizations...${RESET}"
cat >> /etc/sysctl.conf << 'EOF'
# DevilChain optimizations
net.core.somaxconn=1024
net.ipv4.tcp_tw_reuse=1
net.ipv4.ip_local_port_range=1024 65535
vm.swappiness=10
vm.overcommit_memory=1
fs.file-max=65536
EOF
sysctl -p &>/dev/null || true

# ── Setup swap if low RAM ──────────────────────────────────────
RAM_MB=$(free -m | awk '/Mem:/{print $2}')
if [ "$RAM_MB" -lt 2048 ] && ! swapon --show | grep -q swap; then
  echo -e "  ${YELLOW}Low RAM ($RAM_MB MB) — creating 1GB swap...${RESET}"
  fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo -e "  ${GREEN}✓ Swap enabled${RESET}"
fi

# ── Clone repo ────────────────────────────────────────────────
if [ ! -d "/opt/devilchain" ]; then
  echo -e "  ${CYAN}Cloning DevilChain...${RESET}"
  git clone https://github.com/david0154/DevilChain.git /opt/devilchain
else
  echo -e "  ${CYAN}Updating DevilChain...${RESET}"
  cd /opt/devilchain && git pull --rebase
fi
cd /opt/devilchain

# ── Start ─────────────────────────────────────────────────────
echo -e "\n  ${CYAN}Starting DevilChain Network...${RESET}"
bash docker/start.sh all

PUB_IP=$(detect_public_ip)
LAN_IP=$(detect_lan_ip)
SERVER_IP="${PUB_IP:-$LAN_IP}"

echo -e "\n${GREEN}${BOLD}═══════════════════════════════════════════${RESET}"
echo -e "${GREEN}  ✓ DevilChain deployed successfully!${RESET}"
echo -e "${GREEN}${BOLD}═══════════════════════════════════════════${RESET}"
if [ -n "$SERVER_IP" ]; then
  echo -e "  ${CYAN}Detected server IP${RESET} → ${BOLD}$SERVER_IP${RESET}${PUB_IP:+ (public)}"
  [ -n "$PUB_IP" ] && [ -n "$LAN_IP" ] && [ "$LAN_IP" != "$PUB_IP" ] \
    && echo -e "  ${CYAN}LAN IP${RESET}             → $LAN_IP"
  echo -e "${GREEN}${BOLD}───────────────────────────────────────────${RESET}"
  echo -e "  DevilWallet   → http://$SERVER_IP:3003"
  echo -e "  DevilScan     → http://$SERVER_IP:3000"
  echo -e "  DevilSocial   → http://$SERVER_IP:3001"
  echo -e "  DevilChat     → http://$SERVER_IP:3002"
  echo -e "  Node REST API → http://$SERVER_IP:8545"
  echo -e "  GraphQL       → http://$SERVER_IP:8546/graphql"
  echo -e "  DevilGuard AI → http://$SERVER_IP:8547"
  echo -e "  DevilStorage  → http://$SERVER_IP:8548"
  echo -e "  DevilBridge   → http://$SERVER_IP:8549"
  echo -e "${GREEN}${BOLD}───────────────────────────────────────────${RESET}"
  echo -e "  ${YELLOW}Open firewall ports: 8545 8546 8547 8548 8549 3000 3001 3002 3003${RESET}"
  echo -e "  ${YELLOW}Wallet → Server & ports page shows the live detection: http://$SERVER_IP:3003/server${RESET}"
else
  echo -e "  ${YELLOW}Could not detect a public IP — open http://localhost:3003/server on the server.${RESET}"
fi
echo -e "  Re-detect → bash docker/start.sh urls"
echo -e "  To test   → bash docker/start.sh test\n"
