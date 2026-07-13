#!/usr/bin/env bash
# Default-deny egress; allow only DNS + HTTPS to Anthropic (plus any hosts in
# $SPAWNRUN_ALLOW_DOMAINS, space-separated). Runs as root at container start
# (needs NET_ADMIN), before the entrypoint drops to the run user.
#
# Simpler than Anthropic's devcontainer firewall on purpose: spawnrun does git
# push + PR on the HOST, so the container needs neither GitHub nor npm egress.
set -euo pipefail

iptables -F
iptables -P INPUT DROP
iptables -P FORWARD DROP
iptables -P OUTPUT DROP

# loopback + return traffic for connections we initiate
iptables -A INPUT  -i lo -j ACCEPT
iptables -A OUTPUT -o lo -j ACCEPT
iptables -A INPUT  -m state --state ESTABLISHED,RELATED -j ACCEPT
iptables -A OUTPUT -m state --state ESTABLISHED,RELATED -j ACCEPT

# DNS out (needed to resolve the allowlist below)
iptables -A OUTPUT -p udp --dport 53 -j ACCEPT
iptables -A OUTPUT -p tcp --dport 53 -j ACCEPT

# HTTPS out — Anthropic only (+ optional extra domains)
ALLOW="api.anthropic.com statsig.anthropic.com ${SPAWNRUN_ALLOW_DOMAINS:-}"
for host in $ALLOW; do
  [ -n "$host" ] || continue
  for ip in $(getent ahostsv4 "$host" | awk '{print $1}' | sort -u); do
    iptables -A OUTPUT -p tcp -d "$ip" --dport 443 -j ACCEPT
  done
done
echo "spawnrun firewall: egress locked to [$ALLOW ] + DNS"
