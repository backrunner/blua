FROM node:24-bookworm-slim AS build
RUN npm install -g pnpm@12.3.4
WORKDIR /opt/blua
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/admin/package.json apps/admin/
COPY apps/api-worker/package.json apps/api-worker/
COPY apps/assets-worker/package.json apps/assets-worker/
COPY apps/jobs-worker/package.json apps/jobs-worker/
COPY apps/private/package.json apps/private/
COPY apps/docs/package.json apps/docs/
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
COPY packages/domain/package.json packages/domain/
COPY packages/embed/package.json packages/embed/
COPY packages/security/package.json packages/security/
COPY packages/services/package.json packages/services/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm private:build

FROM node:24-bookworm-slim
ENV NODE_ENV=production BLUA_TARGET=node PORT=8080 BLUA_DATA_DIR=/var/lib/blua
WORKDIR /opt/blua
COPY --from=build /opt/blua /opt/blua
RUN mkdir -p /var/lib/blua && chown node:node /var/lib/blua
USER node
EXPOSE 8080
CMD ["node","--import","tsx","apps/private/src/server.ts"]
