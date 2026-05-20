# Installation Guide

## Requirements
- Node.js >= 18
- PM2 / VPS / Server
- WhatsApp Web API / Baileys

## Steps
1. Clone project
2. Copy `.env.example` to `.env`
3. Configure API & credentials
4. Install dependencies
   npm install
5. Run bot
   node index.js

## Production
Use PM2:
pm2 start index.js --name whatsapp-bot
