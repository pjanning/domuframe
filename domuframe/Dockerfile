# DomuFrame Home Assistant app image. Build context: this directory only.
# Base image pinned to an exact Node.js LTS release (ADR 0005); bump
# deliberately together with engines in package.json and the CHANGELOG.
# Digest = multi-arch index of node:24.13.0-alpine (verified 2026-12-01).
ARG NODE_IMAGE=node:24.13.0-alpine@sha256:cd6fb7efa6490f039f3471a189214d5f548c11df1ff9e5b181aa49e22c14383e

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
 && npm cache clean --force

FROM ${NODE_IMAGE}
ARG BUILD_ARCH=amd64
ARG BUILD_VERSION=0.10.0
ENV NODE_ENV=production
WORKDIR /app

# Package managers are not needed at runtime; removing them shrinks the
# image and the attack surface.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-* \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg

COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY public ./public
COPY locales ./locales
COPY examples ./examples

EXPOSE 8090 8099

LABEL io.hass.type="addon" \
      io.hass.name="DomuFrame" \
      io.hass.version="${BUILD_VERSION}" \
      io.hass.arch="${BUILD_ARCH}" \
      org.opencontainers.image.title="DomuFrame" \
      org.opencontainers.image.description="Lightweight household displays for Home Assistant" \
      org.opencontainers.image.version="${BUILD_VERSION}" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.source="https://github.com/pjanning/domuframe"

CMD ["node", "src/main.js"]
