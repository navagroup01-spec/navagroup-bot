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

import crypto from 'crypto';
import express from 'express';
import QRCode from 'qrcode';
import { Client as ZaileysClient } from 'zaileys';
import { promises as fs } from 'fs';
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import config from './config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const FLOWIX = {
  baseUrl: (process.env.FLOWIX_BASE_URL || 'https://flowix.web.id/api/v1').replace(/\/+$/, ''),
  apiKey: process.env.FLOWIX_API_KEY || '',
  merchantId: process.env.FLOWIX_MERCHANT_ID || '',
  webhookSecret: process.env.FLOWIX_WEBHOOK_SECRET || process.env.FLOWIX_API_KEY || '',
  webhookPath: process.env.FLOWIX_WEBHOOK_PATH || '/callback/flowix',
  webhookAliasPath: process.env.FLOWIX_WEBHOOK_ALIAS_PATH || '/callback',
  productCacheTtlMs: parseInt(process.env.FLOWIX_PRODUCT_CACHE_TTL_MS || '1800000', 10),
  depositCacheTtlMs: parseInt(process.env.FLOWIX_DEPOSIT_CACHE_TTL_MS || '1800000', 10),
  apiTimeoutMs: parseInt(process.env.FLOWIX_API_TIMEOUT_MS || '25000', 10),
  manualPollIntervalMs: parseInt(process.env.FLOWIX_MANUAL_POLL_INTERVAL_MS || '5000', 10),
  manualPollLimitPerMinute: parseInt(process.env.FLOWIX_MANUAL_POLL_LIMIT_PER_MINUTE || '20', 10),
  webhookSyncIntervalMs: parseInt(process.env.FLOWIX_WEBHOOK_SYNC_INTERVAL_MS || '900000', 10),
  healthCheckIntervalMs: parseInt(process.env.FLOWIX_HEALTH_CHECK_INTERVAL_MS || '1800000', 10),
  dataDir: join(__dirname, 'data'),
  flowixDataDir: join(__dirname, 'data', 'flowix'),
  stateFile: join(__dirname, 'data', 'flowix', 'state.json'),
  historyFile: join(__dirname, 'data', 'flowix', 'history.json'),
  usersFile: join(__dirname, 'data', 'users.json'),
  cacheDir: join(__dirname, '.tmp', 'flowix'),
  productCacheFile: join(__dirname, '.tmp', 'flowix', 'products.json'),
  paymentMethodCacheFile: join(__dirname, '.tmp', 'flowix', 'payment_methods.json'),
};

const BUSINESS = {
  profitPercent: Math.max(0, Number(config?.business?.profitPercent || 0)),
};

const KNOWN_CATEGORIES = ['prepaid', 'game', 'sosmed'];
const ACTIVE_STATUS = new Set(['aktif', 'active', 'tersedia', 'available']);
const MAX_TEXT = 3500;
const MAX_PRODUCTS_PER_MESSAGE = 16;
const PROVIDERS_REQUIRING_ZONE = new Set(['ML', 'GENSH', 'HSR']);
const SIMPLE_COMMANDS = new Set([
  'menu',
  'help',
  'ping',
  'status',
  'cancel',
  'batal',
  'produk',
  'provider',
  'cari',
  'search',
  'find',
  'order',
  'tp',
  'saldo',
  'akun',
  'me',
  'admin',
  'owner',
  'income',
  'report',
  'users',
  'cache',
  'statusfull',
  'detailtrx',
  'cekid',
  'cekidgame',
  'checkid',
  'cekgame',
  'nickname',
  'nick',
  'test:text',
  'test:image',
  'reset',
]);

const PROVIDER_CODE_OVERRIDES = {
  'mobile legends': 'ML',
  'mobile-legends': 'ML',
  mlbb: 'ML',
  telkomsel: 'TSEL',
  indosat: 'ISAT',
  im3: 'ISAT',
  tri: 'TRI',
  three: 'TRI',
  smartfren: 'SMRT',
  dana: 'DANA',
  ovo: 'OVO',
  gopay: 'GOPAY',
  shopeepay: 'SPAY',
  'free fire': 'FF',
  'free-fire': 'FF',
  pubgm: 'PUBGM',
  'pubg mobile': 'PUBGM',
  valorant: 'VALO',
  roblox: 'RBLX',
  steam: 'STEAM',
  genshin: 'GENSH',
  'genshin impact': 'GENSH',
  honkai: 'HSR',
  'honkai star rail': 'HSR',
};

const PROVIDER_ALIAS_OVERRIDES = {
  ML: ['ml', 'mlbb', 'mobilelegends', 'mobile-legends', 'mobile_legends'],
  FF: ['ff', 'freefire', 'free-fire', 'free_fire'],
  PUBGM: ['pubgm', 'pubg', 'pubgmobile', 'pubg-mobile'],
  VALO: ['valo', 'valorant'],
  DANA: ['dana'],
  OVO: ['ovo'],
  GOPAY: ['gopay', 'go-pay', 'go_pay'],
  SPAY: ['spay', 'shopeepay', 'shopee-pay'],
  TSEL: ['tsel', 'telkomsel', 'simpati', 'as'],
  ISAT: ['isat', 'indosat', 'im3'],
  TRI: ['tri', 'three', '3'],
  SMRT: ['smartfren', 'smrt'],
  AXIS: ['axis'],
  XL: ['xl'],
  RBLX: ['roblox', 'rbx'],
  STEAM: ['steam'],
  GENSH: ['genshin', 'genshinimpact', 'genshin-impact'],
  HSR: ['hsr', 'honkai', 'honkai-star-rail', 'starrail', 'star-rail'],
};

const GAME_CHECK_CODE_MAP = {
  ML: 'mobile-legends',
  FF: 'free-fire',
  PUBGM: 'pubgm',
  VALO: 'valorant',
  GENSH: 'genshin-impact',
  HSR: 'honkai-star-rail',
};

const GAME_CHECK_ALIAS_MAP = {
  ml: 'mobile-legends',
  mlbb: 'mobile-legends',
  'mobile-legends': 'mobile-legends',
  'mobile-legends-region': 'mobile-legends-region',
  mobilelegends: 'mobile-legends',
  ff: 'free-fire',
  'free-fire': 'free-fire',
  freefire: 'free-fire',
  pubgm: 'pubgm',
  pubg: 'pubgm',
  'pubg-mobile': 'pubgm',
  pubgmobile: 'pubgm',
  valorant: 'valorant',
  valo: 'valorant',
  genshin: 'genshin-impact',
  'genshin-impact': 'genshin-impact',
  genshinimpact: 'genshin-impact',
  hsr: 'honkai-star-rail',
  honkai: 'honkai-star-rail',
  'honkai-star-rail': 'honkai-star-rail',
  honkaistarrail: 'honkai-star-rail',
  pointblank: 'pointblank',
  pb: 'pointblank',
};

const GAME_CHECK_REQUIREMENTS = {
  'mobile-legends': { label: 'Mobile Legends', needsAdditionalTarget: true, additionalLabel: 'Zone ID' },
  'mobile-legends-region': { label: 'Mobile Legends Region', needsAdditionalTarget: true, additionalLabel: 'Zone ID' },
  'free-fire': { label: 'Free Fire / FF Max', needsAdditionalTarget: false, additionalLabel: '' },
  'pubgm': { label: 'PUBG Mobile', needsAdditionalTarget: false, additionalLabel: '' },
  'valorant': { label: 'Valorant', needsAdditionalTarget: false, additionalLabel: '' },
  'genshin-impact': { label: 'Genshin Impact', needsAdditionalTarget: true, additionalLabel: 'Server' },
  'honkai-star-rail': { label: 'Honkai: Star Rail', needsAdditionalTarget: true, additionalLabel: 'Server' },
  'pointblank': { label: 'Point Blank', needsAdditionalTarget: false, additionalLabel: '' },
};

const runtime = {
  waClient: null,
  logStyle: null,
  zaileysPatched: false,
  productCache: null,
  depositMethodCache: null,
  state: null,
  users: null,
  history: null,
  stateLoaded: false,
  usersLoaded: false,
  historyLoaded: false,
  stateLoadPromise: null,
  usersLoadPromise: null,
  historyLoadPromise: null,
  stateWritePromise: Promise.resolve(),
  usersWritePromise: Promise.resolve(),
  historyWritePromise: Promise.resolve(),
  orderLocks: new Set(),
  backgroundStarted: false,
  expressJsonPatched: false,
  expressListenPatched: false,
  registeredApps: new WeakSet(),
  lastWebhookSyncAt: 0,
  lastHealthCheckAt: 0,
  healthOk: null,
  lastHealthError: null,
  statusCheckTimestamps: [],
  userBalanceLocks: new Map(),
};

function patchZaileysRuntimeCapture() {
  if (runtime.zaileysPatched) return;
  runtime.zaileysPatched = true;

  const originalOn = ZaileysClient?.prototype?.on;
  if (typeof originalOn !== 'function') return;

  ZaileysClient.prototype.on = function patchedOn(...args) {
    runtime.waClient = this;
    return originalOn.apply(this, args);
  };
}

function nowIso() {
  return new Date().toISOString();
}

function toJakarta(dateInput = new Date()) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(date);
}

function normalizeKey(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

function normalizeDigits(value) {
  return String(value || '').replace(/\D+/g, '');
}

function upper(value) {
  return String(value || '').trim().toUpperCase();
}

function formatRupiah(amount) {
  const num = Number(amount || 0);
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(num) ? num : 0);
}


function formatPercent(value) {
  const num = Number(value || 0);
  return `${Number.isFinite(num) ? num : 0}%`;
}

function applyProfitToBasePrice(basePrice) {
  const base = Math.max(0, Number(basePrice || 0));
  const multiplier = 1 + BUSINESS.profitPercent / 100;
  return Math.max(0, Math.round(base * multiplier));
}

function getProfitAmountFromBasePrice(basePrice) {
  const selling = applyProfitToBasePrice(basePrice);
  return Math.max(0, selling - Math.max(0, Math.round(Number(basePrice || 0))));
}

function getJakartaDateParts(dateInput = new Date()) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  }).formatToParts(date);
  const map = Object.fromEntries(parts.filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  return {
    year: Number(map.year || 0),
    month: Number(map.month || 0),
    day: Number(map.day || 0),
    weekday: String(map.weekday || ''),
    ymd: `${map.year || '0000'}-${map.month || '00'}-${map.day || '00'}`,
    ym: `${map.year || '0000'}-${map.month || '00'}`,
  };
}

function getJakartaWeekKey(dateInput = new Date()) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const parts = getJakartaDateParts(date);
  const jsWeekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  const mondayOffset = jsWeekday <= 0 ? 6 : jsWeekday - 1;
  const mondayDate = new Date(date.getTime() - mondayOffset * 24 * 60 * 60 * 1000);
  return getJakartaDateParts(mondayDate).ymd;
}

function getPeriodKeys(dateInput = new Date()) {
  return {
    day: getJakartaDateParts(dateInput).ymd,
    week: getJakartaWeekKey(dateInput),
    month: getJakartaDateParts(dateInput).ym,
  };
}

function orderCompletedAt(order) {
  return order?.completedAt || order?.updatedAt || order?.createdAt || null;
}

function computeOrderBaseCost(order) {
  const transactionPrice = Number(order?.transaction?.price || 0);
  if (transactionPrice > 0) return Math.max(0, Math.round(transactionPrice));
  const productBase = Number(order?.product?.basePrice || 0);
  const qty = Math.max(1, Number(order?.qty || 1));
  return Math.max(0, Math.round(productBase * qty));
}

function computeOrderSellingAmount(order) {
  const amount = Number(order?.amount || 0);
  return Math.max(0, Math.round(amount));
}

function computeOrderProfit(order) {
  const selling = computeOrderSellingAmount(order);
  const baseCost = computeOrderBaseCost(order);
  return Math.max(0, selling - baseCost);
}

function isCancelledDepositStatus(status) {
  return ['cancelled', 'canceled', 'cancel', 'dibatalkan'].includes(String(status || '').toLowerCase());
}

function isFailedDepositStatus(status) {
  return ['failed', 'expire', 'expired', 'gagal'].includes(String(status || '').toLowerCase());
}

function isPendingDepositStatus(status) {
  return ['pending', 'waiting', 'awaiting_payment', 'unpaid', 'created'].includes(String(status || '').toLowerCase());
}

function isCancellableOrderStatus(status) {
  return ['awaiting_payment', 'deposit_create_failed', 'payment_failed', 'payment_cancelled'].includes(String(status || '').toLowerCase());
}

function isFinalOrderStatus(status) {
  return ['success', 'failed', 'payment_failed', 'payment_cancelled', 'cancelled', 'deposit_create_failed'].includes(String(status || '').toLowerCase());
}

function safeJsonParse(text, fallback = null) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function timingSafeEqualHex(left, right) {
  const a = Buffer.from(String(left || ''), 'utf8');
  const b = Buffer.from(String(right || ''), 'utf8');
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function makeHmac(rawBody) {
  return crypto.createHmac('sha256', FLOWIX.webhookSecret).update(rawBody).digest('hex');
}

function isActiveStatus(value) {
  return ACTIVE_STATUS.has(String(value || '').trim().toLowerCase());
}

function chunkArray(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function safeString(value, fallback = '-') {
  const text = String(value ?? '').trim();
  return text || fallback;
}

function truncate(text, max = 72) {
  const raw = String(text || '');
  return raw.length > max ? `${raw.slice(0, max - 1)}…` : raw;
}

function makeLocalOrderId() {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ORD-${stamp}-${rand}`;
}

function messageReply(ctx) {
  return ctx?.message ? (typeof ctx.message === 'function' ? ctx.message() : ctx.message) : null;
}

async function sendMessage(roomId, payload, replied = null) {
  if (!runtime.waClient || !roomId) return null;
  const finalPayload = { ...payload, ...(replied ? { replied } : {}) };
  return runtime.waClient.send(roomId, finalPayload);
}

function splitLongText(text, max = MAX_TEXT) {
  const raw = String(text || '');
  if (raw.length <= max) return [raw];

  const lines = raw.split('\n');
  const parts = [];
  let current = '';

  for (const line of lines) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length <= max) {
      current = candidate;
      continue;
    }

    if (current) parts.push(current);

    if (line.length <= max) {
      current = line;
      continue;
    }

    let chunk = '';
    for (const word of line.split(/\s+/)) {
      const next = chunk ? `${chunk} ${word}` : word;
      if (next.length > max) {
        if (chunk) parts.push(chunk);
        chunk = word;
      } else {
        chunk = next;
      }
    }
    current = chunk;
  }

  if (current) parts.push(current);
  return parts;
}

async function sendText(roomId, text, replied = null) {
  if (!roomId || !text) return;
  const blocks = splitLongText(text);
  for (let i = 0; i < blocks.length; i += 1) {
    await sendMessage(roomId, { text: blocks[i] }, i === 0 ? replied : null);
  }
}

function deriveProviderCode(brand) {
  const brandText = String(brand || '').trim();
  const normalized = normalizeKey(brandText);
  if (PROVIDER_CODE_OVERRIDES[normalized]) return PROVIDER_CODE_OVERRIDES[normalized];

  const clean = brandText.replace(/[^a-zA-Z0-9 ]+/g, ' ').trim();
  if (!clean) return 'GEN';

  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    const word = words[0].toUpperCase();
    return word.length <= 5 ? word : word.slice(0, 5);
  }

  const acronym = words.map((word) => word[0]).join('').toUpperCase();
  return acronym.slice(0, 6) || words[0].slice(0, 6).toUpperCase();
}

function buildProviderAliases(providerCode, providerName) {
  const set = new Set([
    normalizeKey(providerCode),
    normalizeKey(providerName),
    providerCode.toLowerCase(),
  ]);
  for (const alias of PROVIDER_ALIAS_OVERRIDES[providerCode] || []) {
    set.add(normalizeKey(alias));
  }
  return [...set].filter(Boolean);
}

function parseTargetInput(rawText) {
  const raw = String(rawText || '').trim();
  if (!raw) return { target: '', zone: '', normalizedTarget: '' };

  const bracketMatch = raw.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (bracketMatch) {
    const target = bracketMatch[1].trim();
    const zone = bracketMatch[2].trim();
    return { target, zone, normalizedTarget: `${target} (${zone})` };
  }

  const pipeMatch = raw.match(/^(.+?)\s*[|:]\s*(.+)$/);
  if (pipeMatch) {
    const target = pipeMatch[1].trim();
    const zone = pipeMatch[2].trim();
    return { target, zone, normalizedTarget: `${target} (${zone})` };
  }

  return { target: raw, zone: '', normalizedTarget: raw };
}

function isLikelyPhoneNumber(target) {
  const digits = normalizeDigits(target);
  return digits.length >= 8 && digits.length <= 16;
}

function isLikelyGameId(target) {
  const digits = normalizeDigits(target);
  return digits.length >= 5 && digits.length <= 20;
}

function normalizePhoneTarget(target) {
  const digits = normalizeDigits(target);
  if (!digits) return target;
  if (digits.startsWith('62')) return digits;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits;
}

function isValidEmail(target) {
  const text = String(target || '').trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(text);
}

function looksLikeUrl(target) {
  const text = String(target || '').trim();
  return /^(https?:\/\/|www\.)/i.test(text);
}

function isEmailCapableProduct(product) {
  const haystack = [
    product?.code,
    product?.name,
    product?.brand,
    product?.providerCode,
    product?.providerName,
    product?.category,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const keywords = [
    'chatgpt',
    'openai',
    'netflix',
    'spotify',
    'youtube premium',
    'youtubepremium',
    'canva',
    'capcut',
    'vidio',
    'viu',
    'wetv',
    'alight motion',
    'bstation',
    'disney',
    'apple music',
    'prime video',
    'hbo',
    'premium',
    'akun',
    'account',
    'subscription',
    'langganan',
    'license',
    'lisensi',
    'workspace',
    'tool ai',
    'ai tools',
    'email',
    'mail',
  ];

  return keywords.some((keyword) => haystack.includes(keyword));
}

function getTargetHintForProduct(product) {
  if (isEmailCapableProduct(product)) return 'email aktif';
  if (product?.category === 'game') return PROVIDERS_REQUIRING_ZONE.has(product?.providerCode) ? 'ID Game (Zone ID)' : 'ID Game';
  if (product?.category === 'prepaid') return 'Nomor HP';
  if (product?.category === 'sosmed') return 'Username / Link';
  return 'Target valid';
}

function computeOrderAmount(product, qty = 1) {
  const sellingPrice = Number(product?.price || 0);
  const quantity = Number(qty || 1);
  return Math.max(0, Math.round(sellingPrice * (Number.isFinite(quantity) && quantity > 0 ? quantity : 1)));
}

function computeOrderBaseAmount(product, qty = 1) {
  const basePrice = Number(product?.basePrice || product?.originalPrice || 0);
  const quantity = Number(qty || 1);
  return Math.max(0, Math.round(basePrice * (Number.isFinite(quantity) && quantity > 0 ? quantity : 1)));
}

function computeOrderEstimatedProfit(product, qty = 1) {
  return Math.max(0, computeOrderAmount(product, qty) - computeOrderBaseAmount(product, qty));
}

async function ensureBaseFiles() {
  await fs.mkdir(FLOWIX.dataDir, { recursive: true });
  await fs.mkdir(FLOWIX.flowixDataDir, { recursive: true });
  await fs.mkdir(FLOWIX.cacheDir, { recursive: true });
}

async function ensureStateLoaded() {
  if (runtime.stateLoaded && runtime.state) return runtime.state;
  if (runtime.stateLoadPromise) return runtime.stateLoadPromise;

  runtime.stateLoadPromise = (async () => {
    await ensureBaseFiles();

    if (!existsSync(FLOWIX.stateFile)) {
      runtime.state = {
        version: 2,
        updatedAt: nowIso(),
        webhook: {
          route: FLOWIX.webhookPath,
          aliasRoute: FLOWIX.webhookAliasPath,
          lastEventId: null,
          processedEvents: [],
        },
        orders: {},
        deposits: {},
        transactions: {},
      };
      await fs.writeFile(FLOWIX.stateFile, JSON.stringify(runtime.state, null, 2));
      runtime.stateLoaded = true;
      runtime.stateLoadPromise = null;
      return runtime.state;
    }

    const raw = await fs.readFile(FLOWIX.stateFile, 'utf8');
    runtime.state = safeJsonParse(raw, null) || {
      version: 2,
      updatedAt: nowIso(),
      webhook: {
        route: FLOWIX.webhookPath,
        aliasRoute: FLOWIX.webhookAliasPath,
        lastEventId: null,
        processedEvents: [],
      },
      orders: {},
      deposits: {},
      transactions: {},
    };

    runtime.state.webhook ||= {
      route: FLOWIX.webhookPath,
      aliasRoute: FLOWIX.webhookAliasPath,
      lastEventId: null,
      processedEvents: [],
    };
    runtime.state.orders ||= {};
    runtime.state.deposits ||= {};
    runtime.state.transactions ||= {};

    runtime.stateLoaded = true;
    runtime.stateLoadPromise = null;
    return runtime.state;
  })();

  return runtime.stateLoadPromise;
}

async function ensureUsersLoaded() {
  if (runtime.usersLoaded && runtime.users) return runtime.users;
  if (runtime.usersLoadPromise) return runtime.usersLoadPromise;

  runtime.usersLoadPromise = (async () => {
    await ensureBaseFiles();

    if (!existsSync(FLOWIX.usersFile)) {
      runtime.users = { version: 1, updatedAt: nowIso(), users: {} };
      await fs.writeFile(FLOWIX.usersFile, JSON.stringify(runtime.users, null, 2));
      runtime.usersLoaded = true;
      runtime.usersLoadPromise = null;
      return runtime.users;
    }

    const raw = await fs.readFile(FLOWIX.usersFile, 'utf8');
    runtime.users = safeJsonParse(raw, null) || { version: 1, updatedAt: nowIso(), users: {} };
    runtime.users.users ||= {};
    runtime.usersLoaded = true;
    runtime.usersLoadPromise = null;
    return runtime.users;
  })();

  return runtime.usersLoadPromise;
}

async function ensureHistoryLoaded() {
  if (runtime.historyLoaded && runtime.history) return runtime.history;
  if (runtime.historyLoadPromise) return runtime.historyLoadPromise;

  runtime.historyLoadPromise = (async () => {
    await ensureBaseFiles();

    if (!existsSync(FLOWIX.historyFile)) {
      runtime.history = { version: 1, updatedAt: nowIso(), items: [] };
      await fs.writeFile(FLOWIX.historyFile, JSON.stringify(runtime.history, null, 2));
      runtime.historyLoaded = true;
      runtime.historyLoadPromise = null;
      return runtime.history;
    }

    const raw = await fs.readFile(FLOWIX.historyFile, 'utf8');
    runtime.history = safeJsonParse(raw, null) || { version: 1, updatedAt: nowIso(), items: [] };
    runtime.history.items ||= [];
    runtime.historyLoaded = true;
    runtime.historyLoadPromise = null;
    return runtime.history;
  })();

  return runtime.historyLoadPromise;
}

async function persistState() {
  await ensureStateLoaded();
  runtime.state.updatedAt = nowIso();
  runtime.stateWritePromise = runtime.stateWritePromise
    .then(async () => {
      await fs.writeFile(FLOWIX.stateFile, JSON.stringify(runtime.state, null, 2));
    })
    .catch(async () => {
      await fs.writeFile(FLOWIX.stateFile, JSON.stringify(runtime.state, null, 2));
    });
  return runtime.stateWritePromise;
}

async function persistUsers() {
  await ensureUsersLoaded();
  runtime.users.updatedAt = nowIso();
  runtime.usersWritePromise = runtime.usersWritePromise
    .then(async () => {
      await fs.writeFile(FLOWIX.usersFile, JSON.stringify(runtime.users, null, 2));
    })
    .catch(async () => {
      await fs.writeFile(FLOWIX.usersFile, JSON.stringify(runtime.users, null, 2));
    });
  return runtime.usersWritePromise;
}

async function persistHistory() {
  await ensureHistoryLoaded();
  runtime.history.updatedAt = nowIso();
  runtime.historyWritePromise = runtime.historyWritePromise
    .then(async () => {
      await fs.writeFile(FLOWIX.historyFile, JSON.stringify(runtime.history, null, 2));
    })
    .catch(async () => {
      await fs.writeFile(FLOWIX.historyFile, JSON.stringify(runtime.history, null, 2));
    });
  return runtime.historyWritePromise;
}

function makeFlowixHistoryEntry(order, eventType, status, metadata = {}) {
  const amount = Math.max(0, Math.round(Number(metadata.amount ?? order?.amount ?? 0)));
  const depositAmount = Math.max(0, Math.round(Number(metadata.depositAmount ?? order?.deposit?.amountTotal ?? order?.remainingAmount ?? 0)));
  const balanceUsed = Math.max(0, Math.round(Number(metadata.balanceUsed ?? order?.paymentFlow?.usedBalance ?? 0)));
  const refundedToBalance = Math.max(0, Math.round(Number(metadata.refundedToBalance ?? order?.paymentFlow?.refundedToBalance ?? 0)));
  const transactionPrice = Math.max(0, Math.round(Number(metadata.transactionPrice ?? order?.transaction?.price ?? 0)));

  return {
    id: metadata.id || `${eventType}:${order?.localOrderId || crypto.randomUUID()}:${Date.now()}`,
    at: metadata.at || nowIso(),
    eventType,
    status: String(status || metadata.status || order?.status || 'unknown').toLowerCase(),
    localOrderId: order?.localOrderId || metadata.localOrderId || null,
    senderNumber: order?.senderNumber || metadata.senderNumber || null,
    senderName: order?.senderName || metadata.senderName || null,
    roomId: order?.roomId || metadata.roomId || null,
    sourceCommand: order?.sourceCommand || metadata.sourceCommand || null,
    product: order ? {
      code: order?.product?.code || null,
      name: order?.product?.name || null,
      brand: order?.product?.brand || null,
      providerCode: order?.product?.providerCode || null,
      providerName: order?.product?.providerName || null,
      category: order?.product?.category || null,
    } : (metadata.product || null),
    target: order ? {
      raw: order?.target?.raw || null,
      target: order?.target?.target || null,
      zone: order?.target?.zone || null,
      normalized: order?.target?.normalized || null,
    } : (metadata.target || null),
    payment: {
      source: order?.paymentFlow?.source || metadata.paymentSource || null,
      usedBalance: balanceUsed,
      usedDeposit: Math.max(0, Math.round(Number(metadata.usedDeposit ?? order?.paymentFlow?.usedDeposit ?? 0))),
      refundedToBalance,
    },
    deposit: {
      reffId: order?.deposit?.reffId || metadata.depositReffId || null,
      payId: order?.deposit?.payId || metadata.depositPayId || null,
      status: String(metadata.depositStatus ?? order?.deposit?.status ?? 'unknown').toLowerCase(),
      method: order?.deposit?.method || metadata.depositMethod || null,
      methodCode: order?.deposit?.methodCode || metadata.depositMethodCode || null,
      amountTotal: depositAmount,
      amountReceived: Math.max(0, Math.round(Number(metadata.amountReceived ?? order?.deposit?.amountReceived ?? 0))),
      expiredAt: order?.deposit?.expiredAt || metadata.expiredAt || null,
    },
    transaction: {
      reffId: order?.transaction?.reffId || metadata.transactionReffId || null,
      status: String(metadata.transactionStatus ?? order?.transaction?.status ?? 'unknown').toLowerCase(),
      price: transactionPrice,
      sn: metadata.sn ?? order?.transaction?.sn ?? '',
      note: metadata.note ?? order?.transaction?.note ?? '',
    },
    finance: {
      sellingAmount: amount,
      estimatedProfit: Math.max(0, Math.round(Number(metadata.estimatedProfit ?? order?.finance?.estimatedProfit ?? 0))),
      realizedProfit: Math.max(0, Math.round(Number(metadata.realizedProfit ?? order?.finance?.realizedProfit ?? computeOrderProfit(order) ?? 0))),
    },
    summary: metadata.summary || '',
    metadata,
  };
}

async function appendFlowixHistory(order, eventType, status, metadata = {}) {
  await ensureHistoryLoaded();
  const entry = makeFlowixHistoryEntry(order, eventType, status, metadata);
  runtime.history.items.unshift(entry);
  if (runtime.history.items.length > 5000) {
    runtime.history.items = runtime.history.items.slice(0, 5000);
  }
  await persistHistory();
  return entry;
}

function getSenderNumber(ctx) {
  return normalizeDigits(ctx?.senderId || '').slice(0, 18);
}

function getAdminNumbers() {
  const owner = normalizeDigits(process.env.OWNER_NUMBER || '');
  const extra = String(process.env.ADMIN_NUMBERS || process.env.BOT_ADMIN_NUMBERS || '')
    .split(',')
    .map((item) => normalizeDigits(item))
    .filter(Boolean);
  return new Set([owner, ...extra].filter(Boolean));
}

function isAdminUser(ctx) {
  const senderNumber = getSenderNumber(ctx);
  return Boolean(ctx?.isFromMe || (senderNumber && getAdminNumbers().has(senderNumber)));
}

async function ensureUserRecord(senderNumber, senderName = '') {
  await ensureUsersLoaded();
  const key = normalizeDigits(senderNumber);
  if (!key) return null;

  runtime.users.users[key] ||= {
    phone: key,
    name: senderName || key,
    balance: 0,
    isRegistered: false,
    registeredAt: null,
    lastOrderAt: null,
    totalOrders: 0,
    totalSuccess: 0,
    totalFailed: 0,
    totalDeposits: 0,
    totalRefunds: 0,
    totalSpent: 0,
    totalProfitContribution: 0,
    balanceLedger: {
      appliedOps: [],
      entries: [],
    },
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };

  if (senderName && senderName !== runtime.users.users[key].name) {
    runtime.users.users[key].name = senderName;
  }

  runtime.users.users[key].balanceLedger ||= {
    appliedOps: [],
    entries: [],
  };
  runtime.users.users[key].balanceLedger.appliedOps ||= [];
  runtime.users.users[key].balanceLedger.entries ||= [];
  runtime.users.users[key].updatedAt = nowIso();
  return runtime.users.users[key];
}

async function registerUserIfNeeded(senderNumber, senderName = '') {
  const user = await ensureUserRecord(senderNumber, senderName);
  if (!user) return null;
  if (!user.isRegistered) {
    user.isRegistered = true;
    user.registeredAt = nowIso();
  }
  user.updatedAt = nowIso();
  await persistUsers();
  return user;
}

function cleanupBalanceLedger(user) {
  user.balanceLedger ||= { appliedOps: [], entries: [] };
  user.balanceLedger.appliedOps ||= [];
  user.balanceLedger.entries ||= [];

  while (user.balanceLedger.appliedOps.length > 1000) {
    user.balanceLedger.appliedOps.shift();
  }
  while (user.balanceLedger.entries.length > 1000) {
    user.balanceLedger.entries.shift();
  }
}

async function withUserBalanceLock(senderNumber, work) {
  const key = normalizeDigits(senderNumber);
  if (!key) return work();

  const previous = runtime.userBalanceLocks.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  runtime.userBalanceLocks.set(key, previous.then(() => current));

  await previous;
  try {
    return await work();
  } finally {
    release();
    if (runtime.userBalanceLocks.get(key) === current) {
      runtime.userBalanceLocks.delete(key);
    }
  }
}

async function applyUserBalanceDelta(senderNumber, amountDelta, metadata = {}) {
  return withUserBalanceLock(senderNumber, async () => {
    const user = await ensureUserRecord(senderNumber, metadata.senderName || '');
    if (!user) {
      return {
        ok: false,
        applied: false,
        user: null,
        balanceBefore: 0,
        balanceAfter: 0,
        deltaApplied: 0,
      };
    }

    cleanupBalanceLedger(user);

    const opId = String(metadata.opId || '').trim();
    const strict = Boolean(metadata.strict);
    const delta = Math.round(Number(amountDelta || 0));
    const before = Math.max(0, Math.round(Number(user.balance || 0)));

    if (opId && user.balanceLedger.appliedOps.includes(opId)) {
      return {
        ok: true,
        applied: false,
        duplicate: true,
        user,
        balanceBefore: before,
        balanceAfter: before,
        deltaApplied: 0,
      };
    }

    if (strict && delta < 0 && before < Math.abs(delta)) {
      return {
        ok: false,
        applied: false,
        insufficient: true,
        user,
        balanceBefore: before,
        balanceAfter: before,
        deltaApplied: 0,
      };
    }

    let deltaApplied = delta;
    if (!strict && delta < 0) {
      deltaApplied = -Math.min(before, Math.abs(delta));
    }

    const after = Math.max(0, before + deltaApplied);
    user.balance = after;

    if (deltaApplied > 0 && metadata.countAsRefund) {
      user.totalRefunds = Math.max(0, Math.round(Number(user.totalRefunds || 0) + deltaApplied));
    }

    const entry = {
      at: nowIso(),
      opId: opId || `balance:${senderNumber}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
      delta: deltaApplied,
      before,
      after,
      type: metadata.type || 'adjustment',
      note: metadata.note || '',
      orderId: metadata.orderId || null,
      ref: metadata.ref || null,
      source: metadata.source || null,
    };

    if (opId) user.balanceLedger.appliedOps.push(opId);
    user.balanceLedger.entries.push(entry);
    cleanupBalanceLedger(user);
    user.updatedAt = nowIso();
    await persistUsers();

    return {
      ok: true,
      applied: true,
      duplicate: false,
      user,
      balanceBefore: before,
      balanceAfter: after,
      deltaApplied,
      entry,
    };
  });
}

async function addUserBalance(senderNumber, amount, metadata = {}) {
  const credit = Math.max(0, Math.round(Number(amount || 0)));
  if (!credit) {
    const user = await ensureUserRecord(senderNumber, metadata.senderName || '');
    return {
      ok: true,
      applied: false,
      duplicate: false,
      user,
      balanceBefore: Math.max(0, Math.round(Number(user?.balance || 0))),
      balanceAfter: Math.max(0, Math.round(Number(user?.balance || 0))),
      deltaApplied: 0,
    };
  }

  return applyUserBalanceDelta(senderNumber, credit, {
    ...metadata,
    countAsRefund: Boolean(metadata.countAsRefund),
  });
}

async function deductUserBalance(senderNumber, amount, metadata = {}) {
  const debit = Math.max(0, Math.round(Number(amount || 0)));
  if (!debit) {
    const user = await ensureUserRecord(senderNumber, metadata.senderName || '');
    return {
      ok: false,
      applied: false,
      user,
      usedBalance: 0,
      balanceBefore: Math.max(0, Math.round(Number(user?.balance || 0))),
      balanceAfter: Math.max(0, Math.round(Number(user?.balance || 0))),
    };
  }

  const result = await applyUserBalanceDelta(senderNumber, -debit, {
    ...metadata,
    strict: Boolean(metadata.strict),
  });

  return {
    ok: result.ok && Math.abs(result.deltaApplied || 0) > 0,
    applied: result.applied,
    duplicate: result.duplicate,
    insufficient: result.insufficient,
    user: result.user,
    usedBalance: Math.max(0, Math.abs(result.deltaApplied || 0)),
    balanceBefore: result.balanceBefore,
    balanceAfter: result.balanceAfter,
  };
}

function findOrderByAnyRef(ref) {
  const key = String(ref || '').trim();
  if (!key || !runtime.state) return null;
  if (runtime.state.orders[key]) return runtime.state.orders[key];

  return (
    Object.values(runtime.state.orders).find(
      (order) =>
        order?.localOrderId === key ||
        order?.deposit?.reffId === key ||
        order?.transaction?.reffId === key ||
        order?.deposit?.payId === key
    ) || null
  );
}

function rememberProcessedEvent(eventId) {
  if (!eventId) return;
  const list = runtime.state.webhook.processedEvents;
  if (!list.includes(eventId)) list.push(eventId);
  while (list.length > 300) list.shift();
  runtime.state.webhook.lastEventId = eventId;
}

function isProcessedEvent(eventId) {
  return Boolean(eventId && runtime.state?.webhook?.processedEvents?.includes(eventId));
}

async function writeCacheFile(filepath, data) {
  await ensureBaseFiles();
  await fs.writeFile(filepath, JSON.stringify(data, null, 2));
}

async function readCacheFile(filepath) {
  if (!existsSync(filepath)) return null;
  const raw = await fs.readFile(filepath, 'utf8');
  return safeJsonParse(raw, null);
}

async function flowixFetch(pathname, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FLOWIX.apiTimeoutMs);
  const url = pathname.startsWith('http') ? pathname : `${FLOWIX.baseUrl}${pathname}`;

  try {
    const response = await fetch(url, {
      method: options.method || 'GET',
      headers: {
        api_key: FLOWIX.apiKey,
        merchant_id: FLOWIX.merchantId,
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const rawText = await response.text();
    const json = safeJsonParse(rawText, null);

    if (!response.ok || !json?.success) {
      const msg = json?.message || `HTTP ${response.status}`;
      const error = new Error(msg);
      error.status = response.status;
      error.response = json;
      throw error;
    }

    return json;
  } finally {
    clearTimeout(timeout);
  }
}


function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isFlowixRateLimitError(error) {
  const message = String(error?.response?.message || error?.message || '').toLowerCase();
  return (
    error?.status === 429 ||
    message.includes('too many api requests') ||
    message.includes('too many requests') ||
    message.includes('rate limit') ||
    message.includes('try again after')
  );
}

function getRetryDelayMsFromMessage(message) {
  const text = String(message || '').toLowerCase();
  const secondMatch = text.match(/after\s+(\d+)\s*second/);
  if (secondMatch) return Math.max(5_000, Number(secondMatch[1]) * 1_000);
  const minuteMatch = text.match(/after\s+(\d+)\s*minute/);
  if (minuteMatch) return Math.max(60_000, Number(minuteMatch[1]) * 60_000);
  if (text.includes('1 minute')) return 60_000;
  return 60_000;
}

function getDepositRetryDelayMs(error, attempt = 0) {
  const baseDelay = getRetryDelayMsFromMessage(error?.response?.message || error?.message || '');
  const exponential = Math.min(5 * 60_000, baseDelay * Math.max(1, 1 + attempt));
  return exponential;
}

function scheduleDepositRetry(order, error, source = 'system') {
  order.depositRetry ||= {
    attempts: 0,
    retryAt: null,
    lastError: '',
    scheduledAt: null,
    notified: false,
  };

  const nextAttempt = Math.max(1, Number(order.depositRetry.attempts || 0) + 1);
  const delayMs = getDepositRetryDelayMs(error, nextAttempt - 1);
  const retryAtIso = new Date(Date.now() + delayMs).toISOString();

  order.depositRetry = {
    attempts: nextAttempt,
    retryAt: retryAtIso,
    lastError: String(error?.response?.message || error?.message || 'Rate limit Flowix'),
    scheduledAt: nowIso(),
    lastSource: source,
    notified: false,
  };

  order.status = 'awaiting_payment_retry';
  order.deposit.status = 'retry_scheduled';
  order.deposit.lastCheckedAt = nowIso();
  order.updatedAt = nowIso();

  return order.depositRetry;
}

async function resolveRemoteImageToBuffer(imageSource) {
  const raw = String(imageSource || '').trim();
  if (!raw) return null;

  if (/^data:image\//i.test(raw)) {
    const [, encoded = ''] = raw.split(',', 2);
    if (!encoded) return null;
    return Buffer.from(encoded, 'base64');
  }

  if (!/^https?:\/\//i.test(raw)) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FLOWIX.apiTimeoutMs);
  try {
    const response = await fetch(raw, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const arr = await response.arrayBuffer();
    return Buffer.from(arr);
  } finally {
    clearTimeout(timeout);
  }
}

async function buildDepositQrPayload(order, caption) {
  if (order?.deposit?.qrString) {
    const qrBuffer = await QRCode.toBuffer(order.deposit.qrString, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 900,
    });
    return { image: qrBuffer, caption };
  }

  if (order?.deposit?.qrImage) {
    const remoteBuffer = await resolveRemoteImageToBuffer(order.deposit.qrImage).catch(() => null);
    if (remoteBuffer) return { image: remoteBuffer, caption };
  }

  return null;
}

async function flowixGetHealth() {
  return flowixFetch('/health');
}

async function flowixUpdateWebhook(webhookUrl) {
  return flowixFetch('/profile', {
    method: 'POST',
    body: { action: 'update_webhook', webhook_url: webhookUrl },
  });
}

async function getDepositMethods(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && runtime.depositMethodCache && runtime.depositMethodCache.expiresAt > now) {
    return runtime.depositMethodCache.data;
  }

  try {
    const json = await flowixFetch('/deposit');
    runtime.depositMethodCache = {
      fetchedAt: now,
      expiresAt: now + FLOWIX.depositCacheTtlMs,
      data: Array.isArray(json.data) ? json.data : [],
      source: 'api',
    };
    await writeCacheFile(FLOWIX.paymentMethodCacheFile, runtime.depositMethodCache);
    return runtime.depositMethodCache.data;
  } catch (error) {
    const cached = await readCacheFile(FLOWIX.paymentMethodCacheFile);
    if (cached?.data?.length) {
      runtime.depositMethodCache = cached;
      return cached.data;
    }
    throw error;
  }
}

function resolveQrisMethod(methods, amount) {
  const list = Array.isArray(methods) ? methods : [];
  const candidates = list.filter((item) => {
    const code = upper(item?.code);
    const name = String(item?.name || '').toLowerCase();
    const type = String(item?.type || '').toLowerCase();
    const isQris = code.includes('QRIS') || name.includes('qris') || type.includes('qris');
    if (!isQris) return false;

    const min = Number(item?.min_amount || 0);
    const max = Number(item?.max_amount || 0);
    const minPass = !min || amount >= min;
    const maxPass = !max || amount <= max;
    return minPass && maxPass;
  });

  if (!candidates.length) return null;

  candidates.sort((a, b) => {
    const aFlat = Number(a?.fee_flat || 0);
    const bFlat = Number(b?.fee_flat || 0);
    const aPercent = Number(a?.fee_percent || 0);
    const bPercent = Number(b?.fee_percent || 0);
    return aFlat + aPercent - (bFlat + bPercent);
  });

  return candidates[0];
}

async function createDeposit(amount, methodCode) {
  return flowixFetch('/deposit', {
    method: 'POST',
    body: { amount, method_code: methodCode, fee_by_customer: true },
  });
}

async function cancelDepositRemote(reffId) {
  const ref = String(reffId || '').trim();
  if (!ref) throw new Error('reff_id deposit tidak valid.');

  return flowixFetch(`/deposit/${encodeURIComponent(ref)}/cancel`, {
    method: 'POST',
    body: {},
  });
}

async function getDepositStatus(reffId) {
  return flowixFetch(`/deposit/${encodeURIComponent(reffId)}`);
}

async function getProductCategory(category) {
  return flowixFetch(`/product?category=${encodeURIComponent(category)}`);
}

async function createTransaction(body) {
  return flowixFetch('/product', { method: 'POST', body });
}

async function getTransactionStatus(reffId) {
  return flowixFetch(`/product/${encodeURIComponent(reffId)}`);
}

async function checkGameId(body) {
  return flowixFetch('/game/check-id', { method: 'POST', body });
}

async function getAllProducts(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && runtime.productCache && runtime.productCache.expiresAt > now) {
    return runtime.productCache;
  }

  try {
    const categoryResults = await Promise.all(
      KNOWN_CATEGORIES.map(async (category) => {
        const json = await getProductCategory(category);
        return { category, data: Array.isArray(json.data) ? json.data : [] };
      })
    );

    const built = buildProductCache(categoryResults, now, 'api');
    runtime.productCache = built;
    await writeCacheFile(FLOWIX.productCacheFile, built);
    return built;
  } catch (error) {
    const cached = await readCacheFile(FLOWIX.productCacheFile);
    if (cached?.products?.length) {
      runtime.productCache = cached;
      return cached;
    }
    throw error;
  }
}

function buildProductCache(categoryResults, now = Date.now(), source = 'api') {
  const providers = {};
  const products = [];
  const productByCode = {};

  for (const categoryResult of categoryResults) {
    for (const item of categoryResult.data) {
      const originalPrice = Number(item.price || 0);
      const sellingPrice = applyProfitToBasePrice(originalPrice);
      const product = {
        code: upper(item.code),
        name: safeString(item.name),
        brand: safeString(item.brand),
        status: safeString(item.status),
        basePrice: originalPrice,
        originalPrice,
        price: sellingPrice,
        profitAmount: Math.max(0, sellingPrice - originalPrice),
        profitPercent: BUSINESS.profitPercent,
        category: categoryResult.category,
      };

      product.isActive = isActiveStatus(product.status);
      product.providerCode = deriveProviderCode(product.brand);
      product.providerName = product.brand;
      product.providerKey = normalizeKey(product.providerCode);

      products.push(product);
      productByCode[product.code] = product;

      const providerId = `${categoryResult.category}:${product.providerCode}`;
      if (!providers[providerId]) {
        providers[providerId] = {
          id: providerId,
          category: categoryResult.category,
          providerCode: product.providerCode,
          providerName: product.providerName,
          providerAliases: buildProviderAliases(product.providerCode, product.providerName),
          products: [],
          activeCount: 0,
          minPrice: Number.POSITIVE_INFINITY,
          maxPrice: 0,
        };
      }

      providers[providerId].products.push(product);
      if (product.isActive) {
        providers[providerId].activeCount += 1;
        providers[providerId].minPrice = Math.min(providers[providerId].minPrice, product.price);
        providers[providerId].maxPrice = Math.max(providers[providerId].maxPrice, product.price);
      }
    }
  }

  const providerList = Object.values(providers)
    .map((provider) => ({
      ...provider,
      products: provider.products.sort((a, b) => a.price - b.price || a.code.localeCompare(b.code)),
      minPrice: Number.isFinite(provider.minPrice) ? provider.minPrice : 0,
    }))
    .sort((a, b) => a.providerCode.localeCompare(b.providerCode));

  return {
    fetchedAt: now,
    expiresAt: now + FLOWIX.productCacheTtlMs,
    source,
    categories: categoryResults.reduce((acc, item) => {
      acc[item.category] = item.data.length;
      return acc;
    }, {}),
    providers: providerList,
    products,
    productByCode,
  };
}

function findProvider(input, cache) {
  const needle = normalizeKey(input);
  return (
    cache.providers.find(
      (provider) =>
        provider.providerCode.toLowerCase() === String(input || '').trim().toLowerCase() ||
        provider.providerAliases.includes(needle)
    ) || null
  );
}

function findProductOrProvider(code, cache) {
  const raw = String(code || '').trim();
  const exactProduct = cache.productByCode[upper(raw)];
  if (exactProduct) return { type: 'product', product: exactProduct };

  const provider = findProvider(raw, cache);
  if (provider) return { type: 'provider', provider };

  return null;
}

function scoreSearchMatch(textValue, queryValue) {
  const text = normalizeKey(textValue).replace(/-/g, ' ');
  const query = normalizeKey(queryValue).replace(/-/g, ' ');
  if (!text || !query) return 0;
  if (text === query) return 100;
  if (text.startsWith(query)) return 85;
  if (text.includes(query)) return 70;

  const queryWords = query.split(/\s+/).filter(Boolean);
  if (!queryWords.length) return 0;

  let score = 0;
  for (const word of queryWords) {
    if (text === word) score += 60;
    else if (text.startsWith(word)) score += 35;
    else if (text.includes(word)) score += 20;
  }
  return score;
}

function searchProvidersAndProducts(query, cache, options = {}) {
  const limitProviders = Math.max(1, Number(options.limitProviders || 12));
  const limitProducts = Math.max(1, Number(options.limitProducts || 20));
  const rawQuery = String(query || '').trim();
  const normalizedQuery = normalizeKey(rawQuery);
  if (!normalizedQuery) return { providers: [], products: [] };

  const providers = cache.providers
    .map((provider) => {
      const score = Math.max(
        scoreSearchMatch(provider.providerCode, rawQuery),
        scoreSearchMatch(provider.providerName, rawQuery),
        ...provider.providerAliases.map((alias) => scoreSearchMatch(alias, rawQuery))
      );
      return { provider, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || b.provider.activeCount - a.provider.activeCount || a.provider.providerCode.localeCompare(b.provider.providerCode))
    .slice(0, limitProviders)
    .map((item) => item.provider);

  const products = cache.products
    .map((product) => {
      const score = Math.max(
        scoreSearchMatch(product.code, rawQuery),
        scoreSearchMatch(product.name, rawQuery),
        scoreSearchMatch(product.brand, rawQuery),
        scoreSearchMatch(product.providerCode, rawQuery),
        scoreSearchMatch(product.providerName, rawQuery)
      );
      return { product, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => {
      const activeScore = Number(Boolean(b.product.isActive)) - Number(Boolean(a.product.isActive));
      return b.score - a.score || activeScore || a.product.price - b.product.price || a.product.code.localeCompare(b.product.code);
    })
    .slice(0, limitProducts)
    .map((item) => item.product);

  return { providers, products };
}

function renderSearchResults(query, results, primaryPrefix = '/') {
  const lines = [];
  const providers = results?.providers || [];
  const products = results?.products || [];

  lines.push('╭━━━〔 🔎 HASIL PENCARIAN 🔎 〕━━━╮');
  lines.push(`┃ 🔤 Keyword : ${truncate(query, 28)}`);
  lines.push(`┃ 🏷️ Provider : ${providers.length}`);
  lines.push(`┃ 📦 Produk   : ${products.length}`);
  lines.push('╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯');
  lines.push('');

  if (!providers.length && !products.length) {
    lines.push('❌ Tidak ada provider atau produk yang cocok.');
    lines.push('');
    lines.push('💡 Coba kata kunci lain, misalnya:');
    lines.push(`• ${primaryPrefix}cari ml`);
    lines.push(`• ${primaryPrefix}cari mobile legends`);
    lines.push(`• ${primaryPrefix}cari dana`);
    lines.push(`• ${primaryPrefix}cari followers instagram`);
    return lines.join('\n');
  }

  if (providers.length) {
    lines.push('🏷️ *PROVIDER COCOK*');
    lines.push('━━━━━━━━━━━━━━━━━━━━');
    for (const provider of providers) {
      lines.push(`• *${provider.providerCode}* — ${truncate(provider.providerName, 58)}`);
      lines.push(`  📦 ${provider.activeCount} produk • start ${formatRupiah(provider.minPrice || 0)}`);
    }
    lines.push('');
  }

  if (products.length) {
    lines.push('📦 *PRODUK COCOK*');
    lines.push('━━━━━━━━━━━━━━━━━━━━');
    for (const product of products) {
      lines.push(`• *${product.code}* — ${truncate(product.name, 58)}`);
      lines.push(`  🏷️ ${product.providerCode} • 💰 ${formatRupiah(product.price)}${product.isActive ? '' : ' • OFF'}`);
    }
  }

  return lines.join('\n');
}

function validateTargetByCategory(product, parsedTarget) {
  if (!product) return { ok: false, message: '❌ Produk tidak ditemukan.' };

  const target = String(parsedTarget?.target || '').trim();
  const zone = String(parsedTarget?.zone || '').trim();
  const emailTarget = isValidEmail(target);
  const urlTarget = looksLikeUrl(target);
  const emailCapable = isEmailCapableProduct(product);

  if (!target) {
    return { ok: false, message: '⚠️ Target atau nomor tujuan wajib diisi.' };
  }

  if (product.category === 'prepaid') {
    if (!isLikelyPhoneNumber(target)) {
      return { ok: false, message: '⚠️ Target produk prepaid harus berupa nomor HP valid 8–16 digit.' };
    }
    const normalizedPhone = normalizePhoneTarget(target);
    return { ok: true, normalizedTarget: normalizedPhone, target: normalizedPhone, zone: '' };
  }

  if (product.category === 'game') {
    if (emailCapable && emailTarget) {
      return { ok: true, normalizedTarget: target.toLowerCase(), target: target.toLowerCase(), zone: '' };
    }

    if (!isLikelyGameId(target)) {
      return {
        ok: false,
        message: `⚠️ Target untuk produk ini tidak sesuai.

Gunakan *${getTargetHintForProduct(product)}* yang valid.${
          emailCapable ? `
Contoh: /order ${product.code} email@gmail.com` : ''
        }`,
      };
    }

    if (PROVIDERS_REQUIRING_ZONE.has(product.providerCode) && !zone) {
      return {
        ok: false,
        message: `⚠️ Produk *${product.providerCode}* wajib menggunakan Zone ID.

Contoh: /order ${product.code} 12345678 (5421)`,
      };
    }

    const normalizedGameId = normalizeDigits(target) || target;
    return {
      ok: true,
      normalizedTarget: zone ? `${normalizedGameId} (${zone})` : `${normalizedGameId}`,
      target: normalizedGameId,
      zone,
    };
  }

  if (product.category === 'sosmed') {
    if (emailCapable && emailTarget) {
      return { ok: true, normalizedTarget: target.toLowerCase(), target: target.toLowerCase(), zone: '' };
    }

    if (urlTarget || target.length >= 5) {
      return { ok: true, normalizedTarget: target, target, zone: '' };
    }

    return { ok: false, message: '⚠️ Target produk sosmed minimal 5 karakter, bisa berupa username atau link.' };
  }

  if (emailTarget) {
    return { ok: true, normalizedTarget: target.toLowerCase(), target: target.toLowerCase(), zone: '' };
  }

  return { ok: true, normalizedTarget: target, target, zone: '' };
}

async function maybeCheckGameAccount(product, normalizedTarget, zone) {
  const code = GAME_CHECK_CODE_MAP[product.providerCode];
  if (!code || product.category !== 'game') return { checked: false };
  if (isEmailCapableProduct(product) && isValidEmail(normalizedTarget)) return { checked: false };
  if (looksLikeUrl(normalizedTarget)) return { checked: false };

  const json = await checkGameId({
    code,
    target: normalizedTarget,
    ...(zone ? { additional_target: zone } : {}),
  });

  return {
    checked: true,
    playerName: json?.data?.player_name || null,
    requestDetails: json?.data?.request_details || null,
  };
}

function resolveGameCheckCode(input) {
  const normalized = normalizeKey(input);
  if (!normalized) return null;
  return GAME_CHECK_ALIAS_MAP[normalized] || null;
}

function categoryMeta(category) {
  if (category === 'game') return { emoji: '🎮', label: 'Game' };
  if (category === 'sosmed') return { emoji: '📈', label: 'Sosmed' };
  return { emoji: '💳', label: 'Prepaid' };
}

function renderMenuCard(cache, categoryFilter = null) {
  const categories = categoryFilter ? [categoryFilter] : KNOWN_CATEGORIES;
  const lines = [];
  const totalProviders = cache.providers.filter((p) => p.activeCount > 0).length;
  const totalProducts = cache.products.filter((p) => p.isActive).length;

  lines.push('╭━━━〔 ✨ FLOWIX DIGITAL STORE ✨ 〕━━━╮');
  lines.push(`┃ 🧾 Pembayaran : QRIS + Saldo Internal`);
  lines.push(`┃ 🛰️ Data       : ${cache.source === 'api' ? 'API Live' : 'Cache Lokal'}`);
  lines.push(`┃ ⚙️ Mode       : Otomatis • Real-time • Aman`);
  lines.push('╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯');
  lines.push('');

  for (const category of categories) {
    const meta = categoryMeta(category);
    const providers = cache.providers
      .filter((item) => item.category === category && item.activeCount > 0)
      .sort((a, b) => a.providerCode.localeCompare(b.providerCode));

    lines.push(`${meta.emoji} *${meta.label.toUpperCase()} PROVIDERS*`);
    lines.push('━━━━━━━━━━━━━━━━━━━━');

    if (!providers.length) {
      lines.push('• Belum ada provider aktif di kategori ini.');
      lines.push('');
      continue;
    }

    for (const provider of providers) {
      const minPrice = provider.minPrice ? formatRupiah(provider.minPrice) : '-';
      lines.push(`• *${provider.providerCode}* — ${truncate(provider.providerName, 64)}`);
      lines.push(`  📦 ${provider.activeCount} produk • start ${minPrice}`);
    }
    lines.push('');
  }

  lines.push('📊 *RINGKASAN TOKO*');
  lines.push(`• Provider aktif : *${totalProviders}*`);
  lines.push(`• Produk aktif   : *${totalProducts}*`);

  return lines.join('\n');
}

function renderQuickCommands(primaryPrefix = '/') {
  return [
    '⚡ *PANDUAN CEPAT PENGGUNAAN*',
    '',
    '📦 Jelajahi Produk:',
    `• ${primaryPrefix}produk ML`,
    `• ${primaryPrefix}cari mobile legends`,
    '',
    '🛒 Buat Pesanan QRIS:',
    `• ${primaryPrefix}order ML5 12345678 (5421)`,
    `• ${primaryPrefix}order DANA10 081234567890`,
    '',
    '💼 Buat Pesanan Pakai Saldo:',
    `• ${primaryPrefix}order ML5 12345678 (5421) saldo`,
    `• ${primaryPrefix}order DANA10 081234567890 saldo`,
    '',
    '📊 Pantau Transaksi:',
    `• ${primaryPrefix}status ORD-XXXX`,
    `• ${primaryPrefix}cancel ORD-XXXX`,
    '',
    '💼 Informasi Akun:',
    `• ${primaryPrefix}saldo`,
    `• ${primaryPrefix}akun`,
  ].join('\n');
}

function renderOrderGuide(primaryPrefix = '/') {
  return [
    '📝 *PANDUAN ORDER*',
    '',
    '1) *Order biasa / QRIS*',
    `• ${primaryPrefix}order <kode_produk> <target>`,
    `• Contoh: ${primaryPrefix}order DANA10 081234567890`,
    '',
    '2) *Order pakai saldo internal*',
    `• Tambahkan kata *saldo* di paling akhir`,
    `• ${primaryPrefix}order <kode_produk> <target> saldo`,
    `• Contoh: ${primaryPrefix}order GOPAY5 081234567890 saldo`,
    '',
    '3) *Cek & kelola transaksi*',
    `• ${primaryPrefix}status ORD-XXXX`,
    `• ${primaryPrefix}cancel ORD-XXXX`,
    '',
    'ℹ️ Jika *tanpa kata saldo*, bot akan membuat deposit *QRIS*.',
    'ℹ️ Jika *pakai saldo*, saldo harus cukup untuk menutup total order.',
  ].join('\n');
}

function renderOwnerQuickCommands(primaryPrefix = '/') {
  return [
    '🛡️ *OWNER QUICK COMMAND*',
    `${primaryPrefix}admin`,
    `${primaryPrefix}income`,
    `${primaryPrefix}users`,
    `${primaryPrefix}cache`,
    `${primaryPrefix}reset`,
  ].join('\n');
}

function renderProviderProducts(provider) {
  const activeProducts = provider.products.filter((item) => item.isActive);
  const pages = chunkArray(activeProducts, MAX_PRODUCTS_PER_MESSAGE);

  if (!pages.length) {
    return [`📦 *${provider.providerCode} — ${provider.providerName}*

Belum ada produk aktif saat ini.`];
  }

  return pages.map((items, index) => {
    const lines = [];
    lines.push(`╭━━━〔 📦 ${provider.providerCode} • ${truncate(provider.providerName, 26)} 〕━━━╮`);
    lines.push(`┃ 🗂️ Kategori : ${provider.category}`);
    lines.push(`┃ ✅ Aktif    : ${activeProducts.length} produk`);
    if (pages.length > 1) lines.push(`┃ 📄 Halaman  : ${index + 1}/${pages.length}`);
    lines.push('╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯');
    lines.push('');
    items.forEach((product) => {
      lines.push(`🔹 *${product.code}*`);
      lines.push(`   ${truncate(product.name, 84)}`);
      lines.push(`   💰 Harga ${formatRupiah(product.price)}`);
    });
    return lines.join('\n');
  });
}

function renderProviderInstruction(provider, primaryPrefix = '/') {
  const sampleCode = provider.products.find((p) => p.isActive)?.code || provider.providerCode;
  const sampleProduct = provider.products.find((p) => p.isActive) || provider.products[0] || null;
  const sampleTarget =
    sampleProduct && isEmailCapableProduct(sampleProduct)
      ? 'email@gmail.com'
      : provider.category === 'game'
        ? '12345678 (5421)'
        : provider.category === 'prepaid'
          ? '081234567890'
          : 'https://contoh.link/username';

  return [
    '📝 *CONTOH PEMAKAIAN*',
    `${primaryPrefix}order ${sampleCode} ${sampleTarget}`,
    `${primaryPrefix}tp ${sampleCode} ${sampleTarget}`,
  ].join('\n');
}

function renderOrderCaption(order) {
  const lines = [];
  lines.push('╭━━━〔 🧾 PAYMENT INSTRUCTION 🧾 〕━━━╮');
  lines.push(`┃ 🆔 Ref        : ${order.localOrderId}`);
  lines.push(`┃ 📦 Produk     : ${truncate(order.product.name || '-', 28)}`);
  lines.push(`┃ 🔖 Kode       : ${safeString(order.product.code)}`);
  lines.push(`┃ 🏷️ Provider   : ${truncate(order.product.providerName || order.product.providerCode || '-', 28)}`);
  lines.push(`┃ 🗂️ Kategori   : ${truncate(order.product.category || '-', 28)}`);
  lines.push(`┃ 🎯 Target     : ${truncate(order.target.normalized || '-', 28)}`);
  if (order.gameCheck?.playerName) lines.push(`┃ 👤 Nickname   : ${truncate(order.gameCheck.playerName, 28)}`);
  lines.push(`┃ 💳 Metode     : ${order.paymentFlow?.usedBalance > 0 ? 'Saldo + QRIS' : 'QRIS'}`);
  if (order.paymentFlow?.usedBalance > 0) lines.push(`┃ 💼 Saldo pakai: ${formatRupiah(order.paymentFlow.usedBalance)}`);
  lines.push(`┃ 💰 Tagihan    : ${formatRupiah(order.deposit.amountTotal || order.remainingAmount || order.amount)}`);
  lines.push(`┃ ⏳ Expired    : ${order.deposit.expiredAt ? toJakarta(order.deposit.expiredAt) : '-'}`);
  lines.push('╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯');
  lines.push('');
  lines.push('✨ Silakan selesaikan pembayaran melalui QRIS di atas.');
  lines.push('🔐 Sistem akan memproses pesanan secara otomatis setelah pembayaran terverifikasi.');
  lines.push('📩 Detail hasil transaksi akan dikirim setelah order berhasil diproses.');
  return lines.join('\n');
}

function renderStatus(order) {
  return [
    '╭━━━〔 📊 ORDER STATUS 📊 〕━━━╮',
    `┃ 🆔 Ref Local : ${order.localOrderId}`,
    `┃ 📌 Status    : ${safeString(order.status)}`,
    `┃ 📦 Produk    : ${order.product.code} • ${truncate(order.product.name, 34)}`,
    `┃ 🎯 Target    : ${order.target.normalized}`,
    `┃ 💰 Tagihan   : ${formatRupiah(order.amount)}`,
    `┃ 🕒 Dibuat    : ${toJakarta(order.createdAt)}`,
    `┃ 🛠️ Update    : ${toJakarta(order.updatedAt || order.createdAt)}`,
    '╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯',
    '',
    '💳 *PEMBAYARAN*',
    `• Metode        : ${order.paymentFlow?.source || '-'}`,
    `• Saldo dipakai : ${formatRupiah(order.paymentFlow?.usedBalance || 0)}`,
    `• QRIS dibayar  : ${formatRupiah(order.paymentFlow?.usedDeposit || order.deposit?.amountReceived || 0)}`,
    `• Refund saldo  : ${formatRupiah(order.paymentFlow?.refundedToBalance || 0)}`,
    '',
    '🏦 *DEPOSIT*',
    `• Ref           : ${safeString(order.deposit?.reffId)}`,
    `• Status        : ${safeString(order.deposit?.status)}`,
    `• Total         : ${formatRupiah(order.deposit?.amountTotal || order.remainingAmount || order.amount)}`,
    `• Expired       : ${order.deposit?.expiredAt ? toJakarta(order.deposit.expiredAt) : '-'}`,
    '',
    '🛒 *TRANSAKSI*',
    `• Ref           : ${safeString(order.transaction?.reffId)}`,
    `• Status        : ${safeString(order.transaction?.status)}`,
    `• SN            : ${safeString(order.transaction?.sn)}`,
    `• Catatan       : ${safeString(order.transaction?.note)}`,
    order.depositRetry?.retryAt ? '' : '',
    order.depositRetry?.retryAt ? '🔁 *RETRY DEPOSIT*' : '',
    order.depositRetry?.retryAt ? `• Attempt       : ${Math.max(0, Number(order.depositRetry?.attempts || 0))}` : '',
    order.depositRetry?.retryAt ? `• Retry at      : ${toJakarta(order.depositRetry.retryAt)}` : '',
    order.depositRetry?.retryAt ? `• Error         : ${safeString(order.depositRetry?.lastError)}` : '',
  ].filter(Boolean).join('\n');
}

function renderStatusFull(order) {
  return [
    '╭━━━〔 🛡️ ORDER STATUS LENGKAP 🛡️ 〕━━━╮',
    `┃ 🆔 Ref Local : ${order.localOrderId}`,
    `┃ 📌 Status    : ${safeString(order.status)}`,
    `┃ 📦 Produk    : ${order.product.code} • ${truncate(order.product.name, 34)}`,
    `┃ 🎯 Target    : ${order.target.normalized}`,
    `┃ 💰 Harga jual: ${formatRupiah(order.amount)}`,
    `┃ 🧱 Harga modal: ${formatRupiah(computeOrderBaseCost(order))}`,
    `┃ 💹 Profit    : ${formatRupiah(computeOrderProfit(order))}`,
    `┃ 🕒 Dibuat    : ${toJakarta(order.createdAt)}`,
    `┃ 🛠️ Update    : ${toJakarta(order.updatedAt || order.createdAt)}`,
    '╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯',
    '',
    '💳 *PEMBAYARAN*',
    `• Metode        : ${order.paymentFlow?.source || '-'}`,
    `• Saldo dipakai : ${formatRupiah(order.paymentFlow?.usedBalance || 0)}`,
    `• QRIS dibayar  : ${formatRupiah(order.paymentFlow?.usedDeposit || order.deposit?.amountReceived || 0)}`,
    `• Refund saldo  : ${formatRupiah(order.paymentFlow?.refundedToBalance || 0)}`,
    '',
    '🏦 *DEPOSIT*',
    `• Ref           : ${safeString(order.deposit?.reffId)}`,
    `• Status        : ${safeString(order.deposit?.status)}`,
    `• Total         : ${formatRupiah(order.deposit?.amountTotal || order.remainingAmount || order.amount)}`,
    `• Expired       : ${order.deposit?.expiredAt ? toJakarta(order.deposit.expiredAt) : '-'}`,
    '',
    '🛒 *TRANSAKSI*',
    `• Ref           : ${safeString(order.transaction?.reffId)}`,
    `• Status        : ${safeString(order.transaction?.status)}`,
    `• Harga modal   : ${formatRupiah(order.transaction?.price || computeOrderBaseCost(order))}`,
    `• SN            : ${safeString(order.transaction?.sn)}`,
    `• Catatan       : ${safeString(order.transaction?.note)}`,
    order.depositRetry?.retryAt ? '' : '',
    order.depositRetry?.retryAt ? '🔁 *RETRY DEPOSIT*' : '',
    order.depositRetry?.retryAt ? `• Attempt       : ${Math.max(0, Number(order.depositRetry?.attempts || 0))}` : '',
    order.depositRetry?.retryAt ? `• Retry at      : ${toJakarta(order.depositRetry.retryAt)}` : '',
    order.depositRetry?.retryAt ? `• Error         : ${safeString(order.depositRetry?.lastError)}` : '',
  ].filter(Boolean).join('\n');
}

function renderGameCheckResult(code, target, additionalTarget, result) {
  const requirement = GAME_CHECK_REQUIREMENTS[code] || {
    label: code,
    needsAdditionalTarget: false,
    additionalLabel: '',
  };

  return [
    '╭━━━〔 🎮 GAME ID CHECK 🎮 〕━━━╮',
    `┃ 🕹️ Game      : ${requirement.label}`,
    `┃ 🎯 Target    : ${safeString(target)}`,
    requirement.needsAdditionalTarget ? `┃ 🧩 ${truncate(requirement.additionalLabel || 'Additional', 10)} : ${safeString(additionalTarget)}` : '',
    `┃ 👤 Nickname  : ${safeString(result?.data?.player_name, '-')}`,
    `┃ 📌 Status    : Valid ✅`,
    '╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯',
    '',
    'ℹ️ Target game valid dan siap dipakai untuk transaksi.',
  ].filter(Boolean).join('\n');
}

function renderBalanceCard(user) {
  return [
    '╭━━━〔 💼 SALDO PELANGGAN 💼 〕━━━╮',
    `┃ 📱 Nomor   : ${user.phone}`,
    `┃ 👤 Nama    : ${safeString(user.name)}`,
    `┃ 💰 Saldo   : ${formatRupiah(user.balance)}`,
    `┃ 🧾 Order   : ${user.totalOrders || 0}`,
    `┃ ✅ Sukses  : ${user.totalSuccess || 0}`,
    `┃ ❌ Gagal   : ${user.totalFailed || 0}`,
    '╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯',
  ].join('\n');
}

function renderAccountCard(user) {
  return [
    '╭━━━〔 👤 PROFIL PELANGGAN 👤 〕━━━╮',
    `┃ 📱 Nomor      : ${user.phone}`,
    `┃ 🪪 Nama       : ${safeString(user.name)}`,
    `┃ ✅ Terdaftar  : ${user.isRegistered ? 'Ya' : 'Belum'}`,
    `┃ 🗓️ Registered : ${user.registeredAt ? toJakarta(user.registeredAt) : '-'}`,
    `┃ 💼 Saldo      : ${formatRupiah(user.balance)}`,
    `┃ 🧾 Total      : ${user.totalOrders || 0}`,
    `┃ 🏆 Sukses     : ${user.totalSuccess || 0}`,
    `┃ 🧨 Gagal      : ${user.totalFailed || 0}`,
    `┃ 🔁 Refund     : ${formatRupiah(user.totalRefunds || 0)}`,
    `┃ 💸 Deposit    : ${formatRupiah(user.totalDeposits || 0)}`,
    `┃ 💳 Belanja    : ${formatRupiah(user.totalSpent || 0)}`,
    `┃ 🕒 Last order : ${user.lastOrderAt ? toJakarta(user.lastOrderAt) : '-'}`,
    '╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯',
  ].join('\n');
}

function summarizeBusinessMetrics(orders = []) {
  const summary = {
    successOrders: 0,
    failedOrders: 0,
    totalOrders: 0,
    grossRevenue: 0,
    totalBaseCost: 0,
    totalProfit: 0,
    refundedToBalance: 0,
  };

  for (const order of orders) {
    summary.totalOrders += 1;
    if (String(order?.status || '').toLowerCase() === 'success') {
      summary.successOrders += 1;
      summary.grossRevenue += computeOrderSellingAmount(order);
      summary.totalBaseCost += computeOrderBaseCost(order);
      summary.totalProfit += computeOrderProfit(order);
    } else if (String(order?.status || '').toLowerCase() === 'failed') {
      summary.failedOrders += 1;
      summary.refundedToBalance += Math.max(0, Number(order?.paymentFlow?.refundedToBalance || 0));
    }
  }

  return summary;
}

function filterOrdersByPeriod(orders, period = 'all') {
  if (period === 'all') return orders;
  const nowKeys = getPeriodKeys(new Date());
  return orders.filter((order) => {
    const completed = orderCompletedAt(order);
    if (!completed) return false;
    const keys = getPeriodKeys(new Date(completed));
    if (period === 'today') return keys.day === nowKeys.day;
    if (period === 'week') return keys.week === nowKeys.week;
    if (period === 'month') return keys.month === nowKeys.month;
    return true;
  });
}

function renderAdminDashboard(state, users) {
  const allOrders = Object.values(state.orders || {});
  const today = summarizeBusinessMetrics(filterOrdersByPeriod(allOrders, 'today'));
  const week = summarizeBusinessMetrics(filterOrdersByPeriod(allOrders, 'week'));
  const month = summarizeBusinessMetrics(filterOrdersByPeriod(allOrders, 'month'));

  return [
    '╭━━━〔 🛡️ OWNER DASHBOARD 🛡️ 〕━━━╮',
    `┃ 📈 Profit env   : ${formatPercent(BUSINESS.profitPercent)}`,
    `┃ 👥 Total user   : ${Object.keys(users.users || {}).length}`,
    `┃ 🧾 Total order  : ${allOrders.length}`,
    `┃ ✅ Sukses hari  : ${today.successOrders}`,
    `┃ 💹 Profit hari  : ${formatRupiah(today.totalProfit)}`,
    `┃ ✅ Sukses minggu: ${week.successOrders}`,
    `┃ 💹 Profit minggu: ${formatRupiah(week.totalProfit)}`,
    `┃ ✅ Sukses bulan : ${month.successOrders}`,
    `┃ 💹 Profit bulan : ${formatRupiah(month.totalProfit)}`,
    '╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯',
  ].join('\n');
}

function renderIncomeReport(state) {
  const allOrders = Object.values(state.orders || {});
  const all = summarizeBusinessMetrics(allOrders);
  const today = summarizeBusinessMetrics(filterOrdersByPeriod(allOrders, 'today'));
  const week = summarizeBusinessMetrics(filterOrdersByPeriod(allOrders, 'week'));
  const month = summarizeBusinessMetrics(filterOrdersByPeriod(allOrders, 'month'));

  return [
    '📑 *LAPORAN PENDAPATAN*',
    '━━━━━━━━━━━━━━━━━━━━',
    `📈 Markup default : ${formatPercent(BUSINESS.profitPercent)}`,
    '',
    '🌞 *Hari ini*',
    `• Order sukses : ${today.successOrders}`,
    `• Omzet        : ${formatRupiah(today.grossRevenue)}`,
    `• Modal        : ${formatRupiah(today.totalBaseCost)}`,
    `• Profit       : ${formatRupiah(today.totalProfit)}`,
    '',
    '🗓️ *Minggu ini*',
    `• Order sukses : ${week.successOrders}`,
    `• Omzet        : ${formatRupiah(week.grossRevenue)}`,
    `• Modal        : ${formatRupiah(week.totalBaseCost)}`,
    `• Profit       : ${formatRupiah(week.totalProfit)}`,
    '',
    '🗓️ *Bulan ini*',
    `• Order sukses : ${month.successOrders}`,
    `• Omzet        : ${formatRupiah(month.grossRevenue)}`,
    `• Modal        : ${formatRupiah(month.totalBaseCost)}`,
    `• Profit       : ${formatRupiah(month.totalProfit)}`,
    '',
    '🏁 *Keseluruhan*',
    `• Total order  : ${all.totalOrders}`,
    `• Sukses       : ${all.successOrders}`,
    `• Gagal        : ${all.failedOrders}`,
    `• Omzet        : ${formatRupiah(all.grossRevenue)}`,
    `• Modal        : ${formatRupiah(all.totalBaseCost)}`,
    `• Profit       : ${formatRupiah(all.totalProfit)}`,
    `• Refund saldo : ${formatRupiah(all.refundedToBalance)}`,
  ].join('\n');
}

function renderUsersSummary(users) {
  const list = Object.values(users.users || {});
  const sortedBalance = [...list].sort((a, b) => Number(b.balance || 0) - Number(a.balance || 0)).slice(0, 8);
  const sortedSpend = [...list].sort((a, b) => Number(b.totalSpent || 0) - Number(a.totalSpent || 0)).slice(0, 8);
  const lines = [];
  lines.push('👥 *RINGKASAN USER*');
  lines.push('━━━━━━━━━━━━━━━━━━━━');
  lines.push(`• Total user terdaftar : ${list.length}`);
  lines.push(`• Total saldo tersimpan: ${formatRupiah(list.reduce((n, u) => n + Number(u.balance || 0), 0))}`);
  lines.push('');
  lines.push('💼 *Top saldo*');
  if (!sortedBalance.length) lines.push('• Belum ada data user.');
  for (const user of sortedBalance) {
    lines.push(`• ${user.phone} — ${formatRupiah(user.balance)} (${truncate(user.name, 18)})`);
  }
  lines.push('');
  lines.push('💳 *Top belanja*');
  if (!sortedSpend.length) lines.push('• Belum ada data transaksi.');
  for (const user of sortedSpend) {
    lines.push(`• ${user.phone} — ${formatRupiah(user.totalSpent || 0)} (${truncate(user.name, 18)})`);
  }
  return lines.join('\n');
}

function renderCacheSummary(cache, methods) {
  return [
    '🧠 *CACHE SUMMARY*',
    '━━━━━━━━━━━━━━━━━━━━',
    `• Source products : ${safeString(cache?.source, '-')}`,
    `• Provider aktif  : ${cache?.providers?.filter((p) => p.activeCount > 0).length || 0}`,
    `• Produk aktif    : ${cache?.products?.filter((p) => p.isActive).length || 0}`,
    `• Payment methods : ${methods?.length || 0}`,
    `• TTL products    : ${Math.round(FLOWIX.productCacheTtlMs / 60000)} menit`,
    `• TTL methods     : ${Math.round(FLOWIX.depositCacheTtlMs / 60000)} menit`,
  ].join('\n');
}
async function syncWebhookIfNeeded(force = false) {
  const baseUrl = String(process.env.BASE_URL || '').trim().replace(/\/+$/, '');
  if (!baseUrl) return { ok: false, skipped: true, reason: 'BASE_URL belum di-set.' };

  const now = Date.now();
  if (!force && runtime.lastWebhookSyncAt && now - runtime.lastWebhookSyncAt < FLOWIX.webhookSyncIntervalMs) {
    return { ok: true, skipped: true, reason: 'Webhook sync masih fresh.' };
  }

  const webhookUrl = `${baseUrl}${FLOWIX.webhookPath}`;
  await flowixUpdateWebhook(webhookUrl);
  runtime.lastWebhookSyncAt = now;
  return { ok: true, webhookUrl };
}

async function healthCheckIfNeeded(force = false) {
  const now = Date.now();
  if (!force && runtime.lastHealthCheckAt && now - runtime.lastHealthCheckAt < FLOWIX.healthCheckIntervalMs) {
    return { ok: runtime.healthOk, skipped: true, error: runtime.lastHealthError };
  }

  try {
    await flowixGetHealth();
    runtime.lastHealthCheckAt = now;
    runtime.healthOk = true;
    runtime.lastHealthError = null;
    return { ok: true };
  } catch (error) {
    runtime.lastHealthCheckAt = now;
    runtime.healthOk = false;
    runtime.lastHealthError = error.message;
    return { ok: false, error: error.message };
  }
}

async function createOrderRecord(payload) {
  await ensureStateLoaded();

  const order = {
    localOrderId: makeLocalOrderId(),
    roomId: payload.roomId,
    senderId: payload.senderId,
    senderNumber: payload.senderNumber,
    senderName: payload.senderName,
    sourceCommand: payload.sourceCommand,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    status: payload.remainingAmount > 0 ? 'awaiting_payment' : 'paid',
    amount: payload.amount,
    remainingAmount: payload.remainingAmount,
    qty: payload.qty || 1,
    product: {
      code: payload.product.code,
      name: payload.product.name,
      brand: payload.product.brand,
      providerCode: payload.product.providerCode,
      providerName: payload.product.providerName,
      category: payload.product.category,
      price: payload.product.price,
      basePrice: payload.product.basePrice || payload.product.originalPrice || 0,
      originalPrice: payload.product.originalPrice || payload.product.basePrice || 0,
      profitAmount: payload.product.profitAmount || 0,
      profitPercent: payload.product.profitPercent || BUSINESS.profitPercent,
    },
    target: {
      raw: payload.target.raw,
      target: payload.target.target,
      zone: payload.target.zone,
      normalized: payload.target.normalized,
    },
    gameCheck: payload.gameCheck || null,
    notify: {
      paymentSuccess: false,
      paymentFailed: false,
      paymentCancelled: false,
      processing: false,
      orderSuccess: false,
      orderFailed: false,
      refunded: false,
    },
    paymentFlow: {
      usedBalance: payload.usedBalance || 0,
      usedDeposit: 0,
      requiresDeposit: payload.remainingAmount > 0,
      source: payload.remainingAmount > 0 ? (payload.usedBalance > 0 ? 'balance+qris' : 'qris') : 'balance',
      refundedToBalance: 0,
    },
    depositRetry: {
      attempts: 0,
      retryAt: null,
      lastError: '',
      scheduledAt: null,
      notified: false,
      lastSource: null,
    },
    accounting: {
      depositCounted: false,
      orderCounted: false,
      successCounted: false,
      failedCounted: false,
      spentCounted: false,
      profitCounted: false,
    },
    finance: {
      profitPercent: payload.product.profitPercent || BUSINESS.profitPercent,
      sellingAmount: payload.amount,
      baseCostEstimated: payload.baseAmount || 0,
      estimatedProfit: Math.max(0, Number(payload.amount || 0) - Number(payload.baseAmount || 0)),
      actualBaseCost: null,
      realizedProfit: null,
    },
    deposit: {
      reffId: null,
      payId: null,
      status: payload.remainingAmount > 0 ? 'pending' : 'skipped',
      amountReceived: 0,
      amountTotal: payload.remainingAmount,
      methodCode: null,
      method: payload.remainingAmount > 0 ? 'QRIS' : 'SALDO',
      qrImage: null,
      qrString: null,
      payUrl: null,
      expiredAt: null,
      lastCheckedAt: null,
      createdAt: null,
    },
    transaction: {
      reffId: null,
      status: payload.remainingAmount > 0 ? 'waiting_payment' : 'queued',
      price: payload.amount,
      balanceLeft: null,
      sn: '',
      note: '',
      createdAt: null,
      lastCheckedAt: null,
      lastWebhookAt: null,
    },
    history: [
      { at: nowIso(), action: 'order_created_local', note: 'Order lokal berhasil dibuat.' },
    ],
  };

  runtime.state.orders[order.localOrderId] = order;
  await persistState();
  await appendFlowixHistory(order, 'order_created', order.status, {
    summary: 'Order lokal berhasil dibuat.',
    amount: order.amount,
    estimatedProfit: order.finance?.estimatedProfit || 0,
  });
  return order;
}

async function saveDepositToOrder(order, depositData, selectedMethod) {
  order.deposit = {
    ...order.deposit,
    reffId: depositData.reff_id,
    payId: depositData.pay_id,
    status: 'pending',
    amountReceived: Number(depositData.amount_received || 0),
    amountTotal: Number(depositData.amount_total || order.remainingAmount || order.amount),
    methodCode: selectedMethod?.code || null,
    method: depositData.method || selectedMethod?.name || selectedMethod?.code || 'QRIS',
    qrImage: depositData.qr_image || null,
    qrString: depositData.qr_string || null,
    payUrl: depositData.pay_url || null,
    expiredAt: depositData.expired_at ? new Date(depositData.expired_at).toISOString() : null,
    lastCheckedAt: null,
    createdAt: nowIso(),
  };

  runtime.state.deposits[depositData.reff_id] = {
    localOrderId: order.localOrderId,
    reffId: depositData.reff_id,
    payId: depositData.pay_id,
    status: 'pending',
    amountReceived: Number(depositData.amount_received || 0),
    amountTotal: Number(depositData.amount_total || order.remainingAmount || order.amount),
    expiredAt: order.deposit.expiredAt,
    lastCheckedAt: null,
    lastWebhookAt: null,
    createdAt: nowIso(),
  };

  order.depositRetry ||= {
    attempts: 0,
    retryAt: null,
    lastError: '',
    scheduledAt: null,
    notified: false,
    lastSource: null,
  };
  order.depositRetry.retryAt = null;
  order.depositRetry.lastError = '';
  order.depositRetry.notified = false;

  order.history.push({
    at: nowIso(),
    action: 'deposit_created',
    note: `Deposit ${depositData.reff_id} dibuat dengan metode ${selectedMethod?.code || 'QRIS'}.`,
  });
  order.updatedAt = nowIso();
  await persistState();
  await appendFlowixHistory(order, 'deposit_created', 'pending', {
    summary: `Deposit ${depositData.reff_id} dibuat dengan metode ${selectedMethod?.code || 'QRIS'}.`,
    depositReffId: depositData.reff_id,
    depositPayId: depositData.pay_id,
    depositStatus: 'pending',
    depositMethod: depositData.method || selectedMethod?.name || 'QRIS',
    depositMethodCode: selectedMethod?.code || null,
    depositAmount: Number(depositData.amount_total || order.remainingAmount || order.amount),
    amountReceived: Number(depositData.amount_received || 0),
  });
}

async function updateDepositStatus(order, depositStatus, source = 'manual') {
  if (!order) return;

  const rawStatus = String(depositStatus?.status || order.deposit?.status || '').toLowerCase() || 'unknown';
  const now = nowIso();

  order.deposit.status = rawStatus;
  order.deposit.lastCheckedAt = now;
  order.deposit.lastSource = source;
  order.deposit.amountReceived = Number(depositStatus?.amount_received || order.deposit.amountReceived || 0);
  order.updatedAt = now;

  if (runtime.state.deposits[order.deposit.reffId]) {
    runtime.state.deposits[order.deposit.reffId].status = rawStatus;
    runtime.state.deposits[order.deposit.reffId].lastCheckedAt = now;
    runtime.state.deposits[order.deposit.reffId].lastWebhookAt =
      source === 'webhook' ? now : runtime.state.deposits[order.deposit.reffId].lastWebhookAt;
  }

  if (rawStatus === 'success') {
    order.paymentFlow.usedDeposit = Number(depositStatus?.amount_received || order.deposit.amountReceived || order.remainingAmount || 0);
    order.status = order.transaction?.reffId ? order.status : 'paid';
    order.depositRetry ||= {};
    order.depositRetry.retryAt = null;
    order.depositRetry.lastError = '';
    order.depositRetry.notified = false;
    await registerUserIfNeeded(order.senderNumber, order.senderName);
    const user = await ensureUserRecord(order.senderNumber, order.senderName);
    order.accounting ||= {
      depositCounted: false,
      orderCounted: false,
      successCounted: false,
      failedCounted: false,
      spentCounted: false,
      profitCounted: false,
    };
    if (user) {
      user.lastOrderAt = now;
      if (!order.accounting.depositCounted) {
        user.totalDeposits = Math.max(0, Math.round(Number(user.totalDeposits || 0) + order.paymentFlow.usedDeposit));
        order.accounting.depositCounted = true;
      }
      await persistUsers();
    }
  } else if (isCancelledDepositStatus(rawStatus)) {
    order.status = 'payment_cancelled';
    order.completedAt = now;
  } else if (isFailedDepositStatus(rawStatus)) {
    order.status = 'payment_failed';
    order.completedAt = now;
  }

  order.history.push({
    at: now,
    action: 'deposit_status_update',
    note: `Status deposit → ${rawStatus} via ${source}.`,
  });

  await persistState();
  await appendFlowixHistory(order, 'deposit_status_update', rawStatus, {
    summary: `Status deposit → ${rawStatus} via ${source}.`,
    depositStatus: rawStatus,
    amountReceived: Number(depositStatus?.amount_received || order.deposit.amountReceived || 0),
    source,
  });
}

async function refundFailedOrderToBalance(order) {
  if (!order || order.notify.refunded) return null;
  const refundAmount = Math.max(0, Math.round(Number(order.amount || 0)));
  if (!refundAmount) return null;
  const balanceResult = await addUserBalance(order.senderNumber, refundAmount, {
    senderName: order.senderName,
    opId: `refund_failed_order:${order.localOrderId}`,
    type: 'refund_failed_order',
    note: `Refund order gagal ${order.localOrderId}`,
    orderId: order.localOrderId,
    ref: order.transaction?.reffId || order.localOrderId,
    source: 'order_failed',
    countAsRefund: true,
  });
  if (!balanceResult?.ok) return null;
  const creditedAmount = Math.max(0, Math.round(Number(balanceResult?.deltaApplied || 0)));
  if (!creditedAmount && !balanceResult?.duplicate) return null;
  order.paymentFlow.refundedToBalance = Math.max(0, Math.round(Number(order.paymentFlow?.refundedToBalance || 0) + creditedAmount));
  order.notify.refunded = true;
  order.history.push({ at: nowIso(), action: 'refund_to_balance', note: `Refund ${creditedAmount || refundAmount} dikreditkan ke saldo internal.` });
  await persistState();
  await appendFlowixHistory(order, 'refund_to_balance', 'success', {
    summary: `Refund ${creditedAmount || refundAmount} dikreditkan ke saldo internal.`,
    refundedToBalance: creditedAmount || refundAmount,
    amount: creditedAmount || refundAmount,
  });
  return balanceResult.user;
}

async function restoreBalanceUsageForCancelledOrder(order, reason = 'cancelled') {
  if (!order) return null;
  const amountToRestore = Math.max(0, Math.round(Number(order.paymentFlow?.usedBalance || 0)));
  if (!amountToRestore) return null;
  if (order.paymentFlow?.balanceRestoredAt) return null;

  const balanceResult = await addUserBalance(order.senderNumber, amountToRestore, {
    senderName: order.senderName,
    opId: `restore_balance_usage:${order.localOrderId}`,
    type: 'restore_balance_usage',
    note: `Restore saldo order ${order.localOrderId} karena ${reason}`,
    orderId: order.localOrderId,
    ref: order.deposit?.reffId || order.localOrderId,
    source: 'order_cancelled',
    countAsRefund: true,
  });
  if (!balanceResult?.ok) return null;
  const restoredAmount = Math.max(0, Math.round(Number(balanceResult?.deltaApplied || 0)));
  if (!restoredAmount && !balanceResult?.duplicate) return null;
  order.paymentFlow.refundedToBalance = Math.max(0, Math.round(Number(order.paymentFlow?.refundedToBalance || 0) + restoredAmount));
  order.paymentFlow.balanceRestoredAt = nowIso();
  order.history.push({
    at: nowIso(),
    action: 'balance_restored',
    note: `Saldo ${restoredAmount || amountToRestore} dikembalikan karena ${reason}.`,
  });
  await persistState();
  await appendFlowixHistory(order, 'balance_restored', 'success', {
    summary: `Saldo ${restoredAmount || amountToRestore} dikembalikan karena ${reason}.`,
    refundedToBalance: restoredAmount || amountToRestore,
    amount: restoredAmount || amountToRestore,
    note: reason,
  });
  return balanceResult.user;
}

async function updateTransactionStatus(order, trxData, source = 'manual') {
  if (!order) return;

  const status = String(trxData?.status || '').toLowerCase() || 'unknown';
  order.transaction = {
    ...order.transaction,
    reffId: trxData?.reff_id || order.transaction.reffId,
    status,
    price: Number(trxData?.price || trxData?.buying_price || trxData?.cost_price || order.transaction.price || computeOrderBaseCost(order)),
    sn: trxData?.sn || order.transaction.sn || '',
    note: trxData?.note || order.transaction.note || '',
    createdAt: trxData?.createdAt || order.transaction.createdAt || nowIso(),
    lastCheckedAt: nowIso(),
    lastWebhookAt: source === 'webhook' ? nowIso() : order.transaction.lastWebhookAt,
  };

  order.updatedAt = nowIso();

  if (order.transaction.reffId) {
    runtime.state.transactions[order.transaction.reffId] = {
      ...(runtime.state.transactions[order.transaction.reffId] || {}),
      localOrderId: order.localOrderId,
      reffId: order.transaction.reffId,
      status,
      price: order.transaction.price,
      sn: order.transaction.sn,
      note: order.transaction.note,
      lastCheckedAt: nowIso(),
      lastWebhookAt: source === 'webhook' ? nowIso() : runtime.state.transactions[order.transaction.reffId]?.lastWebhookAt,
      createdAt: order.transaction.createdAt,
    };
  }

  if (status === 'success') {
    order.status = 'success';
    order.completedAt = nowIso();
    order.finance ||= {};
    order.finance.actualBaseCost = order.transaction.price;
    order.finance.realizedProfit = computeOrderProfit(order);
    order.accounting ||= {
      depositCounted: false,
      orderCounted: false,
      successCounted: false,
      failedCounted: false,
      spentCounted: false,
      profitCounted: false,
    };
    const user = await registerUserIfNeeded(order.senderNumber, order.senderName);
    if (user) {
      if (!order.accounting.orderCounted) {
        user.totalOrders = Math.max(0, Math.round(Number(user.totalOrders || 0) + 1));
        order.accounting.orderCounted = true;
      }
      if (!order.accounting.successCounted) {
        user.totalSuccess = Math.max(0, Math.round(Number(user.totalSuccess || 0) + 1));
        order.accounting.successCounted = true;
      }
      if (!order.accounting.spentCounted) {
        user.totalSpent = Math.max(0, Math.round(Number(user.totalSpent || 0) + computeOrderSellingAmount(order)));
        order.accounting.spentCounted = true;
      }
      if (!order.accounting.profitCounted) {
        user.totalProfitContribution = Math.max(0, Math.round(Number(user.totalProfitContribution || 0) + computeOrderProfit(order)));
        order.accounting.profitCounted = true;
      }
      user.lastOrderAt = nowIso();
      await persistUsers();
    }
  } else if (status === 'failed') {
    order.status = 'failed';
    order.completedAt = nowIso();
    order.finance ||= {};
    order.finance.actualBaseCost = order.transaction.price || order.finance.actualBaseCost;
    order.finance.realizedProfit = 0;
    order.accounting ||= {
      depositCounted: false,
      orderCounted: false,
      successCounted: false,
      failedCounted: false,
      spentCounted: false,
      profitCounted: false,
    };
    const user = await registerUserIfNeeded(order.senderNumber, order.senderName);
    if (user) {
      if (!order.accounting.orderCounted) {
        user.totalOrders = Math.max(0, Math.round(Number(user.totalOrders || 0) + 1));
        order.accounting.orderCounted = true;
      }
      if (!order.accounting.failedCounted) {
        user.totalFailed = Math.max(0, Math.round(Number(user.totalFailed || 0) + 1));
        order.accounting.failedCounted = true;
      }
      user.lastOrderAt = nowIso();
      await persistUsers();
    }
    await refundFailedOrderToBalance(order);
  } else if (status === 'processing' || status === 'pending') {
    order.status = 'processing';
  }

  order.history.push({
    at: nowIso(),
    action: 'transaction_status_update',
    note: `Status transaksi → ${status} via ${source}.`,
  });

  await persistState();
  await appendFlowixHistory(order, 'transaction_status_update', status, {
    summary: `Status transaksi → ${status} via ${source}.`,
    transactionStatus: status,
    transactionReffId: order.transaction.reffId,
    transactionPrice: order.transaction.price,
    realizedProfit: order.finance?.realizedProfit ?? computeOrderProfit(order),
    source,
  });
}

async function notifyOrderResult(order, type = 'status_update') {
  if (!order?.roomId) return;

  if (type === 'payment_success') {
    if (order.notify.paymentSuccess) return;
    await sendText(
      order.roomId,
      [
        '✅ *PEMBAYARAN BERHASIL TERDETEKSI*',
        '━━━━━━━━━━━━━━━━━━━━',
        `🆔 Ref      : ${order.localOrderId}`,
        `💳 Deposit  : ${order.deposit.reffId}`,
        `💰 Nominal  : ${formatRupiah(order.paymentFlow.usedDeposit || order.deposit.amountReceived || order.remainingAmount || 0)}`,
        '',
        '🚀 Pembayaran sudah masuk dan order sedang diproses otomatis.',
      ].join('\n')
    );
    order.notify.paymentSuccess = true;
    await persistState();
    return;
  }

  if (type === 'payment_failed') {
    if (order.notify.paymentFailed) return;
    await sendText(
      order.roomId,
      [
        '❌ *PEMBAYARAN TIDAK BERHASIL*',
        '━━━━━━━━━━━━━━━━━━━━',
        `🆔 Ref      : ${order.localOrderId}`,
        `💳 Deposit  : ${safeString(order.deposit?.reffId)}`,
        `📌 Status   : ${safeString(order.deposit?.status)}`,
        '',
        'Silakan buat pesanan baru apabila ingin mencoba kembali.',
      ].join('\n')
    );
    order.notify.paymentFailed = true;
    await persistState();
    return;
  }

  if (type === 'payment_cancelled') {
    if (order.notify.paymentCancelled) return;
    const restored = Math.max(0, Math.round(Number(order.paymentFlow?.usedBalance || 0)));
    await sendText(
      order.roomId,
      [
        '🚫 *DEPOSIT DIBATALKAN*',
        '━━━━━━━━━━━━━━━━━━━━',
        `🆔 Ref      : ${order.localOrderId}`,
        `💳 Deposit  : ${safeString(order.deposit?.reffId)}`,
        `📌 Status   : ${safeString(order.deposit?.status, 'cancelled')}`,
        restored > 0 ? `💼 Saldo kembali : ${formatRupiah(restored)}` : '',
        '',
        'Pesanan telah dibatalkan dan tidak lagi mengunci transaksi baru untuk target yang sama.',
      ].filter(Boolean).join('\n')
    );
    order.notify.paymentCancelled = true;
    await persistState();
    return;
  }

  if (type === 'processing') {
    if (order.notify.processing) return;
    await sendText(
      order.roomId,
      [
        '🔄 *ORDER SEDANG DIPROSES*',
        '━━━━━━━━━━━━━━━━━━━━',
        `🆔 Ref      : ${order.localOrderId}`,
        `🧾 TRX      : ${safeString(order.transaction?.reffId)}`,
        `📦 Produk   : ${order.product.code}`,
        `🎯 Target   : ${order.target.normalized}`,
        '',
        'Bot akan mengirim update otomatis setelah ada hasil final.',
      ].join('\n')
    );
    order.notify.processing = true;
    await persistState();
    return;
  }

  if (order.status === 'success') {
    if (order.notify.orderSuccess) return;
    await sendText(
      order.roomId,
      [
        '🎉 *ORDER BERHASIL*',
        '━━━━━━━━━━━━━━━━━━━━',
        `🆔 Ref      : ${order.localOrderId}`,
        `🧾 TRX      : ${safeString(order.transaction.reffId)}`,
        `📦 Produk   : ${order.product.code} — ${truncate(order.product.name, 38)}`,
        `🎯 Target   : ${order.target.normalized}`,
        `🔐 SN       : ${safeString(order.transaction.sn)}`,
        `📝 Catatan  : ${safeString(order.transaction.note, 'Transaksi berhasil diproses.')}`,
      ].join('\n')
    );
    order.notify.orderSuccess = true;
    await persistState();
    return;
  }

  if (order.status === 'failed') {
    if (order.notify.orderFailed) return;
    const refundNote = order.paymentFlow?.refundedToBalance
      ? `\n💼 Refund saldo : ${formatRupiah(order.paymentFlow.refundedToBalance)}`
      : '';

    await sendText(
      order.roomId,
      [
        '❌ *ORDER GAGAL*',
        '━━━━━━━━━━━━━━━━━━━━',
        `🆔 Ref      : ${order.localOrderId}`,
        `🧾 TRX      : ${safeString(order.transaction.reffId)}`,
        `📦 Produk   : ${order.product.code}`,
        `🎯 Target   : ${order.target.normalized}`,
        `📝 Alasan   : ${safeString(order.transaction.note, 'Transaksi gagal / refunded.')}`,
        refundNote.trim(),
      ].filter(Boolean).join('\n')
    );
    order.notify.orderFailed = true;
    await persistState();
  }
}

async function processPaidOrder(order, source = 'manual') {
  if (!order) return;
  if (runtime.orderLocks.has(order.localOrderId)) return;

  const trxStatus = String(order.transaction?.status || '').toLowerCase();
  if (order.transaction?.reffId && ['processing', 'success', 'failed'].includes(trxStatus)) return;

  const paymentSettled =
    String(order.deposit.status || '').toLowerCase() === 'success' ||
    String(order.paymentFlow?.source || '').includes('balance') && !order.paymentFlow.requiresDeposit;

  if (!paymentSettled && String(order.deposit.status || '').toLowerCase() !== 'success') return;

  runtime.orderLocks.add(order.localOrderId);

  try {
    if (!order.transaction?.reffId) {
      const body = {
        service_code: order.product.code,
        target: order.target.target,
        ...(order.target.zone ? { zone: order.target.zone } : {}),
        ...(order.product.category === 'sosmed' && order.qty > 1 ? { qty: order.qty } : {}),
      };

      const json = await createTransaction(body);
      const data = json.data || {};

      order.transaction = {
        ...order.transaction,
        reffId: data.reff_id,
        status: String(data.status || 'processing').toLowerCase(),
        price: Number(data.price || order.amount),
        balanceLeft: Number(data.balance_left ?? 0),
        sn: data.sn || '',
        note: '',
        createdAt: nowIso(),
        lastCheckedAt: nowIso(),
        lastWebhookAt: source === 'webhook' ? nowIso() : order.transaction.lastWebhookAt,
      };

      order.status = order.transaction.status === 'success' ? 'success' : 'processing';
      order.updatedAt = nowIso();

      runtime.state.transactions[data.reff_id] = {
        localOrderId: order.localOrderId,
        reffId: data.reff_id,
        status: order.transaction.status,
        price: order.transaction.price,
        sn: order.transaction.sn,
        note: '',
        createdAt: order.transaction.createdAt,
        lastCheckedAt: order.transaction.lastCheckedAt,
      };

      order.history.push({ at: nowIso(), action: 'transaction_created', note: `TRX ${data.reff_id} dibuat via ${source}.` });
      await persistState();
      await appendFlowixHistory(order, 'transaction_created', order.transaction.status, {
        summary: `TRX ${data.reff_id} dibuat via ${source}.`,
        transactionReffId: data.reff_id,
        transactionStatus: order.transaction.status,
        transactionPrice: order.transaction.price,
        source,
      });
      await notifyOrderResult(order, 'processing');
    }
  } catch (error) {
    order.history.push({ at: nowIso(), action: 'transaction_create_failed', note: error.message });
    order.updatedAt = nowIso();
    await persistState();
    await appendFlowixHistory(order, 'transaction_create_failed', 'failed', {
      summary: `Gagal membuat transaksi produk: ${error.message}`,
      note: error.message,
      source,
    });

    await sendText(
      order.roomId,
      [
        '⚠️ *PEMBAYARAN SUDAH MASUK, NAMUN ORDER BELUM TERKIRIM*',
        '━━━━━━━━━━━━━━━━━━━━',
        `🆔 Ref      : ${order.localOrderId}`,
        `💳 Deposit  : ${safeString(order.deposit.reffId)}`,
        `📝 Error    : ${error.message}`,
        '',
        'Sistem akan mencoba ulang secara otomatis melalui worker background.',
      ].join('\n')
    );
  } finally {
    runtime.orderLocks.delete(order.localOrderId);
  }
}

function canConsumeStatusCheck() {
  const now = Date.now();
  runtime.statusCheckTimestamps = runtime.statusCheckTimestamps.filter((ts) => now - ts < 60_000);
  if (runtime.statusCheckTimestamps.length >= FLOWIX.manualPollLimitPerMinute) return false;
  runtime.statusCheckTimestamps.push(now);
  return true;
}

async function pollDepositOrder(order, source = 'manual') {
  if (!order?.deposit?.reffId) return false;
  if (!canConsumeStatusCheck()) return false;

  const json = await getDepositStatus(order.deposit.reffId);
  const data = json.data || {};
  await updateDepositStatus(order, data, source);

  const status = String(data.status || '').toLowerCase();
  if (status === 'success') {
    await notifyOrderResult(order, 'payment_success');
    await processPaidOrder(order, source);
  } else if (isCancelledDepositStatus(status)) {
    await restoreBalanceUsageForCancelledOrder(order, 'deposit dibatalkan');
    await notifyOrderResult(order, 'payment_cancelled');
  } else if (isFailedDepositStatus(status)) {
    await restoreBalanceUsageForCancelledOrder(order, 'deposit gagal atau expired');
    await notifyOrderResult(order, 'payment_failed');
  }
  return true;
}

async function pollTransactionOrder(order, source = 'manual') {
  if (!order?.transaction?.reffId) return false;
  if (!canConsumeStatusCheck()) return false;

  const json = await getTransactionStatus(order.transaction.reffId);
  const data = json.data || {};
  await updateTransactionStatus(order, data, source);

  if (['success', 'failed'].includes(String(data.status || '').toLowerCase())) {
    await notifyOrderResult(order, 'status_update');
  }
  return true;
}

async function manualPollPendingStatuses() {
  await ensureStateLoaded();

  const orders = Object.values(runtime.state.orders).sort(
    (a, b) => new Date(a.updatedAt || a.createdAt) - new Date(b.updatedAt || b.createdAt)
  );

  for (const order of orders) {
    try {
      const depStatus = String(order.deposit?.status || '').toLowerCase();
      const trxStatus = String(order.transaction?.status || '').toLowerCase();

      if (!order.transaction?.reffId && order.paymentFlow?.source === 'balance' && order.status !== 'success' && order.status !== 'failed') {
        await processPaidOrder(order, 'manual');
        continue;
      }

      if (!order.deposit?.reffId && String(order.deposit?.status || '').toLowerCase() === 'retry_scheduled') {
        const retryAtMs = order.depositRetry?.retryAt ? new Date(order.depositRetry.retryAt).getTime() : 0;
        if (retryAtMs && retryAtMs <= Date.now()) {
          try {
            const result = await tryCreateDepositForOrder(order, { forceRefreshMethods: true, source: 'worker_retry' });
            if (result?.ok) {
              const caption = renderOrderCaption(order);
              const qrPayload = await buildDepositQrPayload(order, caption);
              if (qrPayload) await sendMessage(order.roomId, qrPayload);
              else await sendText(order.roomId, `${caption}\n\n🔗 Pay URL : ${safeString(order.deposit.payUrl)}`);
              await sendText(
                order.roomId,
                [
                  '✅ *DEPOSIT QRIS BERHASIL DIBUAT SETELAH RETRY*',
                  '━━━━━━━━━━━━━━━━━━━━',
                  `🆔 Ref      : ${order.localOrderId}`,
                  `💳 Deposit  : ${safeString(order.deposit?.reffId)}`,
                  '',
                  'Silakan lanjutkan pembayaran memakai QRIS terbaru di atas ya.',
                ].join('\n')
              );
            }
          } catch (error) {
            if (isFlowixRateLimitError(error)) {
              scheduleDepositRetry(order, error, 'worker_retry');
              await persistState();
              await appendFlowixHistory(order, 'deposit_retry_rescheduled', 'retry_scheduled', {
                summary: `Retry deposit dijadwalkan ulang karena rate limit: ${error.message}`,
                note: error.message,
              });
              await notifyDepositRetryScheduled(order);
            } else {
              order.status = 'deposit_create_failed';
              order.deposit.status = 'failed';
              order.updatedAt = nowIso();
              order.history.push({ at: nowIso(), action: 'deposit_retry_failed', note: error.message });
              await persistState();
              await appendFlowixHistory(order, 'deposit_retry_failed', 'failed', {
                summary: `Retry deposit gagal permanen: ${error.message}`,
                note: error.message,
              });
              await sendText(
                order.roomId,
                [
                  '❌ *GAGAL MEMBUAT DEPOSIT QRIS*',
                  '━━━━━━━━━━━━━━━━━━━━',
                  `🆔 Ref      : ${order.localOrderId}`,
                  `📝 Error    : ${error.message}`,
                  '',
                  'Silakan order ulang atau cek channel QRIS pada akun Flowix.',
                ].join('\n')
              );
            }
          }
        }
        continue;
      }

      if (order.deposit?.reffId && isPendingDepositStatus(depStatus)) {
        const ok = await pollDepositOrder(order, 'manual');
        if (!ok) break;
        continue;
      }

      if (order.deposit?.status === 'success' && !order.transaction?.reffId && !isFinalOrderStatus(order.status)) {
        await processPaidOrder(order, 'manual');
        continue;
      }

      if (order.transaction?.reffId && ['processing', 'pending'].includes(trxStatus)) {
        const ok = await pollTransactionOrder(order, 'manual');
        if (!ok) break;
      }
    } catch (error) {
      runtime.logStyle?.warn?.(`Flowix poll warning: ${error.message}`);
    }
  }
}


async function recoverPendingOrdersOnStartup() {
  await ensureStateLoaded();

  const orders = Object.values(runtime.state.orders || {});
  for (const order of orders) {
    if (!order || isFinalOrderStatus(order.status)) continue;

    const depositStatus = String(order.deposit?.status || '').toLowerCase();
    const trxStatus = String(order.transaction?.status || '').toLowerCase();

    if (!order.deposit?.reffId && depositStatus === 'retry_scheduled') {
      const retryAtMs = order.depositRetry?.retryAt ? new Date(order.depositRetry.retryAt).getTime() : 0;
      if (!retryAtMs || retryAtMs <= Date.now()) {
        try {
          await tryCreateDepositForOrder(order, { forceRefreshMethods: true, source: 'startup_retry' });
        } catch (error) {
          if (isFlowixRateLimitError(error)) {
            scheduleDepositRetry(order, error, 'startup_retry');
            await persistState();
          } else {
            order.status = 'deposit_create_failed';
            order.deposit.status = 'failed';
            order.updatedAt = nowIso();
            order.history.push({ at: nowIso(), action: 'deposit_retry_failed', note: error.message });
            await persistState();
          }
        }
      }
      continue;
    }

    if (order.deposit?.reffId && isPendingDepositStatus(depositStatus)) {
      try {
        await pollDepositOrder(order, 'startup');
      } catch (error) {
        runtime.logStyle?.warn?.(`Flowix startup deposit recovery warning: ${error.message}`);
      }
      continue;
    }

    if (
      (depositStatus === 'success' || order.paymentFlow?.source === 'balance') &&
      !order.transaction?.reffId &&
      !['success', 'failed'].includes(trxStatus)
    ) {
      try {
        await processPaidOrder(order, 'startup');
      } catch (error) {
        runtime.logStyle?.warn?.(`Flowix startup order recovery warning: ${error.message}`);
      }
      continue;
    }

    if (order.transaction?.reffId && ['processing', 'pending'].includes(trxStatus)) {
      try {
        await pollTransactionOrder(order, 'startup');
      } catch (error) {
        runtime.logStyle?.warn?.(`Flowix startup trx recovery warning: ${error.message}`);
      }
    }
  }
}

function patchExpressJsonForRawBody() {
  if (runtime.expressJsonPatched) return;
  runtime.expressJsonPatched = true;

  const originalJson = express.json.bind(express);
  express.json = function patchedJson(options = {}) {
    const originalVerify = options.verify;
    return originalJson({
      ...options,
      verify(req, res, buf, encoding) {
        req.rawBody = Buffer.from(buf).toString(encoding || 'utf8');
        if (typeof originalVerify === 'function') originalVerify(req, res, buf, encoding);
      },
    });
  };
}

async function handleWebhookRequest(req, res) {
  await ensureStateLoaded();
  await ensureUsersLoaded();
  await ensureHistoryLoaded();

  const rawBody = req.rawBody || JSON.stringify(req.body || {});
  const signature = req.headers['x-flowix-signature'];
  const apiKey = req.headers['x-flowix-key'];
  const merchant = req.headers['x-flowix-merchant'];
  const eventName = req.headers['x-flowix-event'];

  if (!timingSafeEqualHex(apiKey, FLOWIX.apiKey) || !timingSafeEqualHex(merchant, FLOWIX.merchantId)) {
    return res.status(401).json({ success: false, message: 'Invalid Flowix identity headers.' });
  }

  const expectedSignature = makeHmac(rawBody);
  if (!timingSafeEqualHex(signature, expectedSignature)) {
    return res.status(401).json({ success: false, message: 'Invalid Flowix signature.' });
  }

  const payload = req.body || {};
  const eventId = payload.id;
  if (isProcessedEvent(eventId)) {
    return res.status(200).json({ success: true, message: 'Duplicate event ignored.' });
  }

  try {
    if (eventName === 'deposit.status' || payload.event === 'deposit.status') {
      const reffId = payload?.data?.reff_id;
      const order = findOrderByAnyRef(reffId);
      if (order) {
        await updateDepositStatus(order, payload.data || {}, 'webhook');
        const depStatus = String(payload?.data?.status || '').toLowerCase();
        if (depStatus === 'success') {
          await notifyOrderResult(order, 'payment_success');
          await processPaidOrder(order, 'webhook');
        } else if (isCancelledDepositStatus(depStatus)) {
          await restoreBalanceUsageForCancelledOrder(order, 'deposit dibatalkan');
          await notifyOrderResult(order, 'payment_cancelled');
        } else if (isFailedDepositStatus(depStatus)) {
          await restoreBalanceUsageForCancelledOrder(order, 'deposit gagal atau expired');
          await notifyOrderResult(order, 'payment_failed');
        }
      }
    }

    if (eventName === 'transaction.status' || payload.event === 'transaction.status') {
      const reffId = payload?.data?.reff_id;
      const order = findOrderByAnyRef(reffId);
      if (order) {
        await updateTransactionStatus(order, payload.data || {}, 'webhook');
        await notifyOrderResult(order, 'status_update');
      }
    }

    rememberProcessedEvent(eventId);
    await persistState();
    return res.status(200).json({ success: true, message: 'Webhook processed.' });
  } catch (error) {
    runtime.logStyle?.error?.(`Webhook handling failed: ${error.message}`);
    return res.status(500).json({ success: false, message: error.message });
  }
}

function injectWebhookRoutes(app) {
  if (!app || runtime.registeredApps.has(app)) return;
  runtime.registeredApps.add(app);

  const webhookParser = express.json({
    limit: '2mb',
    verify(req, res, buf, encoding) {
      req.rawBody = Buffer.from(buf).toString(encoding || 'utf8');
    },
  });

  app.post(FLOWIX.webhookPath, webhookParser, handleWebhookRequest);
  if (FLOWIX.webhookAliasPath !== FLOWIX.webhookPath) {
    app.post(FLOWIX.webhookAliasPath, webhookParser, handleWebhookRequest);
  }

  app.get('/api/flowix/ping', async (req, res) => {
    const health = await healthCheckIfNeeded(true);
    const state = await ensureStateLoaded();
    const users = await ensureUsersLoaded();
    const history = await ensureHistoryLoaded();

    return res.json({
      success: true,
      flowix: {
        baseUrl: FLOWIX.baseUrl,
        webhookPath: FLOWIX.webhookPath,
        aliasPath: FLOWIX.webhookAliasPath,
        health,
      },
      state: {
        orders: Object.keys(state.orders).length,
        deposits: Object.keys(state.deposits).length,
        transactions: Object.keys(state.transactions).length,
        users: Object.keys(users.users || {}).length,
        history: Array.isArray(history.items) ? history.items.length : 0,
      },
    });
  });
}

function patchExpressUseAndListen() {
  if (runtime.expressListenPatched) return;
  runtime.expressListenPatched = true;

  const originalUse = express.application.use;
  express.application.use = function patchedUse(...args) {
    try {
      injectWebhookRoutes(this);
    } catch (error) {
      runtime.logStyle?.warn?.(`Webhook route injection warning: ${error.message}`);
    }
    return originalUse.apply(this, args);
  };

  const originalListen = express.application.listen;
  express.application.listen = function patchedListen(...args) {
    try {
      injectWebhookRoutes(this);
    } catch (error) {
      runtime.logStyle?.warn?.(`Webhook route injection warning: ${error.message}`);
    }
    return originalListen.apply(this, args);
  };
}

async function ensureBackgroundReady(waClient, logStyle) {
  runtime.waClient = waClient || runtime.waClient;
  runtime.logStyle = logStyle || runtime.logStyle;

  patchExpressJsonForRawBody();
  patchExpressUseAndListen();
  patchZaileysRuntimeCapture();
  await ensureStateLoaded();
  await ensureUsersLoaded();
  await ensureHistoryLoaded();
  await ensureBaseFiles();

  if (runtime.backgroundStarted) return;
  runtime.backgroundStarted = true;

  setInterval(async () => {
    try {
      await manualPollPendingStatuses();
    } catch (error) {
      runtime.logStyle?.warn?.(`Flowix worker warning: ${error.message}`);
    }
  }, FLOWIX.manualPollIntervalMs);

  setInterval(async () => {
    try {
      await syncWebhookIfNeeded(false);
    } catch (error) {
      runtime.logStyle?.debug?.(`Webhook sync skipped: ${error.message}`);
    }
  }, FLOWIX.webhookSyncIntervalMs);

  setInterval(async () => {
    try {
      await healthCheckIfNeeded(false);
    } catch {}
  }, FLOWIX.healthCheckIntervalMs);

  setTimeout(async () => {
    try {
      await healthCheckIfNeeded(true);
      await syncWebhookIfNeeded(true);
      await recoverPendingOrdersOnStartup();
      await manualPollPendingStatuses();
    } catch (error) {
      runtime.logStyle?.warn?.(`Flowix bootstrap warning: ${error.message}`);
    }
  }, 1500);
}

async function handleMenuCommand(ctx, args, config) {
  const category = args[0] ? String(args[0]).toLowerCase() : null;
  if (category && !KNOWN_CATEGORIES.includes(category)) {
    await sendText(ctx.roomId, `⚠️ Kategori tidak valid. Gunakan salah satu: ${KNOWN_CATEGORIES.join(', ')}`, messageReply(ctx));
    return;
  }

  const cache = await getAllProducts(false);
  const prefix = config.client.prefix[0] || '/';
  await sendText(ctx.roomId, renderMenuCard(cache, category), messageReply(ctx));
  await sendText(ctx.roomId, renderQuickCommands(prefix));
  await sendText(ctx.roomId, renderOrderGuide(prefix));
  if (isAdminUser(ctx)) await sendText(ctx.roomId, renderOwnerQuickCommands(prefix));
}

async function handleSearchCommand(ctx, args, config) {
  const query = String(args.join(' ') || '').trim();
  const prefix = config?.client?.prefix?.[0] || '/';

  if (!query) {
    await sendText(
      ctx.roomId,
      [
        '📝 *Format Pencarian*',
        `• ${prefix}cari <kode / nama provider / nama produk>`,
        '',
        'Contoh:',
        `• ${prefix}cari ML`,
        `• ${prefix}cari mobile legends`,
        `• ${prefix}cari dana`,
        `• ${prefix}cari instagram followers`,
      ].join('\n'),
      messageReply(ctx)
    );
    return;
  }

  const cache = await getAllProducts(false);
  const exactLookup = findProductOrProvider(query, cache);

  if (exactLookup?.type === 'provider') {
    await handleProviderCommand(ctx, exactLookup.provider.providerCode);
    return;
  }

  if (exactLookup?.type === 'product') {
    await sendText(
      ctx.roomId,
      [
        '🎯 *PRODUK DITEMUKAN*',
        '━━━━━━━━━━━━━━━━━━━━',
        `📦 Kode     : ${exactLookup.product.code}`,
        `📝 Nama     : ${truncate(exactLookup.product.name, 60)}`,
        `🏷️ Provider : ${truncate(exactLookup.product.providerName || exactLookup.product.providerCode, 42)}`,
        `🗂️ Kategori : ${truncate(exactLookup.product.category || '-', 42)}`,
        `💰 Harga    : ${formatRupiah(exactLookup.product.price)}`,
        `📌 Status   : ${exactLookup.product.isActive ? 'Aktif ✅' : 'Nonaktif ❌'}`,
      ].join('\n'),
      messageReply(ctx)
    );
    await sendText(
      ctx.roomId,
      [
        '⚡ *QUICK ACTION*',
        `• /order ${exactLookup.product.code} ${isEmailCapableProduct(exactLookup.product) ? 'email@gmail.com' : exactLookup.product.category === 'game' ? '12345678 (5421)' : exactLookup.product.category === 'prepaid' ? '081234567890' : 'https://contoh.link/username'}`,
        `• /produk ${exactLookup.product.providerCode}`,
      ].join('\n')
    );
    return;
  }

  const results = searchProvidersAndProducts(query, cache);
  await sendText(ctx.roomId, renderSearchResults(query, results, prefix), messageReply(ctx));
  await sendText(ctx.roomId, renderQuickCommands(prefix));
}

async function cancelPendingOrder(order, actor = 'user') {
  if (!order) return { ok: false, message: 'Order tidak ditemukan.' };
  if (!isCancellableOrderStatus(order.status)) {
    return { ok: false, message: 'Order ini sudah masuk tahap final dan tidak dapat dibatalkan.' };
  }

  const now = nowIso();
  const depositRef = String(order.deposit?.reffId || '').trim();
  const depositStatusBefore = String(order.deposit?.status || '').toLowerCase();
  const needsRemoteCancel = Boolean(depositRef && isPendingDepositStatus(depositStatusBefore));

  let remoteCancelled = false;
  let remoteError = null;
  let remoteResponse = null;
  let remoteData = null;

  if (needsRemoteCancel) {
    try {
      remoteResponse = await cancelDepositRemote(depositRef);
      remoteData = remoteResponse?.data || {};
      const remoteStatus = String(remoteData?.status || '').toLowerCase();

      if (!isCancelledDepositStatus(remoteStatus)) {
        return {
          ok: false,
          message: remoteResponse?.message || 'Flowix tidak mengembalikan status cancel yang valid.',
          remoteCancelled: false,
          remoteError: null,
          remoteResponse,
        };
      }

      remoteCancelled = true;
    } catch (error) {
      remoteError = error;
      return {
        ok: false,
        message: error?.response?.message || error?.message || 'Gagal membatalkan deposit ke Flowix.',
        remoteCancelled: false,
        remoteError,
      };
    }
  }

  await restoreBalanceUsageForCancelledOrder(order, `pembatalan ${actor}`);

  order.status = 'payment_cancelled';
  order.completedAt = remoteData?.canceled_at ? new Date(remoteData.canceled_at).toISOString() : now;
  order.deposit.status = remoteCancelled
    ? String(remoteData?.status || 'canceled').toLowerCase()
    : (needsRemoteCancel ? String(order.deposit?.status || depositStatusBefore || 'pending').toLowerCase() : 'cancelled');
  order.deposit.payId = remoteData?.pay_id || order.deposit?.payId || null;
  order.deposit.lastCheckedAt = now;
  order.deposit.lastSource = remoteCancelled ? 'api_cancel' : (order.deposit?.lastSource || actor);
  order.updatedAt = now;

  if (remoteData?.canceled_at) {
    order.deposit.cancelledAt = new Date(remoteData.canceled_at).toISOString();
  } else {
    order.deposit.cancelledAt = now;
  }

  if (depositRef && runtime.state?.deposits?.[depositRef]) {
    runtime.state.deposits[depositRef] = {
      ...runtime.state.deposits[depositRef],
      status: order.deposit.status,
      payId: order.deposit.payId || runtime.state.deposits[depositRef]?.payId || null,
      lastCheckedAt: now,
      lastWebhookAt: runtime.state.deposits[depositRef]?.lastWebhookAt || null,
      cancelledAt: order.deposit.cancelledAt,
    };
  }

  const summary = remoteCancelled
    ? `Deposit ${depositRef} berhasil dibatalkan ke Flowix via API oleh ${actor}.`
    : `Order tanpa deposit aktif dibatalkan secara lokal oleh ${actor}.`;

  order.history.push({
    at: now,
    action: 'order_cancelled',
    note: summary,
  });

  await persistState();
  await appendFlowixHistory(order, 'order_cancelled', order.deposit.status || 'cancelled', {
    summary,
    actor,
    depositReffId: depositRef || null,
    depositPayId: order.deposit?.payId || null,
    depositStatus: order.deposit.status || 'cancelled',
    note: remoteResponse?.message || '',
    canceledAt: order.deposit.cancelledAt || null,
    source: remoteCancelled ? 'api_cancel' : 'local_cancel',
  });

  return {
    ok: true,
    remoteCancelled,
    remoteError,
    remoteResponse,
    remoteData,
  };
}

async function handleProviderCommand(ctx, providerInput) {
  const cache = await getAllProducts(false);
  const provider = findProvider(providerInput, cache);

  if (!provider) {
    await sendText(
      ctx.roomId,
      `❌ Provider *${providerInput}* tidak ditemukan.\n\nGunakan /menu atau /produk <kode_provider> untuk melihat daftar yang tersedia.`,
      messageReply(ctx)
    );
    return;
  }

  const blocks = renderProviderProducts(provider);
  for (let i = 0; i < blocks.length; i += 1) {
    await sendText(ctx.roomId, blocks[i], i === 0 ? messageReply(ctx) : null);
  }
  await sendText(ctx.roomId, renderProviderInstruction(provider, '/'));
}

async function handleStatusCommand(ctx, args) {
  const ref = String(args.join(' ') || '').trim();
  if (!ref) {
    await sendText(ctx.roomId, '📝 Format: /status <local_order_id|DEP-xxxx|TRX-xxxx>', messageReply(ctx));
    return;
  }

  const order = findOrderByAnyRef(ref);
  if (!order) {
    await sendText(ctx.roomId, `❌ Status dengan referensi *${ref}* tidak ditemukan di riwayat lokal.`, messageReply(ctx));
    return;
  }

  try {
    if (order.deposit?.reffId && isPendingDepositStatus(String(order.deposit.status || '').toLowerCase())) {
      await pollDepositOrder(order, 'manual');
    }
  } catch {}

  try {
    if (order.transaction?.reffId && ['processing', 'pending'].includes(String(order.transaction.status || '').toLowerCase())) {
      await pollTransactionOrder(order, 'manual');
    }
  } catch {}

  await sendText(ctx.roomId, renderStatus(order), messageReply(ctx));
  await sendText(ctx.roomId, renderQuickCommands('/'));
}

async function handleStatusFullCommand(ctx, args) {
  const ref = String(args.join(' ') || '').trim();
  if (!ref) {
    await sendText(ctx.roomId, '📝 Format: /statusfull <local_order_id|DEP-xxxx|TRX-xxxx>', messageReply(ctx));
    return;
  }

  const order = findOrderByAnyRef(ref);
  if (!order) {
    await sendText(ctx.roomId, `❌ Status dengan referensi *${ref}* tidak ditemukan di riwayat lokal.`, messageReply(ctx));
    return;
  }

  try {
    if (order.deposit?.reffId && isPendingDepositStatus(String(order.deposit.status || '').toLowerCase())) {
      await pollDepositOrder(order, 'manual');
    }
  } catch {}

  try {
    if (order.transaction?.reffId && ['processing', 'pending'].includes(String(order.transaction.status || '').toLowerCase())) {
      await pollTransactionOrder(order, 'manual');
    }
  } catch {}

  await sendText(ctx.roomId, renderStatusFull(order), messageReply(ctx));
}

async function handleGameCheckCommand(ctx, args) {
  const rawCode = String(args.shift() || '').trim();
  const rawTargetInput = String(args.join(' ') || '').trim();

  if (!rawCode || !rawTargetInput) {
    await sendText(
      ctx.roomId,
      [
        '📝 *Format cek nickname / validasi ID game*',
        '• /cekid <game_code> <target>',
        '• /cekid <game_code> <target> <zone/server>',
        '',
        'Contoh:',
        '• /cekid mobile-legends 12345678 1234',
        '• /cekid free-fire 123456789',
        '• /cekid genshin-impact 800123456 asia',
        '• /nickname valorant 123456789',
        '',
        'Game code tersedia:',
        '• mobile-legends',
        '• mobile-legends-region',
        '• free-fire',
        '• pubgm',
        '• valorant',
        '• genshin-impact',
        '• honkai-star-rail',
        '• pointblank',
      ].join('\n'),
      messageReply(ctx)
    );
    return;
  }

  const code = resolveGameCheckCode(rawCode);
  if (!code) {
    await sendText(ctx.roomId, `❌ Game code *${rawCode}* tidak dikenali. Gunakan /cekid lalu pilih code yang tersedia.`, messageReply(ctx));
    return;
  }

  const requirement = GAME_CHECK_REQUIREMENTS[code] || { needsAdditionalTarget: false, additionalLabel: '' };
  let target = '';
  let additionalTarget = '';

  if (requirement.needsAdditionalTarget) {
    const parsed = parseTargetInput(rawTargetInput);
    if (parsed?.target && parsed?.zone) {
      target = String(parsed.target || '').trim();
      additionalTarget = String(parsed.zone || '').trim();
    } else {
      const parts = rawTargetInput.split(/\s+/).filter(Boolean);
      target = String(parts.shift() || '').trim();
      additionalTarget = String(parts.join(' ') || '').trim();
    }
  } else {
    target = String(rawTargetInput || '').trim();
  }

  if (!target) {
    await sendText(ctx.roomId, '⚠️ Target game wajib diisi.', messageReply(ctx));
    return;
  }

  if (requirement.needsAdditionalTarget && !additionalTarget) {
    await sendText(
      ctx.roomId,
      `⚠️ Game *${requirement.label}* wajib menyertakan ${requirement.additionalLabel}.\n\nContoh: /cekid ${code} ${target || '12345678'} ${requirement.additionalLabel === 'Server' ? 'asia' : '1234'}`,
      messageReply(ctx)
    );
    return;
  }

  try {
    const json = await checkGameId({
      code,
      target,
      ...(additionalTarget ? { additional_target: additionalTarget } : {}),
    });

    await sendText(ctx.roomId, renderGameCheckResult(code, target, additionalTarget, json), messageReply(ctx));
  } catch (error) {
    await sendText(
      ctx.roomId,
      [
        '❌ *GAME ID TIDAK VALID / GAGAL DICEK*',
        '━━━━━━━━━━━━━━━━━━━━',
        `🕹️ Game    : ${safeString(rawCode)}`,
        `🎯 Target  : ${safeString(target)}`,
        additionalTarget ? `🧩 Extra   : ${safeString(additionalTarget)}` : '',
        `📝 Error   : ${safeString(error?.response?.message || error?.message || 'Unknown error')}`,
      ].filter(Boolean).join('\n'),
      messageReply(ctx)
    );
  }
}

async function handleCancelCommand(ctx, args) {
  const ref = String(args.join(' ') || '').trim();
  if (!ref) {
    await sendText(
      ctx.roomId,
      `📝 Format: /cancel <local_order_id|DEP-xxxx>\nContoh: /cancel ORD-XXXX`,
      messageReply(ctx)
    );
    return;
  }

  const order = findOrderByAnyRef(ref);
  if (!order) {
    await sendText(ctx.roomId, `❌ Order dengan referensi *${ref}* tidak ditemukan.`, messageReply(ctx));
    return;
  }

  const senderNumber = getSenderNumber(ctx);
  const isOwner = isAdminUser(ctx);
  const sameOwner = senderNumber && normalizeDigits(order.senderNumber || '') === senderNumber;
  if (!isOwner && !sameOwner) {
    await sendText(ctx.roomId, '⛔ Anda tidak memiliki akses untuk membatalkan order ini.', messageReply(ctx));
    return;
  }

  const result = await cancelPendingOrder(order, isOwner && !sameOwner ? 'admin' : 'user');
  if (!result.ok) {
    await sendText(ctx.roomId, `⚠️ ${result.message}`, messageReply(ctx));
    return;
  }

  const lines = [
    '🚫 *ORDER BERHASIL DIBATALKAN*',
    '━━━━━━━━━━━━━━━━━━━━',
    `🆔 Ref      : ${order.localOrderId}`,
    `💳 Deposit  : ${safeString(order.deposit?.reffId)}`,
    `📌 Status   : ${safeString(order.deposit?.status, 'cancelled')}`,
    order.paymentFlow?.usedBalance > 0 ? `💼 Saldo kembali : ${formatRupiah(order.paymentFlow.usedBalance)}` : '',
    result.remoteCancelled
      ? `🔄 Flowix    : ${safeString(result.remoteResponse?.message, 'Deposit canceled successfully.')}`
      : 'ℹ️ Pembatalan telah dicatat di bot.',
  ].filter(Boolean);

  await sendText(ctx.roomId, lines.join('\n'), messageReply(ctx));
  await sendText(ctx.roomId, renderQuickCommands('/'));
}

async function handleBalanceCommand(ctx) {
  const senderNumber = getSenderNumber(ctx);
  const user = await ensureUserRecord(senderNumber, ctx.senderName || senderNumber);
  await sendText(ctx.roomId, renderBalanceCard(user), messageReply(ctx));
}

async function handleAccountCommand(ctx) {
  const senderNumber = getSenderNumber(ctx);
  const user = await ensureUserRecord(senderNumber, ctx.senderName || senderNumber);
  await sendText(ctx.roomId, renderAccountCard(user), messageReply(ctx));
}

async function handleAdminCommand(ctx) {
  const state = await ensureStateLoaded();
  const users = await ensureUsersLoaded();
  await sendText(ctx.roomId, renderAdminDashboard(state, users), messageReply(ctx));
  await sendText(ctx.roomId, renderOwnerQuickCommands('/'));
}

async function handleIncomeCommand(ctx) {
  const state = await ensureStateLoaded();
  await sendText(ctx.roomId, renderIncomeReport(state), messageReply(ctx));
}

async function handleUsersCommand(ctx) {
  const users = await ensureUsersLoaded();
  await sendText(ctx.roomId, renderUsersSummary(users), messageReply(ctx));
}

async function handleCacheCommand(ctx) {
  const cache = await getAllProducts(false);
  const methods = await getDepositMethods(false).catch(() => []);
  await sendText(ctx.roomId, renderCacheSummary(cache, methods), messageReply(ctx));
}

async function tryCreateDepositForOrder(order, { forceRefreshMethods = true, source = 'manual' } = {}) {
  if (!order) return { ok: false, error: new Error('Order tidak valid.') };
  if (order.deposit?.reffId) return { ok: true, skipped: true, order };

  const methods = await getDepositMethods(forceRefreshMethods);
  const selectedMethod = resolveQrisMethod(methods, order.remainingAmount);

  if (!selectedMethod) {
    throw new Error('Channel QRIS tidak tersedia untuk nominal ini.');
  }

  const depositJson = await createDeposit(order.remainingAmount, selectedMethod.code);
  await saveDepositToOrder(order, depositJson.data || {}, selectedMethod);

  order.depositRetry ||= {
    attempts: 0,
    retryAt: null,
    lastError: '',
    scheduledAt: null,
    notified: false,
    lastSource: null,
  };
  order.depositRetry.retryAt = null;
  order.depositRetry.lastError = '';
  order.depositRetry.notified = false;
  order.depositRetry.lastSource = source;
  order.status = 'awaiting_payment';
  order.updatedAt = nowIso();
  await persistState();

  return {
    ok: true,
    order,
    selectedMethod,
  };
}

async function notifyDepositRetryScheduled(order, replied = null) {
  if (!order?.roomId) return;
  if (order.depositRetry?.notified) return;

  const retryAtText = order.depositRetry?.retryAt ? toJakarta(order.depositRetry.retryAt) : '-';
  await sendText(
    order.roomId,
    [
      '⏳ *ORDER MASUK ANTRIAN RETRY QRIS*',
      '━━━━━━━━━━━━━━━━━━━━',
      `🆔 Ref      : ${order.localOrderId}`,
      `📦 Produk   : ${order.product.code} — ${truncate(order.product.name, 36)}`,
      `🎯 Target   : ${order.target.normalized}`,
      `🔁 Attempt  : ${Math.max(1, Number(order.depositRetry?.attempts || 1))}`,
      `🕒 Retry    : ${retryAtText}`,
      `📝 Error    : ${safeString(order.depositRetry?.lastError, 'Rate limit Flowix')}`,
      '',
      'Bot akan coba bikin deposit QRIS lagi otomatis. Kamu tidak perlu kirim order ulang.',
    ].join('\n'),
    replied
  );

  order.depositRetry.notified = true;
  order.updatedAt = nowIso();
  await persistState();
}

async function handleOrderCommand(ctx, command, args) {
  const codeOrProvider = String(args.shift() || '').trim();
  let orderArgs = [...args];
  const wantsBalanceOnly = String(orderArgs[orderArgs.length - 1] || '').trim().toLowerCase() === 'saldo';
  if (wantsBalanceOnly) orderArgs = orderArgs.slice(0, -1);
  const rawTarget = String(orderArgs.join(' ') || '').trim();

  if (!codeOrProvider || !rawTarget) {
    await sendText(
      ctx.roomId,
      [
        '📝 *Format Order*',
        '• /order <kode_produk> <tujuan>',
        '• /order <kode_produk> <tujuan> saldo',
        '• /tp <kode_produk> <tujuan>',
        '',
        'Contoh prepaid QRIS : /order DANA10 081234567890',
        'Contoh prepaid saldo: /order GOPAY5 081234567890 saldo',
        'Contoh game         : /order ML5 12345678 (5421)',
        'Contoh premium      : /order CHATGPT1BGAR7D-S1 email@gmail.com',
        'Contoh sosmed       : /order TF https://tiktok.com/@username qty=1000',
      ].join('\n'),
      messageReply(ctx)
    );
    return;
  }

  const cache = await getAllProducts(false);
  const lookup = findProductOrProvider(codeOrProvider, cache);

  if (!lookup) {
    await sendText(ctx.roomId, `❌ Kode *${codeOrProvider}* tidak ditemukan. Gunakan /menu atau /produk <provider>.`, messageReply(ctx));
    return;
  }

  if (lookup.type === 'provider') {
    const activeProducts = lookup.provider.products.filter((item) => item.isActive);
    const exactCodeProduct = activeProducts.find((item) => item.code === upper(codeOrProvider));

    if (exactCodeProduct) {
      lookup.type = 'product';
      lookup.product = exactCodeProduct;
    } else {
      await sendText(
        ctx.roomId,
        `ℹ️ *${codeOrProvider}* adalah kode provider *${lookup.provider.providerName}*.\n\nUntuk keamanan transaksi, silakan pilih *kode produk exact* dari daftar berikut.`,
        messageReply(ctx)
      );

      const blocks = renderProviderProducts(lookup.provider);
      for (const block of blocks) await sendText(ctx.roomId, block);
      await sendText(ctx.roomId, renderProviderInstruction(lookup.provider));
      await sendText(ctx.roomId, renderOrderGuide('/'));
      return;
    }
  }

  const product = lookup.product;
  if (!product.isActive) {
    await sendText(ctx.roomId, `⚠️ Produk *${product.code}* sedang tidak aktif.`, messageReply(ctx));
    return;
  }

  const qtyMatch = rawTarget.match(/\s+qty=(\d+)$/i);
  const qty = qtyMatch ? Math.max(1, parseInt(qtyMatch[1], 10) || 1) : 1;
  const targetRaw = qtyMatch ? rawTarget.replace(/\s+qty=\d+$/i, '').trim() : rawTarget;
  const parsedTarget = parseTargetInput(targetRaw);

  const validation = validateTargetByCategory(product, parsedTarget);
  if (!validation.ok) {
    await sendText(ctx.roomId, validation.message, messageReply(ctx));
    return;
  }

  const normalizedTarget = validation.target || validation.normalizedTarget;

  let gameCheck = null;
  try {
    gameCheck = await maybeCheckGameAccount(product, normalizedTarget, validation.zone || '');
  } catch (error) {
    await sendText(ctx.roomId, `⚠️ Validasi akun game gagal: ${error.message}`, messageReply(ctx));
    return;
  }

  const amount = computeOrderAmount(product, qty);
  const baseAmount = computeOrderBaseAmount(product, qty);
  const estimatedProfit = computeOrderEstimatedProfit(product, qty);
  if (!amount || amount < 1) {
    await sendText(ctx.roomId, `⚠️ Nominal order *${product.code}* tidak valid.`, messageReply(ctx));
    return;
  }

  const state = await ensureStateLoaded();
  const senderNumber = getSenderNumber(ctx);
  const senderName = ctx.senderName || senderNumber;
  const user = await ensureUserRecord(senderNumber, senderName);

  const existingPending = Object.values(state.orders).find(
    (order) =>
      order.roomId === ctx.roomId &&
      order.senderId === ctx.senderId &&
      ['awaiting_payment', 'awaiting_payment_retry', 'paid', 'processing'].includes(String(order.status || '').toLowerCase()) &&
      order.product.code === product.code &&
      order.target.normalized === validation.normalizedTarget
  );

  if (existingPending) {
    await sendText(
      ctx.roomId,
      [
        '⚠️ Masih ada order aktif untuk produk dan target yang sama.',
        `🆔 Ref    : ${existingPending.localOrderId}`,
        `📌 Status : ${existingPending.status}`,
        `🔎 Cek     : /status ${existingPending.localOrderId}`,
        `🚫 Batal   : /cancel ${existingPending.localOrderId}`,
      ].join('\n'),
      messageReply(ctx)
    );
    return;
  }

  const balanceAvailable = Math.max(0, Math.round(Number(user?.balance || 0)));
  const usedBalance = wantsBalanceOnly ? amount : 0;
  const remainingAmount = wantsBalanceOnly ? 0 : amount;

  if (wantsBalanceOnly && balanceAvailable < amount) {
    await sendText(
      ctx.roomId,
      [
        '⚠️ *SALDO TIDAK MENCUKUPI*',
        '━━━━━━━━━━━━━━━━━━━━',
        `📦 Produk   : ${product.code} — ${truncate(product.name, 36)}`,
        `🎯 Target   : ${validation.normalizedTarget}`,
        `💰 Tagihan  : ${formatRupiah(amount)}`,
        `💼 Saldo    : ${formatRupiah(balanceAvailable)}`,
        '',
        'Gunakan kata *saldo* hanya jika ingin bayar penuh dari saldo internal.',
        'Kalau ingin lanjut lewat QRIS, kirim ulang tanpa kata *saldo*.',
      ].join('\n'),
      messageReply(ctx)
    );
    await sendText(ctx.roomId, renderOrderGuide('/'));
    return;
  }

  if (usedBalance > 0) {
    const debitResult = await deductUserBalance(senderNumber, usedBalance, {
      senderName,
      strict: true,
      opId: `order_balance_deduct:${senderNumber}:${product.code}:${validation.normalizedTarget}:${Date.now()}`,
      type: 'order_balance_deduct',
      note: `Potong saldo untuk order ${product.code}`,
      source: 'order_create',
    });
    if (!debitResult.ok) {
      await sendText(
        ctx.roomId,
        [
          '⚠️ *SALDO TIDAK MENCUKUPI*',
          '━━━━━━━━━━━━━━━━━━━━',
          `📦 Produk   : ${product.code} — ${truncate(product.name, 36)}`,
          `🎯 Target   : ${validation.normalizedTarget}`,
          `💰 Tagihan  : ${formatRupiah(amount)}`,
          `💼 Saldo    : ${formatRupiah(Math.max(0, Math.round(Number(user?.balance || 0))))}`,
        ].join('\n'),
        messageReply(ctx)
      );
      return;
    }
  }

  const order = await createOrderRecord({
    roomId: ctx.roomId,
    senderId: ctx.senderId,
    senderNumber,
    senderName,
    sourceCommand: command,
    amount,
    baseAmount,
    estimatedProfit,
    remainingAmount,
    usedBalance,
    qty,
    product,
    target: {
      raw: targetRaw,
      target: normalizedTarget,
      zone: validation.zone || '',
      normalized: validation.normalizedTarget,
    },
    gameCheck,
  });

  if (remainingAmount <= 0) {
    order.deposit.status = 'success';
    order.deposit.method = 'SALDO';
    order.deposit.amountReceived = usedBalance;
    order.paymentFlow.usedDeposit = 0;
    order.history.push({ at: nowIso(), action: 'balance_payment_complete', note: `Order dibayar penuh menggunakan saldo internal ${usedBalance}.` });
    order.updatedAt = nowIso();
    await persistState();
    await appendFlowixHistory(order, 'balance_payment_complete', 'success', {
      summary: `Order dibayar penuh menggunakan saldo internal ${usedBalance}.`,
      balanceUsed: usedBalance,
      paymentSource: 'balance',
    });
    await registerUserIfNeeded(senderNumber, senderName);

    await sendText(
      ctx.roomId,
      [
        '✅ *PEMBAYARAN MENGGUNAKAN SALDO INTERNAL*',
        '━━━━━━━━━━━━━━━━━━━━',
        `🆔 Ref      : ${order.localOrderId}`,
        `📦 Produk   : ${order.product.code} — ${truncate(order.product.name, 36)}`,
        `🎯 Target   : ${order.target.normalized}`,
        `💼 Saldo    : ${formatRupiah(usedBalance)}`,
        '',
        '🚀 Order langsung diproses tanpa deposit QRIS.',
      ].join('\n'),
      messageReply(ctx)
    );

    await processPaidOrder(order, 'balance');
    return;
  }

  try {
    await tryCreateDepositForOrder(order, { forceRefreshMethods: true, source: 'order_create' });
    await syncWebhookIfNeeded(false).catch(() => null);

    const caption = renderOrderCaption(order);
    const qrPayload = await buildDepositQrPayload(order, caption);

    if (qrPayload) {
      await sendMessage(ctx.roomId, qrPayload, messageReply(ctx));
    } else {
      await sendText(ctx.roomId, `${caption}\n\n🔗 Pay URL : ${safeString(order.deposit.payUrl)}`, messageReply(ctx));
    }

    await sendText(ctx.roomId, renderOrderGuide('/'));
    await sendText(ctx.roomId, renderQuickCommands('/'));
  } catch (error) {
    if (isFlowixRateLimitError(error)) {
      scheduleDepositRetry(order, error, 'order_create');
      order.history.push({ at: nowIso(), action: 'deposit_retry_scheduled', note: error.message });
      await persistState();
      await appendFlowixHistory(order, 'deposit_retry_scheduled', 'retry_scheduled', {
        summary: `Deposit QRIS dijadwalkan ulang karena rate limit: ${error.message}`,
        note: error.message,
      });
      await notifyDepositRetryScheduled(order, messageReply(ctx));
      return;
    }

    if (usedBalance > 0) {
      await addUserBalance(senderNumber, usedBalance, {
        senderName,
        opId: `refund_deposit_create_failed:${order.localOrderId}`,
        type: 'refund_deposit_create_failed',
        note: `Kembalikan saldo karena deposit gagal dibuat untuk ${order.localOrderId}`,
        orderId: order.localOrderId,
        ref: order.localOrderId,
        source: 'deposit_create_failed',
        countAsRefund: true,
      });
    }

    order.status = 'deposit_create_failed';
    order.updatedAt = nowIso();
    order.history.push({ at: nowIso(), action: 'deposit_create_failed', note: error.message });
    await persistState();
    await appendFlowixHistory(order, 'deposit_create_failed', 'failed', {
      summary: `Gagal membuat deposit QRIS: ${error.message}`,
      note: error.message,
    });

    await sendText(
      ctx.roomId,
      [
        '❌ *GAGAL MEMBUAT DEPOSIT QRIS*',
        '━━━━━━━━━━━━━━━━━━━━',
        `🆔 Ref      : ${order.localOrderId}`,
        `📝 Error    : ${error.message}`,
        usedBalance > 0 ? `💼 Saldo dikembalikan : ${formatRupiah(usedBalance)}` : '',
        '',
        'Silakan cek kembali channel QRIS atau nominal minimum dan maksimum pada akun Flowix.',
      ].filter(Boolean).join('\n'),
      messageReply(ctx)
    );
  }
}

export async function handleMessage(dependencies) {
  const {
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
    testSendImage,
  } = dependencies;

  await ensureBackgroundReady(waClient, logStyle);

  let isCmd = false;
  let usedPrefix = '';
  let command = '';
  let args = [];

  for (const p of config.client.prefix) {
    if (msgText.startsWith(p)) {
      isCmd = true;
      usedPrefix = p;
      break;
    }
  }

  if (ctx.command) {
    command = String(ctx.command || '').toLowerCase();
    args = ctx.args || msgText.split(/\s+/).slice(1);
    usedPrefix = isCmd ? usedPrefix : config.client.prefix[0];
  } else if (isCmd) {
    args = msgText.slice(usedPrefix.length).trim().split(/\s+/);
    command = String(args.shift() || '').toLowerCase();
  } else if (!config.client.prefixRequired) {
    args = msgText.trim().split(/\s+/);
    command = String(args.shift() || '').toLowerCase();
    usedPrefix = '';
  } else {
    return;
  }

  if (!command) return;
  if (ctx.isFromMe && !isCmd) return;

  try {
    if (SIMPLE_COMMANDS.has(command)) {
      switch (command) {
        case 'menu':
        case 'help':
          await handleMenuCommand(ctx, args, config);
          logStyle.success(`Executed command [${usedPrefix}${command}] for ${sender}`);
          return;

        case 'ping': {
          const latency = Date.now() - (ctx.timestamp || Date.now());
          const health = await healthCheckIfNeeded(false);
          await sendText(
            ctx.roomId,
            [
              '🏓 *BOT STATUS*',
              '━━━━━━━━━━━━━━━━━━━━',
              `⚡ Latency : ${latency}ms`,
              `🕒 Uptime  : ${formatUptime()}`,
              `🧠 Mode    : ${config.env.mode}`,
              `🔌 Flowix  : ${health.ok ? 'Online ✅' : `Error ❌ (${health.error || 'unknown'})`}`,
            ].join('\n'),
            messageReply(ctx)
          );
          logStyle.success(`Executed command [${usedPrefix}${command}] for ${sender}`);
          return;
        }

        case 'provider':
        case 'produk':
          if (!args[0]) {
            await sendText(ctx.roomId, '📝 Format: /produk <kode_provider>\nContoh: /produk ML', messageReply(ctx));
            return;
          }
          await handleProviderCommand(ctx, args[0]);
          logStyle.success(`Executed command [${usedPrefix}${command}] for ${sender}`);
          return;

        case 'cari':
        case 'search':
        case 'find':
          await handleSearchCommand(ctx, args, config);
          logStyle.success(`Executed command [${usedPrefix}${command}] for ${sender}`);
          return;

        case 'status':
          await handleStatusCommand(ctx, args);
          logStyle.success(`Executed command [${usedPrefix}${command}] for ${sender}`);
          return;

        case 'statusfull':
        case 'detailtrx':
          if (!isAdminUser(ctx)) {
            await sendText(ctx.roomId, '⛔ Command ini khusus owner atau admin bot.', messageReply(ctx));
            return;
          }
          await handleStatusFullCommand(ctx, args);
          logStyle.success(`Executed command [${usedPrefix}${command}] for ${sender}`);
          return;

        case 'cancel':
        case 'batal':
          await handleCancelCommand(ctx, args);
          logStyle.success(`Executed command [${usedPrefix}${command}] for ${sender}`);
          return;

        case 'saldo':
          await handleBalanceCommand(ctx);
          logStyle.success(`Executed command [${usedPrefix}${command}] for ${sender}`);
          return;

        case 'akun':
        case 'me':
          await handleAccountCommand(ctx);
          logStyle.success(`Executed command [${usedPrefix}${command}] for ${sender}`);
          return;

        case 'admin':
        case 'owner':
        case 'income':
        case 'report':
        case 'users':
        case 'cache':
          if (!isAdminUser(ctx)) {
            await sendText(ctx.roomId, '⛔ Command ini khusus owner atau admin bot.', messageReply(ctx));
            return;
          }
          if (command === 'admin' || command === 'owner') await handleAdminCommand(ctx);
          else if (command === 'income' || command === 'report') await handleIncomeCommand(ctx);
          else if (command === 'users') await handleUsersCommand(ctx);
          else if (command === 'cache') await handleCacheCommand(ctx);
          logStyle.success(`Executed command [${usedPrefix}${command}] for ${sender}`);
          return;

        case 'cekid':
        case 'cekidgame':
        case 'checkid':
        case 'cekgame':
        case 'nickname':
        case 'nick':
          await handleGameCheckCommand(ctx, args);
          logStyle.success(`Executed command [${usedPrefix}${command}] for ${sender}`);
          return;

        case 'order':
        case 'tp':
          await handleOrderCommand(ctx, command, args);
          logStyle.success(`Executed command [${usedPrefix}${command}] for ${sender}`);
          return;

        case 'test:text':
          logStyle.info(`🧪 Test command triggered by ${sender}`);
          await testSendText(ctx.roomId, messageReply(ctx));
          return;

        case 'test:image':
          logStyle.info(`🧪 Image test triggered by ${sender}`);
          await testSendImage(ctx.roomId, messageReply(ctx));
          return;

        case 'reset':
          if (isAdminUser(ctx)) {
            logStyle.warn(`🔐 Session reset requested by owner/self: ${sender}`);
            await sendText(ctx.roomId, '🔄 Session akan di-reset sekarang...', messageReply(ctx));
            await SessionManager.reset();
            setTimeout(() => initClient(), 2000);
          } else {
            logStyle.warn(`Unauthorized reset attempt by ${sender}`);
            await sendText(ctx.roomId, '⛔ Command reset hanya tersedia untuk owner.', messageReply(ctx));
          }
          return;
      }
    }

    const cache = await getAllProducts(false);
    const provider = findProvider(command, cache);
    if (provider) {
      await handleProviderCommand(ctx, command);
      logStyle.success(`Executed provider command [${usedPrefix}${command}] for ${sender}`);
      return;
    }
  } catch (error) {
    logStyle.error(`Command error [${usedPrefix}${command}]: ${error.message}`);
    await sendText(ctx.roomId, `❌ Terjadi error saat memproses command.\n\n${error.message}`, messageReply(ctx));
  }
}

patchExpressJsonForRawBody();
patchExpressUseAndListen();
patchZaileysRuntimeCapture();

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
