# DevilChat — DevilChain wallet-to-wallet chat (Next.js 14)
# Context: ./chat   Build: docker build -t devilchat ./chat

FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json ./
RUN npm install --no-audit --no-fund

FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN mkdir -p public && npm run build

FROM node:20-alpine AS runner
RUN addgroup -S devil && adduser -S devil -G devil
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3002 \
    HOSTNAME=0.0.0.0
COPY --from=builder --chown=devil:devil /app/.next/standalone ./
COPY --from=builder --chown=devil:devil /app/.next/static ./.next/static
COPY --from=builder --chown=devil:devil /app/public ./public
USER devil
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3002/ >/dev/null || exit 1
CMD ["node", "server.js"]
