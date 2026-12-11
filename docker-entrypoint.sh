#!/bin/sh
# Тұрақты диск root атынан қосылуы мүмкін: дерекқор папкасын node пайдаланушысына беріп,
# серверді артықшылықсыз node пайдаланушысы ретінде іске қосамыз.
set -e
DATA_DIR="$(dirname "${DB_PATH:-/app/data/pro-tandau.db}")"
mkdir -p "$DATA_DIR"
if [ "$(id -u)" = "0" ]; then
  chown -R node:node "$DATA_DIR"
  exec su-exec node "$@"
fi
exec "$@"
