# DevilStorage Node — Rust (devil-storage-node)
# Used by docker/docker-compose.yml (context: ../storage)
# Developed by Nexuzy Lab (nexuzy.in) | Powered by Devil One (devilone.in)

FROM rust:slim AS builder
WORKDIR /build
COPY Cargo.toml Cargo.lock ./
COPY src ./src
# Build the real binary (no dummy-main cache layer — it can leave a stale
# no-op binary in the image).
RUN cargo build --release --locked

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates curl && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /data/devil-storage

WORKDIR /app
COPY --from=builder /build/target/release/devil-storage-node /usr/local/bin/devil-storage-node

ENV RUST_LOG=info STORAGE_PATH=/data/devil-storage PORT=8548 CAPACITY_GB=100
EXPOSE 8548
VOLUME ["/data/devil-storage"]

HEALTHCHECK --interval=20s --timeout=5s --retries=5 --start-period=10s \
  CMD curl -fsS http://127.0.0.1:8548/stats || exit 1

CMD ["devil-storage-node"]
