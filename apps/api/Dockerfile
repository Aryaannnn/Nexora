# Built from the repository root, because npm workspaces share one lock file.

FROM node:22-slim AS deps
WORKDIR /repo
# Copy only the package files first. Docker reuses this slow layer until they change.
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/site/package.json apps/site/
RUN npm ci --workspace @assistant/api --include-workspace-root

FROM deps AS dev
# The user of this container must own the folder, also on a new, empty volume.
RUN mkdir -p /data/documents && chown node:node /data/documents
COPY packages/contracts packages/contracts
COPY apps/api apps/api
WORKDIR /repo/apps/api
USER node
# Runs tsx directly, not through npm, so that Docker's stop signal reaches it.
CMD ["../../node_modules/.bin/tsx", "watch", "src/server.ts"]

FROM dev AS build
USER root
RUN npm run build

# The production image has compiled JavaScript and runtime packages, nothing else.
FROM node:22-slim AS prod
ENV NODE_ENV=production
# The user of this container must own the folder, also on a new, empty volume.
RUN mkdir -p /data/documents && chown node:node /data/documents
WORKDIR /repo
COPY package.json package-lock.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/site/package.json apps/site/
RUN npm ci --workspace @assistant/api --omit=dev && npm cache clean --force
COPY --from=build /repo/apps/api/dist apps/api/dist
WORKDIR /repo/apps/api
USER node
CMD ["node", "dist/server.js"]
