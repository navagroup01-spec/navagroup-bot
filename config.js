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

/**
 * ═══════════════════════════════════════════════════════════
 * 🎛️ CONFIGURATION MODULE - Zaileys WhatsApp Bot
 * ═══════════════════════════════════════════════════════════
 * ✅ Centralized config with environment fallbacks
 * ✅ Pairing mode properly configured & validated
 * ✅ Aesthetic console styling helpers included
 * ✅ Compatible: Termux • Cpanel • Pterodactyl • VPS • Docker
 */

import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { existsSync } from 'fs';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ─────────────────────────────────────────────────────────
// 🚀 INJEKSI ENV SEBELUM CONFIG DIEKSEKUSI
// ─────────────────────────────────────────────────────────
const envPath = join(__dirname, '.env');
if (existsSync(envPath)) {
  dotenv.config({ path: envPath });
}

// ═══════════════════════════════════════════════════════════
// 🔍 Environment Detection & Sanitization
// ═══════════════════════════════════════════════════════════

const toCleanString = (value, fallback = '') => {
  const text = String(value ?? '').trim();
  return text || fallback;
};

const toUpperString = (value, fallback = '') => toCleanString(value, fallback).toUpperCase();
const toLowerString = (value, fallback = '') => toCleanString(value, fallback).toLowerCase();

const parseBooleanEnv = (value, fallback = false) => {
  const normalized = toLowerString(value);
  if (!normalized) return fallback;

  if (['true', '1', 'yes', 'y', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'n', 'off'].includes(normalized)) return false;
  return fallback;
};

const parseIntegerEnv = (value, fallback, options = {}) => {
  const raw = String(value ?? '').trim();
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;

  const min = Number.isFinite(options.min) ? options.min : null;
  const max = Number.isFinite(options.max) ? options.max : null;

  if (min !== null && parsed < min) return min;
  if (max !== null && parsed > max) return max;
  return parsed;
};

const normalizePhoneDigits = (value) => String(value || '').replace(/\D+/g, '');

const parsePhoneNumberEnv = (value) => {
  const digits = normalizePhoneDigits(value);
  if (!digits) return undefined;
  if (digits.length < 10 || digits.length > 18) return undefined;
  return digits;
};

const parsePhoneList = (raw = '') =>
  String(raw || '')
    .split(',')
    .map((item) => normalizePhoneDigits(item))
    .filter((item, index, arr) => item && item.length >= 10 && item.length <= 18 && arr.indexOf(item) === index);

const parsePrefixEnv = (rawValue) => {
  const raw = String(rawValue ?? '').trim();
  if (!raw) return ['/'];

  try {
    if (raw.startsWith('[')) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const cleaned = parsed.map((item) => String(item ?? '').trim()).filter(Boolean);
        if (cleaned.length) return cleaned;
      }
    }
  } catch {
    // fallback ke comma-separated
  }

  const cleaned = raw.split(',').map((item) => item.trim()).filter(Boolean);
  return cleaned.length ? cleaned : ['/'];
};

const parseBrowserConfig = (rawValue) => {
  const fallback = ['Ubuntu', 'Chrome', '20.0.04'];
  const raw = String(rawValue ?? '').trim();
  if (!raw) return fallback;

  try {
    if (raw.startsWith('[')) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length >= 3) {
        return parsed.slice(0, 3).map((item) => String(item ?? '').trim() || 'Unknown');
      }
    }
  } catch {
    // fallback ke comma-separated
  }

  const parts = raw.split(',').map((item) => item.trim()).filter(Boolean);
  if (parts.length >= 3) return parts.slice(0, 3);
  return fallback;
};

const rawMode = toUpperString(process.env.MODE, 'CLI');
export const MODE = ['WEB', 'CLI'].includes(rawMode) ? rawMode : 'CLI';

const rawAuth = toLowerString(process.env.AUTH_TYPE, 'qr');
export const AUTH_TYPE = ['pairing', 'qr'].includes(rawAuth) ? rawAuth : 'qr';

export const PHONE_NUMBER = parsePhoneNumberEnv(process.env.PHONE_NUMBER);

if (AUTH_TYPE === 'pairing' && !PHONE_NUMBER) {
  console.warn('⚠️ [Config] AUTH_TYPE=pairing tetapi PHONE_NUMBER kosong atau tidak valid.');
  console.warn('   Gunakan format nomor: 6281234567890');
}

const COMMAND_PREFIX = parsePrefixEnv(process.env.BOT_PREFIX || '/');
const PREFIX_REQUIRED = toLowerString(process.env.PREFIX_MODE, 'on') === 'on';

const PROFIT_PERCENT = parseIntegerEnv(process.env.PROFIT_PERCENT, 2, { min: 0, max: 1000 });
const ADMIN_NUMBERS = parsePhoneList(process.env.ADMIN_NUMBERS || process.env.BOT_ADMIN_NUMBERS || '');
const BROWSER_CONFIG = parseBrowserConfig(process.env.BROWSER_CONFIG);

// ═══════════════════════════════════════════════════════════
// 🎨 TERMINAL DIMENSION HELPER
// ═══════════════════════════════════════════════════════════

/**
 * Ambil lebar terminal secara dinamis.
 * Fallback ke 60 karakter jika tidak bisa dideteksi
 * (misal: pipe, redirect, atau terminal HP sempit seperti Termux).
 *
 * Kenapa 60? Ini lebar minimum yang aman untuk:
 * - Termux default (biasanya 80+, tapi bisa lebih kecil)
 * - HP layar kecil dengan split terminal
 * - Pterodactyl / VPS console yang di-embed di browser
 *
 * MIN_WIDTH  = batas bawah agar box tidak kelihatan gepeng
 * MAX_WIDTH  = batas atas agar tidak terlalu lebar di monitor besar
 */
const getTerminalWidth = () => {
  const raw = process.stdout.columns || 0;
  const MIN_WIDTH = 50;
  const MAX_WIDTH = 80;
  if (raw <= 0) return 60;                         // tidak bisa dideteksi
  return Math.min(Math.max(raw - 2, MIN_WIDTH), MAX_WIDTH);
};

// ═══════════════════════════════════════════════════════════
// 🎨 AESTHETIC CONSOLE LOGGER — Modern & Responsive
// ═══════════════════════════════════════════════════════════

export const logStyle = {

  // ── Timestamp ──────────────────────────────────────────
  timestamp: () => {
    const now = new Date();
    return now.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  },

  // ── ANSI Color Palette ──────────────────────────────────
  colors: {
    reset:   '\x1b[0m',
    bold:    '\x1b[1m',
    dim:     '\x1b[2m',
    cyan:    '\x1b[36m',
    green:   '\x1b[32m',
    yellow:  '\x1b[33m',
    red:     '\x1b[31m',
    magenta: '\x1b[35m',
    blue:    '\x1b[34m',
    gray:    '\x1b[90m',
    white:   '\x1b[97m',

    // Background (dipakai untuk badge inline)
    bgGreen:   '\x1b[42m',
    bgYellow:  '\x1b[43m',
    bgRed:     '\x1b[41m',
    bgBlue:    '\x1b[44m',
    bgMagenta: '\x1b[45m',
    bgCyan:    '\x1b[46m',
  },

  // ── Strip ANSI untuk menghitung panjang string murni ───
  // (Dibutuhkan agar padding box tidak salah karena escape code
  //  ikut dihitung sebagai karakter oleh String.length biasa)
  stripAnsi: (str) => str.replace(/\x1b\[[0-9;]*m/g, ''),

  // ── Pad string dengan memperhatikan panjang ANSI-stripped ──
  padEnd: (str, length) => {
    const visible = logStyle.stripAnsi(str).length;
    const pad = Math.max(0, length - visible);
    return str + ' '.repeat(pad);
  },

  // ── Inline Label Prefix ─────────────────────────────────
  // Contoh output: [✓] / [ℹ] / [⚠] / [✗]
  prefix: (label, colorKey) => {
    const c = logStyle.colors;
    const color = c[colorKey] || c.cyan;
    return `${color}${c.bold}[${label}]${c.reset}`;
  },

  // ── Format Pairing Code dengan Strip Tengah ─────────────
  /**
   * PERUBAHAN UTAMA:
   * Pairing code sekarang diformat sebagai "XXXX-XXXX" dengan
   * visual yang eye-catching di terminal:
   *
   *   ╔══════════════════════════════╗
   *   ║  🔑 PAIRING CODE             ║
   *   ╠══════════════════════════════╣
   *   ║        ABCD ─── EFGH         ║
   *   ╚══════════════════════════════╝
   *
   * Strip tengah menggunakan ' ─── ' bukan hanya '-'
   * supaya jelas secara visual bahwa ini dua blok terpisah.
   */
  formatPairingCode: (rawCode) => {
    if (!rawCode) return '';
    const clean = rawCode.replace(/[-\s]/g, '').toUpperCase();
    const parts = clean.match(/.{1,4}/g) || [clean];
    // Gabungkan dengan separator yang lebih visual
    return parts.join(' ─── ');
  },

  // ── Responsive Box ──────────────────────────────────────
  /**
   * PERUBAHAN UTAMA:
   * Box sebelumnya menggunakan lebar statis dari panjang konten.
   * Ini menyebabkan box bisa terlalu sempit ATAU terlalu lebar
   * tergantung konten.
   *
   * Sekarang:
   * 1. Deteksi lebar terminal via getTerminalWidth()
   * 2. Konten yang lebih panjang dari inner width akan di-wrap
   *    (truncated dengan '…' di akhir)
   * 3. Separator line di dalam box menggunakan '─' (bukan '═')
   *    untuk membedakan level hierarki visual
   * 4. Title bar diberi warna accent (cyan bold)
   * 5. Selalu ada padding 1 char di kiri-kanan konten
   */
  box: (title, lines = []) => {
    const c = logStyle.colors;
    const termWidth = getTerminalWidth();

    // Inner width = lebar konten di dalam box (tanpa border karakter)
    // -4 karena: '║ ' (2 char) + ' ║' (2 char)
    const innerWidth = termWidth - 4;

    // Helper: truncate string jika melebihi inner width
    const truncate = (str) => {
      const visible = logStyle.stripAnsi(str);
      if (visible.length <= innerWidth) return str;
      return visible.slice(0, innerWidth - 1) + '…';
    };

    // Helper: render satu baris konten dengan padding kanan otomatis
    const renderLine = (str) => {
      const line = truncate(str);
      const visibleLen = logStyle.stripAnsi(line).length;
      const pad = Math.max(0, innerWidth - visibleLen);
      return `${c.cyan}║${c.reset} ${line}${' '.repeat(pad)} ${c.cyan}║${c.reset}`;
    };

    // Border components
    const topBorder    = `${c.cyan}${c.bold}╔${'═'.repeat(innerWidth + 2)}╗${c.reset}`;
    const bottomBorder = `${c.cyan}╚${'═'.repeat(innerWidth + 2)}╝${c.reset}`;
    const divider      = `${c.cyan}╠${'─'.repeat(innerWidth + 2)}╣${c.reset}`;

    // Title row — bold + accent color
    const titleStr = `${c.bold}${c.white}${title}${c.reset}`;
    const titleVisible = logStyle.stripAnsi(title).length;
    const titlePad = Math.max(0, innerWidth - titleVisible);
    const titleRow = `${c.cyan}║${c.reset} ${titleStr}${' '.repeat(titlePad)} ${c.cyan}║${c.reset}`;

    // Render semua
    console.log(topBorder);
    console.log(titleRow);

    // Jika ada lines, tampilkan divider lalu semua lines
    if (lines.length > 0) {
      console.log(divider);
      lines.forEach(line => {
        // Baris kosong → render sebagai garis divider ringan
        if (line === '') {
          const emptyLine = `${c.cyan}║${c.reset}${' '.repeat(innerWidth + 2)}${c.cyan}║${c.reset}`;
          console.log(emptyLine);
        } else if (line === '─'.repeat(line.length) && line.length > 3) {
          // Jika pengirim sengaja kirim separator string
          console.log(divider);
        } else {
          console.log(renderLine(line));
        }
      });
    }

    console.log(bottomBorder);
  },

  // ── Standard Log Levels ─────────────────────────────────
  success: (msg) => {
    const c = logStyle.colors;
    console.log(
      `${c.gray}${logStyle.timestamp()}${c.reset} ` +
      `${logStyle.prefix('✓', 'green')} ` +
      `${msg}`
    );
  },

  info: (msg) => {
    const c = logStyle.colors;
    console.log(
      `${c.gray}${logStyle.timestamp()}${c.reset} ` +
      `${logStyle.prefix('ℹ', 'cyan')} ` +
      `${msg}`
    );
  },

  warn: (msg) => {
    const c = logStyle.colors;
    console.log(
      `${c.gray}${logStyle.timestamp()}${c.reset} ` +
      `${logStyle.prefix('⚠', 'yellow')} ` +
      `${c.yellow}${msg}${c.reset}`
    );
  },

  error: (msg) => {
    const c = logStyle.colors;
    console.log(
      `${c.gray}${logStyle.timestamp()}${c.reset} ` +
      `${logStyle.prefix('✗', 'red')} ` +
      `${c.red}${msg}${c.reset}`
    );
  },

  debug: (msg) => {
    if (process.env.DEBUG !== 'true') return;
    const c = logStyle.colors;
    console.log(
      `${c.gray}${logStyle.timestamp()}${c.reset} ` +
      `${logStyle.prefix('·', 'magenta')} ` +
      `${c.dim}${msg}${c.reset}`
    );
  },

  // ── Pairing Code Display ─────────────────────────────────
  /**
   * Log khusus untuk menampilkan pairing code dengan visual
   * yang sangat mencolok di terminal — tidak mudah terlewat.
   *
   * Output contoh:
   *
   *   ╔══════════════════════════════════════╗
   *   ║  🔑 PAIRING CODE READY               ║
   *   ╠──────────────────────────────────────╣
   *   ║                                      ║
   *   ║     ▶  ABCD ─── EFGH  ◀             ║
   *   ║                                      ║
   *   ╠──────────────────────────────────────╣
   *   ║  📱 WhatsApp → Linked Devices        ║
   *   ║     → Link with Phone Number         ║
   *   ╚══════════════════════════════════════╝
   */
  pairingCode: (rawCode) => {
    const c = logStyle.colors;
    const formatted = logStyle.formatPairingCode(rawCode);

    logStyle.box('🔑 PAIRING CODE READY', [
      '',
      `${c.green}${c.bold}  ▶  ${formatted}  ◀${c.reset}`,
      '',
      '─'.repeat(10), // akan di-render sebagai divider
      '📱 WhatsApp → Linked Devices',
      '   → Link with Phone Number',
    ]);
  },
};

// ═══════════════════════════════════════════════════════════
// ⚙️ Main Configuration Export
// ═══════════════════════════════════════════════════════════

export const config = {
  env: {
    mode: MODE,
    isWeb: MODE === 'WEB',
    isCLI: MODE === 'CLI',
    nodeVersion: process.version,
    platform: process.platform,
    cwd: process.cwd()
  },
  server: {
    port: parseIntegerEnv(process.env.PORT, 3000, { min: 1, max: 65535 }),
    host: toCleanString(process.env.HOST, '0.0.0.0'),
    baseUrl: toCleanString(process.env.BASE_URL, '') || null
  },
  client: {
    sessionName: toCleanString(process.env.SESSION_NAME, 'zaileys_session')
      .replace(/[^\w.-]+/g, '_')
      .slice(0, 80),
    authType: AUTH_TYPE,
    phoneNumber: AUTH_TYPE === 'pairing' && PHONE_NUMBER ? PHONE_NUMBER : undefined,

    prefix: COMMAND_PREFIX,
    prefixRequired: PREFIX_REQUIRED,
    ownerNumber: parsePhoneNumberEnv(process.env.OWNER_NUMBER) || null,
    adminNumbers: ADMIN_NUMBERS,
    browserConfig: BROWSER_CONFIG,

    showLogs: true,
    fancyLogs: MODE === 'CLI',
    logLevel: ['silent', 'error', 'warn', 'info', 'debug', 'trace'].includes(toLowerString(process.env.LOG_LEVEL, 'info'))
      ? toLowerString(process.env.LOG_LEVEL, 'info')
      : 'info',

    ignoreMe: parseBooleanEnv(process.env.IGNORE_ME, false),
    ignoreBroadcast: parseBooleanEnv(process.env.IGNORE_BROADCAST, false),
    ignoreGroup: parseBooleanEnv(process.env.IGNORE_GROUP, false),
    syncFullHistory: parseBooleanEnv(process.env.SYNC_FULL_HISTORY, false),
    showSpinner: MODE === 'CLI',

    autoRead: parseBooleanEnv(process.env.AUTO_READ, true),
    autoOnline: parseBooleanEnv(process.env.AUTO_ONLINE, true),
    autoPresence: parseBooleanEnv(process.env.AUTO_PRESENCE, true),
    autoMentions: parseBooleanEnv(process.env.AUTO_MENTIONS, true),
    autoRejectCall: parseBooleanEnv(process.env.AUTO_REJECT_CALL, true),
    autoTyping: parseBooleanEnv(process.env.AUTO_TYPING, false),
    autoRecording: parseBooleanEnv(process.env.AUTO_RECORDING, false),

    deleteSessionOnLogout: parseBooleanEnv(process.env.DELETE_SESSION_ON_FAIL, true),

    plugins: {
      enabled: parseBooleanEnv(process.env.PLUGINS_ENABLED, true),
      dir: join(__dirname, 'plugins'),
      hmr: parseBooleanEnv(process.env.PLUGINS_HMR, false)
    },
    limiter: {
      enabled: parseBooleanEnv(process.env.LIMITER_ENABLED, true),
      maxMessages: parseIntegerEnv(process.env.LIMIT_MAX_MSG, 20, { min: 1, max: 1000 }),
      durationMs: parseIntegerEnv(process.env.LIMIT_DURATION_MS, 10000, { min: 1000, max: 3600000 })
    },
    sticker: {
      authorName: toCleanString(process.env.STICKER_AUTHOR, 'Zaileys Bot'),
      packageName: toCleanString(process.env.STICKER_PACK, 'Production'),
      quality: parseIntegerEnv(process.env.STICKER_QUALITY, 80, { min: 1, max: 100 }),
      shape: toCleanString(process.env.STICKER_SHAPE, 'circle'),
      background: toCleanString(process.env.STICKER_BG, 'transparent')
    },
    media: {
      upload: toCleanString(process.env.MEDIA_UPLOAD, 'auto'),
      expiration: parseIntegerEnv(process.env.MEDIA_EXPIRATION, 86400, { min: 60, max: 31536000 })
    }
  },
  business: {
    profitPercent: PROFIT_PERCENT,
  },
  paths: {
    root:     __dirname,
    sessions: join(__dirname, '.session'),
    plugins:  join(__dirname, 'plugins'),
    temp:     join(__dirname, '.tmp'),
    logs:     join(__dirname, 'logs')
  },
  web: {
    qrRefreshInterval: parseIntegerEnv(process.env.WEB_QR_REFRESH_INTERVAL, 30000, { min: 5000, max: 300000 }),
    pairingCodeLength: parseIntegerEnv(process.env.WEB_PAIRING_CODE_LENGTH, 8, { min: 4, max: 16 }),
    ui: {
      title: toCleanString(process.env.WEB_TITLE, '🤖 Zaileys Bot'),
      theme: ['dark', 'light'].includes(toLowerString(process.env.WEB_THEME, 'dark'))
        ? toLowerString(process.env.WEB_THEME, 'dark')
        : 'dark',
      showLogs: parseBooleanEnv(process.env.WEB_SHOW_LOGS, false)
    },
    security: {
      rateLimit: parseBooleanEnv(process.env.WEB_RATE_LIMIT, true),
      cors: parseBooleanEnv(process.env.WEB_CORS, false),
      basicAuth: toCleanString(process.env.WEB_AUTH_USER)
        ? {
            user: toCleanString(process.env.WEB_AUTH_USER),
            pass: toCleanString(process.env.WEB_AUTH_PASS)
          }
        : null
    }
  },
  dev: {
    debug: parseBooleanEnv(process.env.DEBUG, false),
    verbose: parseBooleanEnv(process.env.VERBOSE, false),
    testMode: parseBooleanEnv(process.env.TEST_MODE, false)
  }
};


const configWarnings = [];

if (!config.client.prefix.length) {
  configWarnings.push('BOT_PREFIX kosong. Fallback otomatis ke "/" dipakai.');
  config.client.prefix = ['/'];
}

if (config.client.authType === 'pairing' && !config.client.phoneNumber) {
  configWarnings.push('AUTH_TYPE=pairing tapi PHONE_NUMBER tidak valid.');
}

if (!config.client.sessionName) {
  configWarnings.push('SESSION_NAME kosong. Fallback ke "zaileys_session".');
  config.client.sessionName = 'zaileys_session';
}

if (config.business.profitPercent < 0) {
  configWarnings.push('PROFIT_PERCENT tidak boleh negatif. Sudah dinormalkan ke 0.');
  config.business.profitPercent = 0;
}

if (config.server.baseUrl && !/^https?:\/\//i.test(config.server.baseUrl)) {
  configWarnings.push('BASE_URL sebaiknya diawali http:// atau https://');
}

if (config.web.security.basicAuth && !config.web.security.basicAuth.pass) {
  configWarnings.push('WEB_AUTH_USER diisi tapi WEB_AUTH_PASS kosong.');
}

for (const warning of configWarnings) {
  console.warn(`⚠️ [Config Warning] ${warning}`);
}

// ═══════════════════════════════════════════════════════════
// 📋 CONFIG SUMMARY LOG
// ═══════════════════════════════════════════════════════════

/**
 * PERUBAHAN:
 * - Setiap baris diberi label + value yang rata kanan-kiri
 * - Pairing phone number di-mask aman: hanya 4 digit awal + 4 akhir
 * - Separator baris kosong pakai '' (akan di-render jadi empty line di box)
 * - Prefix array ditampilkan dengan bracket dan koma
 */
export function logConfig() {
  const c = config.client;
  const phonePreview = c.phoneNumber
    ? `+${c.phoneNumber.toString().slice(0, 4)}•••${c.phoneNumber.toString().slice(-4)}`
    : '—';

  logStyle.box('🎛️  Configuration Loaded', [
    `Mode         : ${config.env.mode}`,
    `Auth Type    : ${c.authType.toUpperCase()}${c.authType === 'pairing' ? `  📞 ${phonePreview}` : ''}`,
    `Session      : ${c.sessionName}`,
    `Prefix       : [${c.prefix.join(', ')}]  Strict: ${c.prefixRequired ? 'ON ✅' : 'OFF ❌'}`,
    `Port         : ${config.server.port}${config.env.isWeb ? '  🌐' : ''}`,
    `Profit      : ${config.business.profitPercent}%   Admin: ${config.client.adminNumbers.length}`,
    '',
    `Auto Read    : ${c.autoRead    ? '✅' : '❌'}   Auto Online : ${c.autoOnline    ? '✅' : '❌'}`,
    `Auto Presence: ${c.autoPresence ? '✅' : '❌'}   Auto Mentions: ${c.autoMentions ? '✅' : '❌'}`,
    `Reject Calls : ${c.autoRejectCall ? '✅' : '❌'}   Delete on Fail: ${c.deleteSessionOnLogout ? '✅' : '❌'}`,
    '',
    `Node         : ${config.env.nodeVersion}   Platform: ${config.env.platform}`,
  ]);
}

export default config;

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
