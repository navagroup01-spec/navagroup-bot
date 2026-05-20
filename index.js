/**
 * ============================================================================
 * CONFIDENTIAL & PROPRIETARY SOFTWARE
 * ============================================================================
 * This file forms part of a commercial software system engineered for
 * professional and operational use.
 *
 * Lead Developer:
 * Dani Joest, S.M.T., C.P.M.
 * WhatsApp : 0823 2066 7363
 * Email    : dani.joest.id@gmail.com
 * Website  : danijoest.vercel.app
 *
 * Corporate Entity:
 * PT INOVIXA TECHNOLOGIES SOLUTION
 * AHU  : AHU-038360.AH.01.30.Tahun 2025
 * NIB  : 2809250003254
 * NPWP : 10.000.000.0-516.7828
 *
 * Official Contact:
 * Website  : inovixa.web.id
 * WhatsApp : 0851 2297 7536
 * Email    : hello@inovixa.web.id
 *
 * Related Integrated Product:
 * Flowix Technology
 * Website  : flowix.web.id
 * Docs     : flowix.web.id/docs
 *
 * Copyright (c) 2025–2026.
 * All rights reserved.
 *
 * This software and its source code are protected by applicable intellectual
 * property laws. No part of this file may be copied, reproduced, modified,
 * distributed, published, licensed, sold, or disclosed without explicit
 * written authorization from the rightful owner.
 * ============================================================================
 */

import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { promises as fs, existsSync } from 'fs';

import express from 'express';
import QRCode from 'qrcode';
import qrcodeTerminal from 'qrcode-terminal';
import { Client as ZaileysClient } from 'zaileys';

import config, { logStyle, logConfig, MODE, AUTH_TYPE, PHONE_NUMBER } from './config.js';
import { handleMessage } from './handler.js'; // 📥 INJEKSI HANDLER EXTERNAL

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ═══════════════════════════════════════════════════════════
// 🧠 RUNTIME STATE (Web Mode Only)
// ═══════════════════════════════════════════════════════════

let waClient = null;
let currentQR = null;
let currentPairingCode = null;
let lastDisplayedPairingCode = null;
let isInitializing = false;
let connectionStatus = 'disconnected';
let lastError = null;
let bootTime = Date.now();
let pairingRetryInterval = null;
let pairingBootstrapTimeout = null;

function normalizePairingCode(raw) {
  if (!raw) return null;

  const clean = String(raw)
    .replace(/[-\s]/g, '')
    .toUpperCase()
    .trim();

  if (!clean) return null;

  const parts = clean.match(/.{1,4}/g);
  if (!parts?.length) return null;

  return parts.join('-');
}

function setPairingCode(rawCode, source = 'unknown') {
  const formatted = normalizePairingCode(rawCode);
  if (!formatted) return null;

  currentPairingCode = formatted;
  currentQR = null;

  if (config.env.isWeb) {
    // WEB MODE: hanya log info, TIDAK print ke terminal
    logStyle.info(`🔢 Pairing code ready → /api/pairing (${source}): ${formatted}`);
  } else {
    // CLI MODE: tampilkan dengan format strip yang cantik
    showCliPairingCode(formatted);
  }

  return formatted;
}

function clearPairingTimers() {
  if (pairingBootstrapTimeout) {
    clearTimeout(pairingBootstrapTimeout);
    pairingBootstrapTimeout = null;
  }

  if (pairingRetryInterval) {
    clearInterval(pairingRetryInterval);
    pairingRetryInterval = null;
  }
}

// ═══════════════════════════════════════════════════════════
// 🕵️ TERMINAL OUTPUT MANAGER - SILENT WEB MODE & EXTRACTOR
// ═══════════════════════════════════════════════════════════

/**
 * FIX UTAMA:
 * Zaileys tidak expose event 'qr' atau 'connection.update' ke user.
 * Zaileys/Baileys memanggil qrcode-terminal.generate(rawQrString) secara internal.
 * 
 * Strategi:
 * 1. Patch qrcode-terminal.generate SEBELUM Zaileys diinisialisasi
 *    → Ini intercept raw QR string langsung dari sumbernya
 * 2. Set printQRInTerminal: true SELALU (supaya Zaileys mau generate QR)
 *    tapi blokir ASCII art dari tampil di terminal saat mode WEB
 * 3. Intercept stdout untuk capture pairing code dari output Zaileys
 */

function showCliPairingCode(code) {
  const formatted = normalizePairingCode(code);
  if (!formatted) return;
  if (lastDisplayedPairingCode === formatted) return;

  lastDisplayedPairingCode = formatted;

  const c = logStyle.colors;
  const ts = `${c.gray}${logStyle.timestamp()}${c.reset}`;

  console.log('');
  console.log(
    `${ts} ${logStyle.prefix('🔑', 'green')} ` +
    `${c.bold}${c.green}PAIRING CODE:${c.reset} ` +
    `${c.white}${c.bold}${formatted}${c.reset}`
  );
  console.log(
    `${ts} ${logStyle.prefix('ℹ', 'cyan')} ` +
    `${c.dim}WhatsApp → Linked Devices → Link with Phone Number${c.reset}`
  );
  console.log('');
}

function setupQRCapture() {
  const originalGenerate = qrcodeTerminal.generate.bind(qrcodeTerminal);
  const originalStdoutWrite = process.stdout.write.bind(process.stdout);
  const originalStderrWrite = process.stderr.write.bind(process.stderr);

  let isRenderingCliPairing = false;

  const normalizePairing = (raw) => normalizePairingCode(raw);

  const extractExplicitPairingCode = (text) => {
    if (!text) return null;

    const cleanText = String(text)
      .replace(/\x1b\[[0-9;]*m/g, '')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();

    const match = cleanText.match(
      /\b(?:PAIRING CODE|PAIR CODE|YOUR PAIRING CODE)\s*[:=-]?\s*([A-Z0-9]{4}[-\s]?[A-Z0-9]{4})\b/i
    );

    if (!match?.[1]) return null;
    return normalizePairing(match[1]);
  };

  const renderCliPairing = (formattedCode) => {
    const formatted = normalizePairingCode(formattedCode);
    if (!formatted) return;
    if (lastDisplayedPairingCode === formatted) return;

    lastDisplayedPairingCode = formatted;
    currentPairingCode = formatted;
    currentQR = null;

    const c = logStyle.colors;
    const ts = `${c.gray}${logStyle.timestamp()}${c.reset}`;
    const line1 =
      `${ts} ${logStyle.prefix('🔑', 'green')} ` +
      `${c.bold}${c.green}PAIRING CODE:${c.reset} ` +
      `${c.white}${c.bold}${formatted}${c.reset}\n`;
    const line2 =
      `${ts} ${logStyle.prefix('ℹ', 'cyan')} ` +
      `${c.dim}WhatsApp → Linked Devices → Link with Phone Number${c.reset}\n`;

    isRenderingCliPairing = true;
    try {
      originalStdoutWrite('\n');
      originalStdoutWrite(line1);
      originalStdoutWrite(line2);
      originalStdoutWrite('\n');
    } finally {
      isRenderingCliPairing = false;
    }
  };

  // QR capture tetap
  qrcodeTerminal.generate = (text, opts, callback) => {
    if (text && typeof text === 'string' && text.length > 10) {
      currentQR = text;

      if (config.client.authType !== 'pairing') {
        currentPairingCode = null;
      }

      lastDisplayedPairingCode = null;
      logStyle.info(`📱 QR captured (${text.length} chars)`);
    }

    // WEB: jangan tampilkan QR ascii di terminal
    if (config.env.isWeb) {
      if (typeof opts === 'function') opts();
      else if (typeof callback === 'function') callback();
      return;
    }

    return originalGenerate(text, opts, callback);
  };

  const interceptOutput = (chunk) => {
    if (!chunk) return { block: false };
    const text = chunk.toString();

    if (isRenderingCliPairing) {
      return { block: false };
    }

    // WEB: blok QR ascii
    if (
      config.env.isWeb &&
      (text.includes('▄') || text.includes('█') || text.includes('▀') || text.includes('■'))
    ) {
      return { block: true };
    }

    const formatted = extractExplicitPairingCode(text);
    if (formatted) {
      if (config.env.isWeb) {
        setPairingCode(formatted, 'stdout/stderr');
      } else {
        renderCliPairing(formatted);
      }

      return { block: true };
    }

    return { block: false };
  };

  process.stdout.write = (chunk, encoding, cb) => {
    const { block } = interceptOutput(chunk);
    if (block) {
      if (typeof encoding === 'function') encoding();
      else if (typeof cb === 'function') cb();
      return true;
    }
    return originalStdoutWrite(chunk, encoding, cb);
  };

  process.stderr.write = (chunk, encoding, cb) => {
    const { block } = interceptOutput(chunk);
    if (block) {
      if (typeof encoding === 'function') encoding();
      else if (typeof cb === 'function') cb();
      return true;
    }
    return originalStderrWrite(chunk, encoding, cb);
  };

  // WEB only: intercept console.* untuk pairing raw / QR ascii
  if (!config.env.isWeb) return;

  const origLog = console.log.bind(console);
  const origInfo = console.info.bind(console);
  const origWarn = console.warn.bind(console);

  const interceptConsole = (args) => {
    const text = args.map(a =>
      typeof a === 'object' ? JSON.stringify(a) : String(a)
    ).join(' ');

    if (
      text.includes('▄') || text.includes('█') ||
      text.includes('▀') || text.includes('■')
    ) {
      return true;
    }

    const formatted = extractExplicitPairingCode(text);
    if (formatted) {
      setPairingCode(formatted, 'console');
      return true;
    }

    return false;
  };

  console.log = (...args) => {
    if (!interceptConsole(args)) origLog(...args);
  };

  console.info = (...args) => {
    if (!interceptConsole(args)) origInfo(...args);
  };

  console.warn = (...args) => {
    if (!interceptConsole(args)) origWarn(...args);
  };
}

// Panggil SEBELUM Zaileys diinisialisasi
setupQRCapture();

// ═══════════════════════════════════════════════════════════
// 🔧 SESSION MANAGER - Safe & Zaileys-Compatible
// ═══════════════════════════════════════════════════════════

const SessionManager = {
  // Zaileys session path = .session/{sessionName}/
  // Zaileys manage SEMUA subfolder di dalamnya (auth/, dsb)
  // Kita TIDAK boleh touch subfolder auth/ secara manual
  getPath: () => join(config.paths.sessions, config.client.sessionName),

  async exists() {
    try {
      await fs.access(SessionManager.getPath());
      return true;
    } catch {
      return false;
    }
  },

  async getSize() {
    if (!(await this.exists())) return 0;
    try {
      const files = await fs.readdir(SessionManager.getPath());
      return files.length;
    } catch {
      return 0;
    }
  },

  async delete() {
    const path = SessionManager.getPath();
    if (await this.exists()) {
      await fs.rm(path, { recursive: true, force: true });
      logStyle.success(`🗑️  Session deleted: ${path}`);
      return true;
    }
    logStyle.warn('No session found to delete');
    return false;
  },

  async reset() {
    logStyle.info('🔄 Resetting session data...');
    if (waClient && typeof waClient.logout === 'function') {
      try {
        await waClient.logout();
        logStyle.debug('Client logged out before reset');
      } catch (e) {
        logStyle.debug(`Logout skipped: ${e.message}`);
      }
    }
    const deleted = await this.delete();

    // ✅ Setelah delete, hanya buat parent .session/ saja
    // Jangan buat subfolder — Zaileys yang akan buat saat init
    await fs.mkdir(config.paths.sessions, { recursive: true });

    return deleted;
  },

  async backup() {
    if (!(await this.exists())) return null;
    const backupPath = join(config.paths.temp, `backup_${Date.now()}`);
    await fs.mkdir(config.paths.temp, { recursive: true });
    await fs.cp(SessionManager.getPath(), backupPath, { recursive: true });
    logStyle.success(`💾 Session backed up to: ${backupPath}`);
    return backupPath;
  }
};

// ═══════════════════════════════════════════════════════════
// 📡 ZAILEYS CLIENT INITIALIZATION
// ═══════════════════════════════════════════════════════════
async function initClient() {
  if (isInitializing) {
    logStyle.warn('Init client skipped: initialization already in progress');
    return waClient;
  }

  isInitializing = true;

  try {
    logStyle.box('📡 Initializing Zaileys Client', [
      `Auth Type : ${config.client.authType.toUpperCase()}`,
      `Session   : ${config.client.sessionName}`,
      `Mode      : ${config.env.mode}`,
    ]);

    clearPairingTimers();
    currentQR = null;
    currentPairingCode = null;
    lastDisplayedPairingCode = null;
    connectionStatus = 'connecting';

    // Pastikan parent session ada
    await fs.mkdir(config.paths.sessions, { recursive: true });

    const clientOpts = {
      session: config.client.sessionName,
      authType: config.client.authType,
      printQRInTerminal: true,
      showLogs: config.client.showLogs,
      fancyLogs: config.client.fancyLogs,
      logLevel: config.client.logLevel,
      browser: Array.isArray(config.client.browserConfig)
        ? config.client.browserConfig
        : ['Ubuntu', 'Chrome', '20.0.04'],
      ignoreMe: config.client.ignoreMe,
      ignoreBroadcast: config.client.ignoreBroadcast,
      ignoreGroup: config.client.ignoreGroup,
      syncFullHistory: config.client.syncFullHistory,
      showSpinner: config.client.showSpinner,
      autoRead: config.client.autoRead,
      autoOnline: config.client.autoOnline,
      autoPresence: config.client.autoPresence,
      autoMentions: config.client.autoMentions,
      autoRejectCall: config.client.autoRejectCall,
      autoTyping: config.client.autoTyping,
      autoRecording: config.client.autoRecording,
      deleteSessionOnLogout: config.client.deleteSessionOnLogout,
      pluginsDir: config.client.plugins.enabled ? config.client.plugins.dir : undefined,
      pluginsHmr: config.client.plugins.hmr,
      limiter: config.client.limiter.enabled ? config.client.limiter : undefined,
      sticker: config.client.sticker,
      media: config.client.media,
      ...(config.client.authType === 'pairing' && config.client.phoneNumber
        ? { phoneNumber: config.client.phoneNumber }
        : {})
    };

    const cleanOpts = Object.fromEntries(
      Object.entries(clientOpts).filter(([_, v]) => v !== undefined)
    );

    logStyle.debug(`Client options: ${Object.keys(cleanOpts).length} keys`);

    // Optional cleanup ringan client lama
    if (waClient) {
      try {
        waClient.removeAllListeners?.();
      } catch (e) {
        logStyle.debug(`Old client cleanup skipped: ${e.message}`);
      }
    }

    try {
      waClient = new ZaileysClient(cleanOpts);
      logStyle.success('✓ Client instance created');
    } catch (err) {
      logStyle.error(`Failed to create client: ${err.message}`);
      logStyle.warn('🔄 Attempting session reset and retry...');
      await SessionManager.reset();
      setTimeout(() => initClient(), 3000);
      return null;
    }

    // ═══════════════════════════════════════════════════════════
    // 🔑 PAIRING CODE FORCE REQUEST - WEB MODE FIX
    // ═══════════════════════════════════════════════════════════
    if (config.client.authType === 'pairing' && config.env.isWeb) {
      // Bootstrap: request langsung setelah client dibuat
      pairingBootstrapTimeout = setTimeout(async () => {
        try {
          if (!currentPairingCode && waClient?.requestPairingCode) {
            logStyle.info('🔢 Requesting pairing code (bootstrap)...');
            
            const code = await waClient.requestPairingCode(config.client.phoneNumber);
            const formatted = setPairingCode(code, 'bootstrap');

            if (formatted) {
              logStyle.success(`✅ Pairing code ready: ${formatted}`);
            }
          }
        } catch (err) {
          logStyle.error(`Bootstrap pairing failed: ${err.message}`);
        }
      }, 3000); // 3 detik setelah client dibuat

      // Retry loop: request ulang setiap 8 detik jika belum ada code atau belum connect
      pairingRetryInterval = setInterval(async () => {
        if (
          connectionStatus === 'connected' ||
          currentPairingCode ||
          !waClient?.requestPairingCode
        ) {
          return;
        }

        try {
          logStyle.debug('🔁 Retrying pairing code request...');
          const code = await waClient.requestPairingCode(config.client.phoneNumber);
          const formatted = setPairingCode(code, 'retry');

          if (formatted) {
            logStyle.info(`🔄 Pairing refreshed: ${formatted}`);
          }
        } catch (err) {
          logStyle.debug(`Pairing retry skipped: ${err.message}`);
        }
      }, 8000);
    }

    // ───────────────────────────────────────────────────────
    // 📨 MESSAGE EVENT HANDLER
    // ───────────────────────────────────────────────────────
    waClient.on('messages', async (ctx) => {
      try {
        const rawMessage =
          ctx.message?.conversation ||
          ctx.message?.extendedTextMessage?.text ||
          ctx.message?.imageMessage?.caption ||
          ctx.text ||
          ctx.body ||
          '';

        const msgText = rawMessage.trim();
        if (!msgText) return;

        const sender = ctx.senderName || ctx.senderId?.split('@')[0] || 'Unknown';
        const preview = msgText.length > 60 ? msgText.slice(0, 60) + '...' : msgText;

        logStyle.info(`💬 [${ctx.roomType || 'private'}] ${sender}: ${preview}`);

        await handleMessage({
          ctx,
          msgText,
          sender,
          waClient,
          config,
          logStyle,
          formatUptime,
          SessionManager,
          initClient,
          testSendText,
          testSendImage
        });
      } catch (err) {
        logStyle.error(`Message handler error: ${err.message}`);
      }
    });

    // ───────────────────────────────────────────────────────
    // 🔗 CONNECTION EVENT HANDLER
    // ───────────────────────────────────────────────────────
    waClient.on('connection.update', async (update) => {
      try {
        const { connection, qr, pairingCode, lastDisconnect, isOnline } = update;

        if (qr) {
          currentQR = qr;

          if (config.client.authType !== 'pairing') {
            currentPairingCode = null;
          }

          lastDisplayedPairingCode = null;

          if (config.env.isWeb) {
            logStyle.info('📱 QR Code ready → /api/qr');
          } else {
            logStyle.info('📱 QR Code ready - scan via terminal');
          }
        }

        if (pairingCode) {
          const formatted = setPairingCode(pairingCode, 'connection.update');

          // CLI mode sudah dihandle di setPairingCode()
          // Tidak perlu panggil showCliPairingCode lagi di sini
        }

        if (connection) {
          connectionStatus = connection;

          switch (connection) {
            case 'connecting':
              logStyle.info('🔄 Connecting to WhatsApp servers...');
              break;

            case 'open':
              clearPairingTimers();
              connectionStatus = 'connected';
              currentQR = null;
              currentPairingCode = null;

              logStyle.box('✅ WHATSAPP CONNECTED!', [
                `User    : ${waClient.user?.name || 'Unknown'}`,
                `Number  : +${waClient.user?.id?.split('@')[0] || 'N/A'}`,
                `Session : ${config.client.sessionName}`,
              ]);

              if (!(await SessionManager.exists())) {
                setTimeout(runAutoTests, 5000);
              }
              break;

            case 'close': {
              connectionStatus = 'disconnected';
              clearPairingTimers();

              const code = lastDisconnect?.error?.output?.statusCode;
              const reason = lastDisconnect?.error?.message || 'Unknown';

              logStyle.error(`❌ Connection closed | Code: ${code}`);
              logStyle.debug(`Reason: ${reason}`);

              lastError = {
                code,
                reason,
                timestamp: Date.now()
              };

              const criticalCodes = [401, 403, 405, 410];

              if (criticalCodes.includes(code) && config.client.deleteSessionOnLogout) {
                logStyle.warn('🔄 Session invalid. Clearing and restarting...');
                await SessionManager.reset();
                setTimeout(() => initClient(), 3000);
              } else {
                logStyle.warn('🔄 Disconnected. Reconnecting in 3s...');
                setTimeout(() => initClient(), 3000);
              }
              break;
            }
          }
        }

        if (isOnline !== undefined) {
          logStyle.debug(`🟢 Online status: ${isOnline ? 'active' : 'idle'}`);
        }
      } catch (err) {
        logStyle.error(`connection.update handler error: ${err.message}`);
      }
    });

    // ───────────────────────────────────────────────────────
    // ⚠️ ERROR EVENT HANDLER
    // ───────────────────────────────────────────────────────
    waClient.on('error', (err) => {
      logStyle.error(`💥 Client error: ${err.message}`);

      if (err.stack && config.dev.debug) {
        logStyle.debug(`Stack trace: ${err.stack.split('\n')[1]?.trim()}`);
      }

      lastError = {
        message: err.message,
        stack: config.dev.debug ? err.stack : undefined,
        timestamp: Date.now()
      };
    });

    waClient.on('creds.update', () => {
      logStyle.debug('🔐 Credentials updated');
    });

    logStyle.success('✅ Client event listeners attached');
    logStyle.info('⏳ Waiting for authentication...');

    return waClient;
  } finally {
    isInitializing = false;
  }
}

// ═══════════════════════════════════════════════════════════
// 🧪 TEST FUNCTIONS - Exported for plugins/testing
// ═══════════════════════════════════════════════════════════

export async function testSendText(roomId, repliedMsg = null) {
  try {
    const result = await waClient.send(roomId, {
      text: 
        `✅ *Test Successful*\n\n` +
        `📝 *Plain Text Message*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `Bot: \`${config.client.sessionName}\`\n` +
        `Time: \`${new Date().toLocaleString('id-ID')}\`\n` +
        `Mode: \`${config.env.mode}\`\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `_This is an automated test message._`,
      ...(repliedMsg && { replied: repliedMsg })
    });
    logStyle.success(`🧪 Text test sent | Message ID: ${result?.key?.id || 'N/A'}`);
    return result;
  } catch (err) {
    logStyle.error(`🧪 Text test failed: ${err.message}`);
    throw err;
  }
}

export async function testSendImage(roomId, repliedMsg = null) {
  try {
    const imageUrl = 'https://picsum.photos/seed/zaileys-bot/600/400.jpg';
    
    const result = await waClient.send(roomId, {
      image: imageUrl,
      caption: 
        `🖼️ *Image Test Successful*\n\n` +
        `📸 *Image with Caption*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `Source: \`picsum.photos\`\n` +
        `Bot: \`${config.client.sessionName}\`\n` +
        `Time: \`${new Date().toLocaleString('id-ID')}\`\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `_Powered by Zaileys v3.3.0_`,
      ...(repliedMsg && { replied: repliedMsg })
    });
    logStyle.success(`🧪 Image test sent | Message ID: ${result?.key?.id || 'N/A'}`);
    return result;
  } catch (err) {
    logStyle.error(`🧪 Image test failed: ${err.message}`);
    throw err;
  }
}

async function runAutoTests() {
  if (!config.dev.testMode) return;
  
  logStyle.info('🧪 Running automated test suite...');
  const testRoom = waClient.user?.id || null;
  
  if (testRoom) {
    try {
      await testSendText(testRoom);
      await new Promise(resolve => setTimeout(resolve, 2000));
      await testSendImage(testRoom);
      logStyle.success('🧪 All automated tests completed successfully');
    } catch (err) {
      logStyle.warn(`🧪 Automated tests interrupted: ${err.message}`);
    }
  }
}

// ═══════════════════════════════════════════════════════════
// 🌐 WEB SERVER (Express) - WEB MODE ONLY
// ═══════════════════════════════════════════════════════════

function startWebServer() {
  logStyle.box('🌐 Starting Express Web Server', [
    `Port: ${config.server.port}`,
    `Host: ${config.server.host}`,
    `Base URL: ${config.server.baseUrl || `http://localhost:${config.server.port}`}`
  ]);
  
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  
  app.use((req, res, next) => {
    logStyle.debug(`🌐 ${req.method} ${req.path}`);
    next();
  });
  
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    next();
  });
  
  app.get('/health', (req, res) => {
    res.json({
      status: 'ok',
      service: 'zaileys-whatsapp-bot',
      version: '3.0.0',
      mode: config.env.mode,
      connection: connectionStatus,
      session: config.client.sessionName,
      uptime: formatUptime(),
      timestamp: new Date().toISOString()
    });
  });
  
  app.get('/api/qr', async (req, res) => {
    if (!currentQR) {
      return res.status(404).json({ 
        error: 'QR not ready', 
        message: 'Wait for QR generation or check connection status',
        status: connectionStatus 
      });
    }
    
    if (req.query.format === 'png') {
      try {
        const buffer = await QRCode.toBuffer(currentQR, { 
          width: parseInt(req.query.size) || 400,
          margin: 2,
          color: { dark: '#000000', light: '#ffffff' }
        });
        res.set('Content-Type', 'image/png');
        res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.send(buffer);
      } catch (err) {
        logStyle.error(`QR render failed: ${err.message}`);
        res.status(500).json({ error: 'Failed to render QR image' });
      }
    } else {
      res.json({ 
        qr: currentQR, 
        timestamp: Date.now(),
        expires: Date.now() + config.web.qrRefreshInterval
      });
    }
  });
  
  // ═══════════════════════════════════════════════════════════
  // 🔑 /api/pairing - FIXED VERSION
  // ═══════════════════════════════════════════════════════════
  app.get('/api/pairing', (req, res) => {
    if (config.client.authType !== 'pairing') {
      return res.status(400).json({
        error: 'Pairing not enabled',
        message: 'Set AUTH_TYPE=pairing in .env'
      });
    }

    if (connectionStatus === 'connected') {
      return res.json({
        ready: false,
        connected: true,
        status: connectionStatus,
        message: 'Already connected'
      });
    }

    if (!currentPairingCode) {
      return res.json({
        ready: false,
        connected: false,
        status: connectionStatus,
        message: 'Generating pairing code...',
        hint: 'Refresh in 2-3 seconds'
      });
    }

    return res.json({
      ready: true,
      connected: false,
      status: connectionStatus,
      code: currentPairingCode,
      formatted: currentPairingCode,
      timestamp: Date.now(),
      phoneNumber: config.client.phoneNumber?.toString().replace(/(\d{3})\d+(\d{4})/, '$1***$2')
    });
  });
  
  app.get('/api/status', (req, res) => {
    res.json({
      connection: connectionStatus,
      authType: config.client.authType,
      phoneNumber: config.client.authType === 'pairing' 
        ? config.client.phoneNumber?.toString().replace(/(\d{3})\d+(\d{4})/, '$1***$2') 
        : null,
      session: {
        name: config.client.sessionName,
        path: SessionManager.getPath()
      },
      qr: { available: !!currentQR, timestamp: currentQR ? Date.now() : null },
      pairing: { 
        available: !!currentPairingCode, 
        code: currentPairingCode ? currentPairingCode.slice(0, 4) + '****' : null 
      },
      error: lastError,
      uptime: formatUptime(),
      memory: `${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)} MB`
    });
  });
  
  app.post('/api/regenerate', async (req, res) => {
    try {
      logStyle.info('🔄 Auth regeneration requested via API');
      
      currentQR = null;
      currentPairingCode = null;
      
      // Hard reset session agar sistem dipaksa minta QR baru
      await SessionManager.reset();
      
      setTimeout(() => {
        logStyle.info('🔄 Re-initializing client after regeneration...');
        initClient();
      }, 2000);
      
      res.json({ 
        success: true, 
        message: 'Authentication regeneration initiated. Session cleared.',
        nextStep: `Check /api/${config.client.authType === 'pairing' ? 'pairing' : 'qr'} in ~10 seconds`,
        timestamp: Date.now()
      });
    } catch (err) {
      logStyle.error(`Regenerate failed: ${err.message}`);
      res.status(500).json({ error: err.message, success: false });
    }
  });
  
  app.delete('/api/session', async (req, res) => {
    try {
      logStyle.warn('🗑️ Session deletion requested via API');
      
      const deleted = await SessionManager.reset();
      
      if (deleted) {
        setTimeout(() => {
          logStyle.info('🔄 Re-initializing client after session reset...');
          initClient();
        }, 1500);
      }
      
      res.json({ 
        success: true, 
        deleted, 
        message: deleted 
          ? 'Session deleted. Client reconnecting...' 
          : 'No active session found',
        timestamp: Date.now()
      });
    } catch (err) {
      logStyle.error(`Session delete failed: ${err.message}`);
      res.status(500).json({ error: err.message, success: false });
    }
  });
  
  app.get('/', (req, res) => {
    const isPairing = config.client.authType === 'pairing';
    const theme = config.web.ui.theme || 'dark';
    const phonePreview = config.client.phoneNumber ? config.client.phoneNumber.toString() : '';
    
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>🤖 Zaileys WhatsApp Bot - Authentication</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
      background: ${theme === 'dark' ? '#0f0f0f' : '#f5f5f5'};
      color: ${theme === 'dark' ? '#e0e0e0' : '#333'};
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    
    .container {
      max-width: 500px;
      width: 100%;
      background: ${theme === 'dark' ? '#1a1a1a' : '#fff'};
      border-radius: 16px;
      box-shadow: 0 8px 32px rgba(0, 0, 0, ${theme === 'dark' ? '0.4' : '0.1'});
      padding: 40px 30px;
      text-align: center;
    }
    
    .logo {
      font-size: 64px;
      margin-bottom: 10px;
      animation: pulse 2s infinite;
    }
    
    @keyframes pulse {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.05); }
    }
    
    h1 {
      font-size: 24px;
      margin-bottom: 8px;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
    }
    
    .subtitle {
      color: ${theme === 'dark' ? '#888' : '#666'};
      font-size: 14px;
      margin-bottom: 30px;
    }
    
    .status-badge {
      display: inline-block;
      padding: 6px 16px;
      border-radius: 20px;
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 24px;
    }
    
    .status-connecting {
      background: rgba(255, 193, 7, 0.15);
      color: #ffc107;
      border: 1px solid rgba(255, 193, 7, 0.3);
    }
    
    .status-connected {
      background: rgba(76, 175, 80, 0.15);
      color: #4caf50;
      border: 1px solid rgba(76, 175, 80, 0.3);
    }
    
    .status-disconnected {
      background: rgba(244, 67, 54, 0.15);
      color: #f44336;
      border: 1px solid rgba(244, 67, 54, 0.3);
    }
    
    .qr-container, .pairing-container {
      background: ${theme === 'dark' ? '#0f0f0f' : '#f9f9f9'};
      border-radius: 12px;
      padding: 24px;
      margin: 24px 0;
      border: 2px dashed ${theme === 'dark' ? '#333' : '#ddd'};
    }
    
    .qr-code {
      max-width: 280px;
      width: 100%;
      height: auto;
      border-radius: 8px;
      margin: 0 auto;
    }
    
    .pairing-code {
      font-size: 36px;
      font-weight: 700;
      letter-spacing: 8px;
      color: ${theme === 'dark' ? '#fff' : '#000'};
      font-family: 'Courier New', monospace;
      margin: 16px 0;
      padding: 16px;
      background: ${theme === 'dark' ? 'rgba(103, 126, 234, 0.1)' : 'rgba(103, 126, 234, 0.05)'};
      border-radius: 8px;
      border: 2px solid ${theme === 'dark' ? 'rgba(103, 126, 234, 0.3)' : 'rgba(103, 126, 234, 0.2)'};
    }
    
    .instructions {
      font-size: 14px;
      color: ${theme === 'dark' ? '#aaa' : '#555'};
      line-height: 1.6;
      margin-top: 16px;
    }
    
    .instructions ol {
      text-align: left;
      padding-left: 20px;
      margin-top: 12px;
    }
    
    .instructions li {
      margin: 8px 0;
    }
    
    .loading {
      display: inline-block;
      width: 60px;
      height: 60px;
      border: 4px solid ${theme === 'dark' ? '#333' : '#ddd'};
      border-top-color: #667eea;
      border-radius: 50%;
      animation: spin 1s linear infinite;
      margin: 20px auto;
    }
    
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    
    .error-message {
      background: rgba(244, 67, 54, 0.1);
      color: #f44336;
      padding: 12px;
      border-radius: 8px;
      font-size: 14px;
      margin: 16px 0;
      border: 1px solid rgba(244, 67, 54, 0.3);
    }
    
    button {
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      border: none;
      padding: 12px 32px;
      border-radius: 8px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      margin: 8px 4px;
      transition: transform 0.2s, box-shadow 0.2s;
    }
    
    button:hover {
      transform: translateY(-2px);
      box-shadow: 0 4px 12px rgba(103, 126, 234, 0.4);
    }
    
    button:active {
      transform: translateY(0);
    }
    
    .footer {
      margin-top: 32px;
      padding-top: 24px;
      border-top: 1px solid ${theme === 'dark' ? '#333' : '#eee'};
      font-size: 12px;
      color: ${theme === 'dark' ? '#666' : '#999'};
    }
    
    .phone-number {
      font-family: 'Courier New', monospace;
      color: ${theme === 'dark' ? '#888' : '#666'};
      font-size: 14px;
      margin-top: 8px;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="logo">🤖</div>
    <h1>Zaileys WhatsApp Bot</h1>
    <p class="subtitle">Production-Ready Multi-Platform Bot</p>
    
    <div class="status-badge" id="statusBadge">
      🔄 Checking connection...
    </div>
    
    <div id="authContainer">
      <div class="loading"></div>
      <p style="color: #888; font-size: 14px; margin-top: 16px;">
        Initializing authentication...
      </p>
    </div>
    
    <div class="footer">
      <p>Powered by Zaileys v3.3.0</p>
      <p>Mode: ${config.env.mode.toUpperCase()} | Auth: ${config.client.authType.toUpperCase()}</p>
      ${phonePreview ? `<p class="phone-number">📱 ${phonePreview}</p>` : ''}
    </div>
  </div>

  <script>
    let pollInterval;
    const authType = '${config.client.authType}';
    const isPairing = authType === 'pairing';

    async function checkAuth() {
      try {
        const endpoint = isPairing ? '/api/pairing' : '/api/qr';
        const res = await fetch(endpoint);
        const data = await res.json();

        // Update status badge
        const statusBadge = document.getElementById('statusBadge');
        const authContainer = document.getElementById('authContainer');

        if (data.connected) {
          statusBadge.className = 'status-badge status-connected';
          statusBadge.innerHTML = '✅ Connected';
          authContainer.innerHTML = \`
            <div style="padding: 40px 0;">
              <div style="font-size: 48px; margin-bottom: 16px;">✅</div>
              <h2 style="color: #4caf50; font-size: 20px; margin-bottom: 8px;">Successfully Connected!</h2>
              <p style="color: #888; font-size: 14px;">Your WhatsApp bot is now active and ready to receive messages.</p>
            </div>
          \`;
          if (pollInterval) clearInterval(pollInterval);
          return;
        }

        if (isPairing) {
          // Pairing mode
          if (data.ready && data.code) {
            statusBadge.className = 'status-badge status-connecting';
            statusBadge.innerHTML = '🔑 Pairing Ready';
            authContainer.innerHTML = \`
              <div class="pairing-container">
                <p style="font-size: 14px; color: #888; margin-bottom: 12px;">Enter this code in WhatsApp:</p>
                <div class="pairing-code">\${data.code}</div>
                <div class="instructions">
                  <p><strong>How to pair:</strong></p>
                  <ol>
                    <li>Open WhatsApp on your phone</li>
                    <li>Go to <strong>Settings → Linked Devices</strong></li>
                    <li>Tap <strong>Link a Device</strong></li>
                    <li>Choose <strong>Link with Phone Number</strong></li>
                    <li>Enter the code above: <strong>\${data.code}</strong></li>
                  </ol>
                </div>
              </div>
              <button onclick="regenerate()">🔄 Regenerate Code</button>
            \`;
          } else {
            statusBadge.className = 'status-badge status-connecting';
            statusBadge.innerHTML = '⏳ Generating...';
            authContainer.innerHTML = \`
              <div class="pairing-container">
                <div class="loading"></div>
                <p style="color: #888; font-size: 14px; margin-top: 16px;">
                  \${data.message || 'Generating pairing code...'}
                </p>
                <p style="color: #666; font-size: 12px; margin-top: 8px;">
                  Please wait 2-3 seconds...
                </p>
              </div>
            \`;
          }
        } else {
          // QR mode
          if (data.qr) {
            statusBadge.className = 'status-badge status-connecting';
            statusBadge.innerHTML = '📱 QR Ready';
            authContainer.innerHTML = \`
              <div class="qr-container">
                <img src="/api/qr?format=png&size=280" alt="QR Code" class="qr-code">
                <div class="instructions">
                  <p><strong>How to scan:</strong></p>
                  <ol>
                    <li>Open WhatsApp on your phone</li>
                    <li>Go to <strong>Settings → Linked Devices</strong></li>
                    <li>Tap <strong>Link a Device</strong></li>
                    <li>Scan this QR code</li>
                  </ol>
                </div>
              </div>
              <button onclick="regenerate()">🔄 Regenerate QR</button>
            \`;
          } else {
            statusBadge.className = 'status-badge status-disconnected';
            statusBadge.innerHTML = '⏳ Loading...';
            authContainer.innerHTML = \`
              <div class="loading"></div>
              <p style="color: #888; font-size: 14px; margin-top: 16px;">
                \${data.message || 'Waiting for QR code...'}
              </p>
            \`;
          }
        }

      } catch (err) {
        console.error('Auth check failed:', err);
        document.getElementById('authContainer').innerHTML = \`
          <div class="error-message">
            ⚠️ Connection error. Retrying...
          </div>
        \`;
      }
    }

    async function regenerate() {
      try {
        const res = await fetch('/api/regenerate', { method: 'POST' });
        const data = await res.json();
        
        if (data.success) {
          document.getElementById('authContainer').innerHTML = \`
            <div class="loading"></div>
            <p style="color: #888; font-size: 14px; margin-top: 16px;">
              Regenerating authentication...
            </p>
          \`;
          setTimeout(checkAuth, 3000);
        }
      } catch (err) {
        alert('Regeneration failed. Please try again.');
      }
    }

    // Initial check
    checkAuth();

    // Poll every 3 seconds
    pollInterval = setInterval(checkAuth, 3000);
  </script>
</body>
</html>`;
    
    res.send(html);
  });
  
  app.use((err, req, res, next) => {
    logStyle.error(`💥 Server error: ${err.message}`);
    res.status(500).json({ error: 'Internal server error', message: err.message });
  });
  
  app.use((req, res) => {
    res.status(404).json({ 
      error: 'Not found', 
      message: `Route ${req.method} ${req.path} not found`,
      availableEndpoints: ['/health', '/api/qr', '/api/pairing', '/api/status', '/api/regenerate', '/api/session']
    });
  });
  
  const server = app.listen(config.server.port, config.server.host, () => {
    logStyle.success(`🚀 Server running on ${config.server.host}:${config.server.port}`);
    logStyle.info(`📱 Access dashboard: http://${config.server.host}:${config.server.port}`);
    
    if (config.client.authType === 'pairing') {
      logStyle.info(`🔑 Pairing endpoint: http://${config.server.host}:${config.server.port}/api/pairing`);
    } else {
      logStyle.info(`📱 QR endpoint: http://${config.server.host}:${config.server.port}/api/qr`);
    }
  });
  
  process.on('SIGTERM', async () => {
    logStyle.warn('🛑 SIGTERM received. Shutting down gracefully...');
    server.close(async () => {
      logStyle.debug('HTTP server closed');
      if (waClient && typeof waClient.logout === 'function') {
        await waClient.logout();
        logStyle.debug('WhatsApp client logged out');
      }
      process.exit(0);
    });
  });
  
  process.on('SIGINT', async () => {
    logStyle.warn('🛑 SIGINT received. Shutting down...');
    server.close(async () => {
      if (waClient && typeof waClient.logout === 'function') {
        await waClient.logout();
      }
      process.exit(0);
    });
  });
  
  return server;
}

// ═══════════════════════════════════════════════════════════
// 💻 CLI MODE HANDLER
// ═══════════════════════════════════════════════════════════
function startCLIMode() {
  logStyle.box('💻 CLI Mode Activated', [
    '📱 QR/Pairing will appear in terminal',
    '🔧 Use Ctrl+C to stop the bot',
    '',
    'Waiting for authentication...'
  ]);
  
  process.on('SIGINT', async () => {
    console.log('\n');
    logStyle.warn('🛑 Shutdown signal received...');
    
    if (waClient && typeof waClient.logout === 'function') {
      logStyle.info('🔌 Logging out WhatsApp...');
      try { 
        await waClient.logout(); 
      } catch (e) { 
        logStyle.debug(e.message); 
      }
    }
    
    logStyle.success('👋 Bot stopped. Goodbye!');
    process.exit(0);
  });
}

// ═══════════════════════════════════════════════════════════
// 🔧 UTILITY FUNCTIONS
// ═══════════════════════════════════════════════════════════

function formatUptime() {
  const totalSec = Math.floor((Date.now() - bootTime) / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

// ═══════════════════════════════════════════════════════════
// 🔧 ENSURE DIRECTORIES — Minimal, Zaileys-Safe
// ═══════════════════════════════════════════════════════════

async function ensureDirectories() {
  /**
   * ✅ ATURAN PENTING — Baca dokumentasi Zaileys:
   *
   * Zaileys menerima opsi `session: 'nama'` dan dia sendiri
   * yang akan membuat struktur folder berikut:
   *   .session/
   *   └── nama_session/        ← Zaileys buat ini
   *       ├── auth/            ← Zaileys buat ini (JANGAN disentuh)
   *       │   └── creds        ← Zaileys write ini via nedb
   *       └── ...
   *
   * Kita HANYA boleh memastikan PARENT directory ada:
   *   - .session/              ← boleh kita buat
   *   - plugins/               ← boleh kita buat
   *   - .temp/                 ← boleh kita buat
   *   - logs/                  ← boleh kita buat
   *
   * JANGAN buat .session/{sessionName}/ atau subfolder auth/
   * karena akan conflict dengan Zaileys internal file management.
   */
  const safeDirs = [
    config.paths.sessions,  // .session/          — parent only
    config.paths.plugins,   // plugins/
    config.paths.temp,      // .temp/
    config.paths.logs,      // logs/
  ];

  for (const dir of safeDirs) {
    try {
      await fs.mkdir(dir, { recursive: true });
      logStyle.debug(`✓ Directory ready: ${dir}`);
    } catch (err) {
      // EEXIST bukan error — folder sudah ada, lanjut saja
      if (err.code !== 'EEXIST') {
        logStyle.warn(`⚠️  Failed to create ${dir}: ${err.message}`);
      }
    }
  }
}

// ═══════════════════════════════════════════════════════════
// 🛡️ GLOBAL ERROR SAFETY NET
// ═══════════════════════════════════════════════════════════

process.on('unhandledRejection', (reason, promise) => {
  const msg = reason?.message || String(reason);
  const code = reason?.code || '';

  // ── ENOENT: biasanya Zaileys/nedb race condition saat init ──
  // Ini TIDAK fatal — Zaileys akan retry write sendiri.
  // Jangan crash bot hanya karena ini.
  if (code === 'ENOENT' && msg.includes('.session')) {
    logStyle.debug(`⚡ Session write race (non-fatal): ${msg}`);
    return; // abaikan, biarkan Zaileys handle
  }

  // ── Log error lainnya tapi JANGAN exit ──────────────────────
  logStyle.error(`💥 Unhandled Rejection: ${msg}`);

  if (process.env.DEBUG === 'true' && reason?.stack) {
    logStyle.debug(`Stack:\n${reason.stack}`);
  }
});

process.on('uncaughtException', (err) => {
  const msg = err?.message || String(err);
  const code = err?.code || '';

  // Session race condition dari nedb — non-fatal
  if (code === 'ENOENT' && msg.includes('.session')) {
    logStyle.debug(`⚡ Session write race (uncaught, non-fatal): ${msg}`);
    return;
  }

  logStyle.error(`💥 Uncaught Exception: ${msg}`);

  if (process.env.DEBUG === 'true' && err?.stack) {
    logStyle.debug(`Stack:\n${err.stack}`);
  }

  // Hanya exit untuk error yang benar-benar tidak bisa di-recover
  // Jangan exit untuk error Zaileys internal
  if (!msg.includes('zaileys') && !msg.includes('baileys') && !msg.includes('.session')) {
    process.exit(1);
  }
});

// ═══════════════════════════════════════════════════════════
// 🚀 MAIN ENTRY POINT
// ═══════════════════════════════════════════════════════════

async function main() {
  const c = logStyle.colors;

  // ── Responsive Banner ────────────────────────────────────
  const termWidth = process.stdout.columns
    ? Math.min(Math.max(process.stdout.columns - 2, 50), 80)
    : 60;

  const banner = [
    `${c.cyan}${c.bold}${'╔' + '═'.repeat(termWidth - 2) + '╗'}${c.reset}`,
    `${c.cyan}║${c.reset}${centerText('🤖  ZAILEYS WHATSAPP BOT  v1.0.0', termWidth - 2, c)}${c.cyan}║${c.reset}`,
    `${c.cyan}║${c.reset}${centerText('Production-Ready  •  Multi-Platform', termWidth - 2, c)}${c.cyan}║${c.reset}`,
    `${c.cyan}║${c.reset}${centerText('Termux  •  VPS  •  Docker  •  Cpanel', termWidth - 2, c)}${c.cyan}║${c.reset}`,
    `${c.cyan}${c.bold}${'╚' + '═'.repeat(termWidth - 2) + '╝'}${c.reset}`,
  ];

  console.log('\n' + banner.join('\n') + '\n');

  await ensureDirectories();
  logConfig();

  try {
    await initClient();

    if (config.env.isWeb) {
      startWebServer();
    } else {
      startCLIMode();
    }

  } catch (err) {
    logStyle.box('🚨 FATAL ERROR', [err.message]);

    if (err.stack && config.dev.debug) {
      logStyle.debug(`Stack trace:\n${err.stack}`);
    }

    if (config.client.deleteSessionOnLogout) {
      logStyle.info('🔄 Attempting auto-recovery...');
      await SessionManager.reset();
      logStyle.warn('✅ Session reset. Please restart the bot manually.');
    }

    process.exit(1);
  }
}

// ── Helper: center text dalam lebar tertentu ─────────────────
function centerText(text, width, c = {}) {
  // Hapus ANSI dari text untuk hitung panjang asli
  const stripped = text.replace(/\x1b\[[0-9;]*m/g, '');
  const pad = Math.max(0, Math.floor((width - stripped.length) / 2));
  const padRight = Math.max(0, width - stripped.length - pad);
  return `${' '.repeat(pad)}${c.bold || ''}${c.white || ''}${text}${c.reset || ''}${' '.repeat(padRight)}`;
}

// ═══════════════════════════════════════════════════════════
// 🏁 START APPLICATION
// ═══════════════════════════════════════════════════════════

main();

// ═══════════════════════════════════════════════════════════
// 📦 EXPORTS
// ═══════════════════════════════════════════════════════════

export { waClient, SessionManager };
export { config, logStyle, formatUptime, MODE, AUTH_TYPE };

export default {
  config,
  getClient: () => waClient,
  getSessionManager: () => SessionManager,
  getStatus: () => ({
    connection: connectionStatus,
    uptime: formatUptime(),
    memory: process.memoryUsage(),
    lastError
  })
};

/**
 * -----------------------------------------------------------------------------
 * PERINGATAN HUKUM (LEGAL NOTICE - INDONESIA)
 * -----------------------------------------------------------------------------
 *
 * Seluruh source code, arsitektur sistem, alur bisnis, integrasi API,
 * serta dokumentasi dalam proyek ini merupakan karya cipta yang dilindungi
 * oleh Undang-Undang Republik Indonesia.
 *
 * Setiap tindakan tanpa izin yang meliputi namun tidak terbatas pada:
 * - Mengklaim kepemilikan atas sebagian atau seluruh sistem
 * - Menyalin, mendistribusikan, menjual kembali, atau mempublikasikan
 * - Memodifikasi dan/atau membuat turunan untuk tujuan komersial
 * - Menyebarluaskan source code ke pihak lain
 *
 * Merupakan pelanggaran hukum yang dapat dikenakan sanksi berdasarkan:
 *
 * 1. Undang-Undang No. 28 Tahun 2014 tentang Hak Cipta:
 *    - Pasal 9 ayat (1): Hak eksklusif pencipta
 *    - Pasal 113 ayat (3):
 *      Pelanggaran hak cipta untuk tujuan komersial dapat dikenakan
 *      pidana penjara paling lama 4 (empat) tahun dan/atau denda
 *      paling banyak Rp1.000.000.000 (satu miliar rupiah)
 *
 * 2. Undang-Undang No. 11 Tahun 2008 tentang ITE (jo. UU No. 19 Tahun 2016):
 *    - Pasal 32:
 *      Larangan memindahkan, mentransfer, atau menyebarluaskan
 *      informasi elektronik tanpa hak
 *    - Pasal 48 ayat (2):
 *      Ancaman pidana penjara paling lama 8 (delapan) tahun dan/atau
 *      denda paling banyak Rp2.000.000.000 (dua miliar rupiah)
 *
 * 3. Tanggung jawab perdata:
 *    Pemilik hak cipta berhak menuntut ganti rugi tanpa batas atas
 *    sesuai kerugian yang ditimbulkan.
 *
 * Setiap aktivitas ilegal akan ditindaklanjuti secara serius melalui
 * jalur hukum pidana dan/atau perdata tanpa pemberitahuan terlebih dahulu.
 *
 * Dengan menggunakan sistem ini, Anda dianggap telah memahami dan
 * menyetujui seluruh ketentuan hukum yang berlaku.
 *
 * -----------------------------------------------------------------------------
 */
