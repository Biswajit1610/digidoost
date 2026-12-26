# Digidoost VPS Deployment Guide (Docker + Nginx + SSL)

## 1. Prerequisites
- Ubuntu 22.04 / 24.04 VPS (minimum 2 vCPU, 4 GB RAM, 30 GB SSD)
- Docker Engine & Docker Compose v2 plugin
- Registered domain name (e.g., `digidoost.yourdomain.com`) pointed to your VPS IPv4

## 2. Configure Production Environment
On the VPS:
```bash
git clone <your-repo-url> /opt/digidoost
cd /opt/digidoost
cp .env.example .env
```

Generate cryptographically strong secrets:
```bash
node -e "const c=require('crypto'); console.log('JWT_ACCESS_SECRET='+c.randomBytes(48).toString('hex')); console.log('JWT_REFRESH_SECRET='+c.randomBytes(48).toString('hex')); console.log('ENCRYPTION_MASTER_KEY='+c.randomBytes(32).toString('hex'));"
```

Generate Web Push VAPID keys:
```bash
npx web-push generate-vapid-keys
```

Set `FRONTEND_URL=https://digidoost.yourdomain.com`, `API_BASE_URL=https://digidoost.yourdomain.com`, MySQL passwords, SMTP, and optional Meta WhatsApp Cloud API / Twilio credentials in `.env`.

## 3. Build & Start All 7 Services
```bash
docker compose build
docker compose up -d
docker compose ps
```

Check health:
```bash
curl -fsS http://127.0.0.1/api/v1/health
```

## 4. Enable HTTPS (Let's Encrypt / Certbot)
Install Certbot on the host or terminate TLS cleanly via Nginx:
```bash
sudo apt-get update && sudo apt-get install -y certbot python3-certbot-nginx
```
Configure TLS certificates inside `infrastructure/nginx/certs/` or point Nginx port `443` server block to `/etc/letsencrypt/live/digidoost.yourdomain.com/{fullchain,privkey}.pem` and reload:
```bash
docker compose restart nginx
```

Note: PWA features (Web Push notifications, Service Worker, Install prompt, Camera/Geolocation APIs on mobile Chrome/Safari) **require HTTPS** on non-localhost origins.
