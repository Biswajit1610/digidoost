#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/srv/digidoost/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
CONTAINER_NAME="${MYSQL_CONTAINER:-digidoost-mysql}"
ENV_FILE="${ENV_FILE:-/srv/digidoost/.env}"

mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT_FILE="${BACKUP_DIR}/digidoost-${STAMP}.sql.gz"

# Read MySQL credentials from VPS .env when running inside Docker cron
MYSQL_DB="${MYSQL_DATABASE:-digidoost}"
MYSQL_ROOT_PW="${MYSQL_ROOT_PASSWORD:-}"
if [ -f "$ENV_FILE" ]; then
  # shellcheck disable=SC1090
  set -a; source "$ENV_FILE"; set +a
  MYSQL_DB="${MYSQL_DATABASE:-digidoost}"
  MYSQL_ROOT_PW="${MYSQL_ROOT_PASSWORD:-}"
fi

if command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
  echo "Dumping Docker MySQL (${CONTAINER_NAME}/${MYSQL_DB}) -> ${OUT_FILE}"
  if [ -n "$MYSQL_ROOT_PW" ]; then
    docker exec -e MYSQL_PWD="$MYSQL_ROOT_PW" "$CONTAINER_NAME" \
      mysqldump -u root --single-transaction --routines --triggers --default-character-set=utf8mb4 "$MYSQL_DB" \
      | gzip -9 > "$OUT_FILE"
  else
    docker exec "$CONTAINER_NAME" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -u root --single-transaction --routines --triggers --default-character-set=utf8mb4 "${MYSQL_DATABASE:-digidoost}"' \
      | gzip -9 > "$OUT_FILE"
  fi
else
  MYSQL_HOST="${MYSQL_HOST:-127.0.0.1}"
  MYSQL_PORT="${MYSQL_PORT:-3306}"
  MYSQL_USER="${MYSQL_USER:-root}"
  echo "Dumping MySQL (${MYSQL_HOST}:${MYSQL_PORT}/${MYSQL_DB}) -> ${OUT_FILE}"
  mysqldump \
    --host="$MYSQL_HOST" \
    --port="$MYSQL_PORT" \
    --user="$MYSQL_USER" \
    --single-transaction \
    --routines \
    --triggers \
    --default-character-set=utf8mb4 \
    "$MYSQL_DB" | gzip -9 > "$OUT_FILE"
fi

test -s "$OUT_FILE"
echo "Backup finished: ${OUT_FILE} ($(stat -c%s "$OUT_FILE") bytes)"

# Prune backups older than RETENTION_DAYS
find "$BACKUP_DIR" -type f -name 'digidoost-*.sql.gz' -mtime +"$RETENTION_DAYS" -delete
echo "Retention cleanup complete (kept last ${RETENTION_DAYS} days)."
