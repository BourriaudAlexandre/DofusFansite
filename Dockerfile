# Grimoire Retro : site statique servi par nginx.
# L'image nginx:alpine est multi-architecture (arm64 pour le Raspberry Pi 5).
FROM nginx:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY site/ /usr/share/nginx/html/
HEALTHCHECK --interval=60s --timeout=5s CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
