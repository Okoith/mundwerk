FROM node:26.15.1-trixie-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund
COPY shared shared
COPY client client
COPY daten/zutaten.csv daten/
# Only for display. After the installation, so that a new commit does not repeat it.
ARG MUNDWERK_COMMIT=""
RUN MUNDWERK_COMMIT="$MUNDWERK_COMMIT" npm run build

FROM node:26.15.1-trixie-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:26.15.1-trixie-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001 DATA_DIR=/data
WORKDIR /app
COPY package.json ./
COPY --from=dependencies /app/node_modules node_modules
COPY shared shared
COPY server server
# Hints for the speech recognition and for Claude.
COPY daten daten
COPY --from=build /app/client/dist client/dist
# The image brings this user along, it is called "node".
USER 1000:1000
EXPOSE 3001
CMD ["node", "server/src/index.ts"]
