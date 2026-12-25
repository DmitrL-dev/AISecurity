# Everything the guards need to run. The guards themselves are downloaded by compare.sh and copied in.
FROM node:24-slim AS node
FROM oven/bun:1-slim AS bun
FROM ghcr.io/astral-sh/uv:0.9-python3.12-bookworm-slim
RUN apt-get update -q && apt-get install -yq --no-install-recommends git jq gawk procps >/dev/null && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN useradd -m -u 1000 dev && mkdir /uvcache && chown dev /uvcache
COPY --chown=dev guards /guards
ENV UV_CACHE_DIR=/uvcache UV_PYTHON_PREFERENCE=only-system UV_LINK_MODE=copy
USER dev
# damage-control needs one Python package. Fetch it now: the containers have no network later.
RUN cd /tmp && { echo '{}' | uv run /guards/damage-control/.claude/skills/damage-control/hooks/damage-control-python/bash-tool-damage-control.py; true; }
ENV UV_OFFLINE=1
