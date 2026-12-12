FROM oven/bun:1.3.14@sha256:e10577f0db68676a7024391c6e5cb4b879ebd17188ab750cf10024a6d700e5c4 AS base
WORKDIR /app
COPY package.json bun.lock ./

FROM base AS build
RUN bun install --frozen-lockfile
COPY tsconfig.json vite.config.ts ./
COPY client ./client
COPY server ./server
COPY shared ./shared
COPY data ./data
COPY tests ./tests
RUN bun run check

FROM base AS dependencies
RUN bun install --production --frozen-lockfile

FROM base AS runtime
USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends unzip ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o bun -g bun /app/.cache
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/shared ./shared
COPY --from=build /app/data ./data
ENV NODE_ENV=production MYTEC_MODE=access PORT=4173
USER bun
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["bun", "-e", "const r = await fetch('http://127.0.0.1:4173/_health'); process.exit(r.status === 204 ? 0 : 1)"]
CMD ["bun", "server/index.ts"]
