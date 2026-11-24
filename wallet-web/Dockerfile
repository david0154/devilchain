# DevilWallet — DevilChain web wallet (Next.js 14)
# Context: ./wallet-web   Build: docker build -t devilwallet ./wallet-web
# Developed by Nexuzy Lab (nexuzy.in) | Powered by Devil One (devilone.in)

FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json ./
RUN npm install --no-audit --no-fund

FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:20-alpine AS runner
RUN addgroup -S devil && adduser -S devil -G devil
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3003 \
    HOSTNAME=0.0.0.0
COPY --from=builder --chown=devil:devil /app/.next/standalone ./
COPY --from=builder --chown=devil:devil /app/.next/static ./.next/static
COPY --from=builder --chown=devil:devil /app/public ./public
USER devil
EXPOSE 3003
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3003/ >/dev/null || exit 1
CMD ["node", "server.js"]
