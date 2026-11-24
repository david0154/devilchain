# DevilChain Node image — single-node (L1 core) container
#   docker build -t devilchain-node .
#   docker run -p 8545:8545 -p 8546:8546 -v devilchain-data:/data/chain devilchain-node
# Developed by Nexuzy Lab (nexuzy.in) | Powered by Devil One (devilone.in)

FROM rust:slim AS builder
WORKDIR /src
RUN apt-get update && apt-get install -y --no-install-recommends \
        pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*
# Cargo.lock is committed so image builds are reproducible
COPY core/Cargo.toml core/Cargo.lock ./
COPY core/ ./
# reqwest/native-tls needs the OpenSSL headers installed above
RUN cargo build --release --locked

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates curl libssl3 && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --home /app devil \
    && mkdir -p /app /data/chain \
    && chown -R devil:devil /app /data/chain

WORKDIR /app
COPY --from=builder /src/target/release/devilchain-node /usr/local/bin/devilchain-node

ENV RUST_LOG=info \
    NODE_PORT=8545 \
    GRAPHQL_PORT=8546 \
    P2P_PORT=30303 \
    DEVIL_DB_PATH=/data/chain \
    MINING_ENABLED=true

USER devil
EXPOSE 8545 8546 30303
VOLUME ["/data/chain"]

HEALTHCHECK --interval=15s --timeout=5s --retries=5 --start-period=30s \
  CMD curl -fsS http://127.0.0.1:8545/api/status || exit 1

CMD ["devilchain-node"]
