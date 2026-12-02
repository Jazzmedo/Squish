# Stage 1: fetch the pinned codecs and font from npm, copy them into vendor/
FROM node:22-alpine AS vendor
WORKDIR /src
COPY package.json package-lock.json vendor.sh ./
RUN npm ci --no-audit --no-fund && sh vendor.sh

# Stage 2: plain nginx serving static files, running as a non-root user on port 8080
FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html app.js squish.js codec.worker.js theme.js sw.js manifest.webmanifest /usr/share/nginx/html/
COPY brand/*.svg brand/*.png /usr/share/nginx/html/brand/
COPY --from=vendor /src/vendor/ /usr/share/nginx/html/vendor/
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
