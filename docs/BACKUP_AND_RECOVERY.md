# Digidoost MySQL Backup & Disaster Recovery Guide

## 1. Consistent Logical Backups (Zero Downtime InnoDB)

MySQL is the single source of truth for all user records, reminders, transactions, and immutable debt ledgers.

### Linux / Docker VPS
Run [`infrastructure/scripts/backup-mysql.sh`](../infrastructure/scripts/backup-mysql.sh):
```bash
MYSQL_HOST=127.0.0.1 MYSQL_PORT=3306 MYSQL_DATABASE=digidoost ./infrastructure/scripts/backup-mysql.sh
```
Or inside Docker Compose:
```bash
docker exec digidoost-mysql mysqldump -u root -p"$MYSQL_ROOT_PASSWORD" \
  --single-transaction --routines --triggers --default-character-set=utf8mb4 \
  digidoost | gzip -9 > backups/digidoost-$(date +%Y%m%d).sql.gz
```

### Windows Local Server
Run [`infrastructure/scripts/backup-mysql.ps1`](../infrastructure/scripts/backup-mysql.ps1):
```powershell
.\infrastructure\scripts\backup-mysql.ps1 -MysqlHost 127.0.0.1 -MysqlPort 3307 -Database digidoost
```

## 2. Restore Procedure

```bash
# Uncompress and restore to a target MySQL 8.0 database
gunzip -c backups/digidoost-20261218.sql.gz | mysql -h 127.0.0.1 -u root -p digidoost

# Reconcile any missed reminders after DB restore
docker compose exec backend node -e "import('./dist/workers/recovery.js').then(m => m.recoverPendingReminders())"
```

## 3. Scheduler Restart Recovery

If Redis or the server restarts unexpectedly:
1. All persistent reminders remain stored in MySQL `reminders` table (`status IN ('PENDING', 'SNOOZED')`).
2. On API boot (`server.ts`) and Worker boot (`runner.ts`), `recoverPendingReminders()` automatically scans due & upcoming MySQL reminders and re-enqueues missing BullMQ jobs or dispatches due reminders when Redis is unavailable.
3. `idempotency_keys` and per-execution BullMQ job keys prevent duplicate alert delivery across restarts.
