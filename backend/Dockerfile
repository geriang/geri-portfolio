# Stage 1: Build.
# Same Debian/glibc family as the runtime stage: better-sqlite3's native
# module is compiled against glibc here and loads there (one libc family
# across both stages; the old alpine/musl builder could not produce a
# binding the glibc runtime could open).
FROM node:22-bookworm AS builder
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build \
    && npm prune --omit=dev

# Stage 2: Runtime. One image, two roles: the API entry point
# (dist/index.js, the CMD below) and the importer entry point
# (dist/import/cli.js, invoked through the compose importer command),
# plus the versioned task-rules config baked in under /app/config.
FROM node:22-slim
WORKDIR /app
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node --from=builder /app/node_modules ./node_modules
COPY --chown=node:node --from=builder /app/dist ./dist
COPY --chown=node:node --from=builder /app/config ./config
# Seed the shared activity-data volume mount point: the first container to
# mount the named volume initializes it from this directory, so it must be
# owned by the non-root runtime user for the importer to write activity.db.
RUN mkdir -p /data && chown node:node /data
ENV NODE_ENV=production
EXPOSE 8080
USER node
CMD ["node", "dist/index.js"]
