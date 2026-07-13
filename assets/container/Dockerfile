# spawnrun container arm — Claude Code baked in, egress firewalled to Anthropic.
# Built by `spawnrun setup` (or lazily on the first container-mode run).
# The container is the isolation boundary: the agent runs here, non-root, with
# egress locked to Anthropic. git push + PR happen on the HOST, so this image
# needs no GitHub token and no GitHub/npm egress at runtime.
FROM node:22
RUN apt-get update \
 && apt-get install -y --no-install-recommends iptables dnsutils gosu ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && (update-alternatives --set iptables /usr/sbin/iptables-legacy || true) \
 && npm install -g @anthropic-ai/claude-code
COPY init-firewall.sh /usr/local/bin/init-firewall.sh
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/init-firewall.sh /usr/local/bin/entrypoint.sh
WORKDIR /repo
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
