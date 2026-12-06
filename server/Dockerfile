FROM node:22-alpine

ENV NODE_ENV=production

WORKDIR /app

# Install production dependencies deterministically from lockfile
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Explicitly copy runtime source directories only (defense-in-depth with server/.dockerignore; never copies .env)
COPY --chown=node:node app.js server.js ./
COPY --chown=node:node api ./api
COPY --chown=node:node config ./config
COPY --chown=node:node controllers ./controllers
COPY --chown=node:node middleware ./middleware
COPY --chown=node:node models ./models
COPY --chown=node:node routes ./routes
COPY --chown=node:node seeders ./seeders
COPY --chown=node:node services ./services
COPY --chown=node:node utils ./utils

# Prepare writable upload directories owned by non-root `node` user
RUN mkdir -p /app/uploads/products /app/uploads/custom-orders \
    && chown -R node:node /app/uploads

USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
