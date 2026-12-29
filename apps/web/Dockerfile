# Development only. In production the built files are served by S3 and CloudFront.
FROM node:22-slim
WORKDIR /repo
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/site/package.json apps/site/
RUN npm ci --workspace @assistant/web --include-workspace-root
COPY packages/contracts packages/contracts
COPY apps/web apps/web
# Vite writes its cache here, so the non-root user must own it.
RUN mkdir -p node_modules/.vite apps/web/node_modules && chown -R node:node node_modules/.vite apps/web
WORKDIR /repo/apps/web
USER node
CMD ["../../node_modules/.bin/vite", "--host", "0.0.0.0"]
