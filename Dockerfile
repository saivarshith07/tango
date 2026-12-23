FROM node:24-slim AS manifests
WORKDIR /app
COPY package*.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/

FROM manifests AS build
RUN npm ci
COPY . .
RUN npm run build

FROM manifests
ENV NODE_ENV=production TANGO_DB=/data/tango.db
RUN npm ci --omit=dev --workspace @tango/server
COPY packages/shared packages/shared
COPY apps/server apps/server
COPY --from=build /app/apps/web/dist apps/web/dist
EXPOSE 8787
CMD ["node", "apps/server/src/index.ts"]
