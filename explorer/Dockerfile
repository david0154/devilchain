# DevilScan Explorer — DevilChain block explorer (Next.js 14)
# Context: ./explorer   Build: docker build -t devilscan ./explorer
# Developed by Nexuzy Lab (nexuzy.in) | Powered by Devil One (devilone.in)

FROM node:20-alpine AS deps
WORKDIR /app
# No package-lock.json in the repo → npm install (not npm ci)
COPY package.json ./
RUN npm install --no-audit --no-fund

FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# next.config.js sets output: 'standalone'
RUN mkdir -p public && npm run build

FROM node:20-alpine AS runner
RUN addgroup -S devil && adduser -S devil -G devil
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
COPY --from=builder --chown=devil:devil /app/.next/standalone ./
COPY --from=builder --chown=devil:devil /app/.next/static ./.next/static
COPY --from=builder --chown=devil:devil /app/public ./public
USER devil
EXPOSE 3000
# busybox wget is present in alpine — no extra curl install needed
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/ >/dev/null || exit 1
CMD ["node", "server.js"]
