#!/usr/bin/env bash
# LinkGate — One-Command Ubuntu VPS Setup Script
# Installs Node.js 22, PM2, opens TCP 80/3000 + UDP 1812/1813, and starts LinkGate 24/7.

set -e

echo "==> Installing Node.js 22 & PM2..."
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs ufw
sudo npm install -g pm2

echo "==> Installing app dependencies..."
npm install --omit=dev

echo "==> Opening firewall ports (HTTP 80, Portal 3000, RADIUS UDP 1812/1813)..."
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 3000/tcp
sudo ufw allow 1812/udp
sudo ufw allow 1813/udp
sudo ufw --force enable

echo "==> Starting LinkGate with PM2 on Port 80..."
sudo PORT=80 pm2 start server/index.js --name linkgate
sudo pm2 save
sudo pm2 startup

PUBLIC_IP=$(curl -s ifconfig.me || echo "YOUR-VPS-IP")
echo ""
echo "============================================"
echo "LinkGate is live 24/7!"
echo "Captive Portal : http://${PUBLIC_IP}/portal"
echo "Admin Console  : http://${PUBLIC_IP}/admin"
echo "RADIUS Server  : ${PUBLIC_IP} (UDP 1812/1813)"
echo "Default Admin  : admin / admin1234"
echo "============================================"
