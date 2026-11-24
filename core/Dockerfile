# DevilChain Core Node — image built from the ./core crate
# Used by docker/docker-compose.yml (context: ../core)
# Developed by Nexuzy Lab (nexuzy.in) | Powered by Devil One (devilone.in)

FROM rust:slim AS builder
WORKDIR /build
RUN apt-get update && apt-get install -y --no-install-recommends \
        pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*

# Cargo.lock is committed so image builds are reproducible
COPY Cargo.toml Cargo.lock ./
COPY src ./src
# Build the real binary. (No dummy-main dependency-cache layer: it can leave a
# stale empty binary behind and produce an image that starts and exits at once.)
RUN cargo build --release --locked

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates curl libssl3 && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --home /app devil \
    && mkdir -p /app /data/chain \
    && chown -R devil:devil /app /data/chain

WORKDIR /app
COPY --from=builder /build/target/release/devilchain-node /usr/local/bin/devilchain-node

ENV RUST_LOG=info \
    NODE_PORT=8545 \
    GRAPHQL_PORT=8546 \
    P2P_PORT=30303 \
    DEVIL_DB_PATH=/data/chain

USER devil
EXPOSE 8545 8546 30303
VOLUME ["/data/chain"]

HEALTHCHECK --interval=15s --timeout=5s --retries=5 --start-period=30s \
  CMD curl -fsS http://127.0.0.1:8545/api/status || exit 1

CMD ["devilchain-node"]
