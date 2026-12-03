const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.VERCEL ? '/tmp/linkgate-data' : path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'database.json');

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(key, 'hex'), Buffer.from(derived, 'hex'));
}

function normalizePhone(input) {
  if (!input) return '';
  let digits = String(input).replace(/[^\d]/g, '');
  if (digits.startsWith('880') && digits.length === 13) {
    digits = '0' + digits.slice(3);
  }
  return digits;
}

function normalizeMac(mac) {
  if (!mac) return '';
  return String(mac).replace(/-/g, ':').toUpperCase().trim();
}

function createInitialData() {
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  const HOUR = 60 * 60 * 1000;
  const MIN = 60 * 1000;

  return {
    settings: {
      networkName: 'Happy Family WiFi',
      portalTitle: 'WiFi Access',
      uamSecret: 'linkgate-uam-2026',
      radiusSecret: 'linkgate-rad-2026',
      radiusAuthPort: 1812,
      radiusAcctPort: 1813,
      coaPort: 3799,
      routerIp: '192.168.10.1',
      freeEnabled: true,
      freeDurationMinutes: 10,
      freeCooldownHours: 2,
      defaultLang: 'en',
      adminUsername: 'admin',
      adminPasswordHash: hashPassword('admin1234'),
    },
    members: [
      {
        id: 'mem_1',
        phone: '01711223344',
        name: 'Amma (Home)',
        category: 'family',
        isLifetime: true,
        expiresAt: null,
        enabled: true,
        createdAt: now - 45 * DAY,
        lastLoginAt: now - 25 * MIN,
        notes: 'Primary family device',
      },
      {
        id: 'mem_2',
        phone: '01819445566',
        name: 'Tanvir Ahmed',
        category: 'paid',
        isLifetime: false,
        expiresAt: now + 26 * DAY,
        enabled: true,
        createdAt: now - 4 * DAY,
        lastLoginAt: now - 12 * MIN,
        notes: '1 month plan',
      },
      {
        id: 'mem_3',
        phone: '01912778899',
        name: 'Farhana Akter',
        category: 'paid',
        isLifetime: false,
        expiresAt: now + 82 * DAY,
        enabled: true,
        createdAt: now - 8 * DAY,
        lastLoginAt: now - 3 * HOUR,
        notes: '3 month plan',
      },
      {
        id: 'mem_4',
        phone: '01675334455',
        name: 'Kamrul Hasan',
        category: 'paid',
        isLifetime: false,
        expiresAt: now - 2 * DAY,
        enabled: true,
        createdAt: now - 32 * DAY,
        lastLoginAt: now - 2 * DAY,
        notes: 'Expired 1 month plan',
      },
    ],
    freeLogs: [
      {
        id: 'free_1',
        phone: '01755889900',
        mac: 'A4:83:E7:21:4C:10',
        ip: '10.1.30.14',
        startedAt: now - 35 * MIN,
        expiresAt: now - 25 * MIN,
        cooldownUntil: now + 85 * MIN,
        durationMinutes: 10,
      },
      {
        id: 'free_2',
        phone: '01844112233',
        mac: '7C:D1:C3:88:1F:02',
        ip: '10.1.30.22',
        startedAt: now - 4 * HOUR,
        expiresAt: now - 4 * HOUR + 10 * MIN,
        cooldownUntil: now - 2 * HOUR + 10 * MIN,
        durationMinutes: 10,
      },
    ],
    sessions: [
      {
        id: 'ses_1',
        sessionId: 'rad-001',
        phone: '01711223344',
        name: 'Amma (Home)',
        mac: 'B8:27:EB:45:12:9A',
        ip: '10.1.30.11',
        type: 'family',
        startedAt: now - 25 * MIN,
        expiresAt: null,
        status: 'active',
        source: 'demo',
      },
      {
        id: 'ses_2',
        sessionId: 'rad-002',
        phone: '01819445566',
        name: 'Tanvir Ahmed',
        mac: 'D4:61:9D:11:7A:4E',
        ip: '10.1.30.12',
        type: 'paid',
        startedAt: now - 12 * MIN,
        expiresAt: now + 26 * DAY,
        status: 'active',
        source: 'demo',
      },
      {
        id: 'ses_3',
        sessionId: 'rad-003',
        phone: '01755889900',
        name: 'Free Guest',
        mac: 'A4:83:E7:21:4C:10',
        ip: '10.1.30.14',
        type: 'free',
        startedAt: now - 35 * MIN,
        expiresAt: now - 25 * MIN,
        status: 'expired',
        source: 'demo',
      },
    ],
    activityLog: [
      { ts: now - 18 * HOUR, type: 'paid' },
      { ts: now - 16 * HOUR, type: 'free' },
      { ts: now - 14 * HOUR, type: 'free' },
      { ts: now - 11 * HOUR, type: 'paid' },
      { ts: now - 9 * HOUR, type: 'free' },
      { ts: now - 7 * HOUR, type: 'free' },
      { ts: now - 6 * HOUR, type: 'paid' },
      { ts: now - 5 * HOUR, type: 'free' },
      { ts: now - 4 * HOUR, type: 'free' },
      { ts: now - 3 * HOUR, type: 'paid' },
      { ts: now - 2 * HOUR, type: 'free' },
      { ts: now - 1 * HOUR, type: 'free' },
      { ts: now - 35 * MIN, type: 'free' },
      { ts: now - 25 * MIN, type: 'family' },
      { ts: now - 12 * MIN, type: 'paid' },
    ],
    usageDaily: [],
  };
}

let state = null;

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function load() {
  ensureDir();
  if (!fs.existsSync(DB_PATH)) {
    state = createInitialData();
    save();
    return state;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    state = JSON.parse(raw);
    if (!state.activityLog) state.activityLog = [];
    if (!state.freeLogs) state.freeLogs = [];
    if (!state.sessions) state.sessions = [];
    if (!state.members) state.members = [];
    if (!state.usageDaily) state.usageDaily = [];
    // Normalize any previously saved hyphenated MACs (e.g. AE-71-... -> AE:71:...)
    for (const m of state.members) {
      if (m.boundMac) m.boundMac = normalizeMac(m.boundMac);
    }
    for (const f of state.freeLogs) {
      if (f.mac) f.mac = normalizeMac(f.mac);
    }
    for (const s of state.sessions) {
      if (s.mac) s.mac = normalizeMac(s.mac);
    }
  } catch (err) {
    console.error('[DB] Failed to read database.json, recreating:', err.message);
    state = createInitialData();
    save();
  }
  return state;
}

function save() {
  ensureDir();
  const tmpPath = DB_PATH + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

function getState() {
  if (!state) load();
  pruneExpiredSessions();
  return state;
}

function pruneExpiredSessions() {
  if (!state) return;
  const now = Date.now();
  let changed = false;
  for (const s of state.sessions) {
    if (s.status === 'active' && s.expiresAt && s.expiresAt <= now) {
      s.status = 'expired';
      changed = true;
    }
  }
  if (changed) save();
}

function checkMemberAccess(rawPhone, mac = '', deviceId = '') {
  const db = getState();
  const phone = normalizePhone(rawPhone);
  const member = db.members.find((m) => m.phone === phone);
  if (!member) {
    return { ok: false, reason: 'not_found' };
  }
  if (!member.enabled) {
    return { ok: false, reason: 'disabled', member };
  }
  const now = Date.now();
  if (!member.isLifetime && member.expiresAt && member.expiresAt <= now) {
    return { ok: false, reason: 'expired', member };
  }

  // Strict 1-Number = 1-Device Lock (MAC + Device Token)
  const cleanMac = normalizeMac(mac);
  const cleanDevice = deviceId ? String(deviceId).trim() : '';
  const boundMac = normalizeMac(member.boundMac);

  if (boundMac && isRealMac(cleanMac) && boundMac !== cleanMac) {
    return { ok: false, reason: 'device_locked', member };
  }
  if (member.boundDeviceId && cleanDevice && !isRealMac(cleanMac) && member.boundDeviceId !== cleanDevice) {
    return { ok: false, reason: 'device_locked', member };
  }
  if (member.boundDeviceId && cleanDevice && boundMac && isRealMac(cleanMac)) {
    // Both present: MAC already matched above
  } else if (member.boundDeviceId && cleanDevice && member.boundDeviceId !== cleanDevice && !boundMac) {
    return { ok: false, reason: 'device_locked', member };
  }

  // Session timeout in seconds (cap at 30 days per RADIUS session; router can re-auth after)
  let sessionTimeoutSec = 30 * 24 * 3600;
  if (!member.isLifetime && member.expiresAt) {
    sessionTimeoutSec = Math.max(60, Math.floor((member.expiresAt - now) / 1000));
    sessionTimeoutSec = Math.min(sessionTimeoutSec, 30 * 24 * 3600);
  }
  return { ok: true, member, sessionTimeoutSec };
}

function isRealIp(ip) {
  if (!ip) return false;
  const clean = String(ip).replace(/^::ffff:/, '').trim();
  return clean && clean !== '127.0.0.1' && clean !== '::1' && clean !== 'localhost';
}

function isRealMac(mac) {
  if (!mac) return false;
  const clean = String(mac).toUpperCase().trim();
  return clean && !clean.startsWith('PC-DEMO') && clean !== 'PC-LOCAL';
}

function checkFreeAccess(rawPhone, mac, ip = '', deviceId = '') {
  const db = getState();
  const phone = normalizePhone(rawPhone);
  const cleanMac = normalizeMac(mac);
  const cleanIp = ip ? String(ip).replace(/^::ffff:/, '').trim() : '';
  const cleanDevice = deviceId ? String(deviceId).trim() : '';
  const now = Date.now();

  if (!db.settings.freeEnabled) {
    return { ok: false, reason: 'free_disabled' };
  }

  const matchesIdentity = (entry) => {
    if (phone && entry.phone && entry.phone === phone) return true;
    if (isRealMac(cleanMac) && entry.mac && entry.mac === cleanMac) return true;
    if (isRealIp(cleanIp) && entry.ip && entry.ip === cleanIp) return true;
    if (cleanDevice && entry.deviceId && entry.deviceId === cleanDevice) return true;
    return false;
  };

  // Check if there is an active (or briefly disconnected while WiFi toggled) free session still within time
  const activeSession = db.sessions.find(
    (s) =>
      (s.status === 'active' || s.status === 'disconnected') &&
      s.type === 'free' &&
      s.expiresAt > now &&
      matchesIdentity(s)
  );
  if (activeSession) {
    activeSession.status = 'active';
    const remainingSec = Math.max(1, Math.floor((activeSession.expiresAt - now) / 1000));
    return {
      ok: true,
      resumed: true,
      session: activeSession,
      sessionTimeoutSec: remainingSec,
      expiresAt: activeSession.expiresAt,
    };
  }

  // 4-Layer Cooldown Check: phone OR MAC OR WiFi IP OR persistent device token
  const recentLog = db.freeLogs
    .filter((log) => log.cooldownUntil > now && matchesIdentity(log))
    .sort((a, b) => b.cooldownUntil - a.cooldownUntil)[0];

  if (recentLog) {
    return {
      ok: false,
      reason: 'cooldown',
      cooldownUntil: recentLog.cooldownUntil,
      waitSeconds: Math.ceil((recentLog.cooldownUntil - now) / 1000),
      matchedBy:
        isRealMac(cleanMac) && recentLog.mac === cleanMac
          ? 'mac'
          : cleanDevice && recentLog.deviceId === cleanDevice
          ? 'device'
          : isRealIp(cleanIp) && recentLog.ip === cleanIp
          ? 'ip'
          : 'phone',
    };
  }

  const durationMin = Math.max(1, Number(db.settings.freeDurationMinutes) || 10);
  const cooldownHrs = Math.max(0.1, Number(db.settings.freeCooldownHours) || 2);
  const sessionTimeoutSec = Math.round(durationMin * 60);
  const expiresAt = now + sessionTimeoutSec * 1000;
  const cooldownUntil = expiresAt + Math.round(cooldownHrs * 3600 * 1000);

  return {
    ok: true,
    resumed: false,
    sessionTimeoutSec,
    expiresAt,
    cooldownUntil,
    durationMinutes: durationMin,
  };
}

function recordMemberSession({ phone, mac, ip, deviceId = '', source = 'portal', sessionId = null }) {
  const db = getState();
  const cleanPhone = normalizePhone(phone);
  const member = db.members.find((m) => m.phone === cleanPhone);
  const now = Date.now();
  const cleanMac = normalizeMac(mac) || 'PC-DEMO-CLIENT';
  const cleanDevice = deviceId ? String(deviceId).trim() : '';

  if (member) {
    member.lastLoginAt = now;
    // Auto-bind to first device on login
    if (!member.boundMac && isRealMac(cleanMac)) {
      member.boundMac = cleanMac;
    }
    if (!member.boundDeviceId && cleanDevice) {
      member.boundDeviceId = cleanDevice;
    }
  }

  // Mark previous active session for same phone+mac as disconnected
  for (const s of db.sessions) {
    if (s.status === 'active' && s.phone === cleanPhone && s.mac === cleanMac) {
      s.status = 'disconnected';
    }
  }

  const session = {
    id: 'ses_' + crypto.randomBytes(6).toString('hex'),
    sessionId: sessionId || 'ses-' + Date.now(),
    phone: cleanPhone,
    name: member ? member.name : cleanPhone,
    mac: cleanMac,
    ip: ip || '10.1.30.50',
    type: member ? member.category : 'paid',
    startedAt: now,
    expiresAt: member && !member.isLifetime ? member.expiresAt : null,
    status: 'active',
    source,
  };

  db.sessions.unshift(session);
  db.sessions = db.sessions.slice(0, 200);
  db.activityLog.push({ ts: now, type: session.type });
  db.activityLog = db.activityLog.slice(-500);
  save();
  return session;
}

function recordFreeSession({ phone, mac, ip, deviceId = '', expiresAt, cooldownUntil, durationMinutes, source = 'portal', sessionId = null }) {
  const db = getState();
  const cleanPhone = normalizePhone(phone);
  const cleanMac = normalizeMac(mac) || 'PC-DEMO-FREE';
  const cleanIp = ip ? String(ip).replace(/^::ffff:/, '').trim() : '10.1.30.99';
  const now = Date.now();

  const freeLog = {
    id: 'free_' + crypto.randomBytes(6).toString('hex'),
    phone: cleanPhone,
    mac: cleanMac,
    ip: cleanIp,
    deviceId: deviceId || '',
    startedAt: now,
    expiresAt,
    cooldownUntil,
    durationMinutes,
  };
  db.freeLogs.unshift(freeLog);
  db.freeLogs = db.freeLogs.slice(0, 500);

  const session = {
    id: 'ses_' + crypto.randomBytes(6).toString('hex'),
    sessionId: sessionId || 'free-' + Date.now(),
    phone: cleanPhone,
    name: 'Free Guest',
    mac: cleanMac,
    ip: cleanIp,
    deviceId: deviceId || '',
    type: 'free',
    startedAt: now,
    expiresAt,
    status: 'active',
    source,
  };
  db.sessions.unshift(session);
  db.sessions = db.sessions.slice(0, 200);
  db.activityLog.push({ ts: now, type: 'free' });
  db.activityLog = db.activityLog.slice(-500);
  save();
  return { session, freeLog };
}

function disconnectSessionById(id) {
  const db = getState();
  const session = db.sessions.find((s) => s.id === id || s.sessionId === id);
  if (!session) return null;
  session.status = 'disconnected';
  session.disconnectedAt = Date.now();
  save();
  return session;
}

function getDateKey(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Records cumulative session bytes from RADIUS Accounting Interim-Update / Stop
 * without double-counting, and aggregates into daily per-user usage buckets.
 */
function recordAccountingUsage({ phone, mac, sessionId, bytesIn = 0, bytesOut = 0 }) {
  const db = getState();
  const cleanPhone = normalizePhone(phone);
  const cleanMac = mac ? String(mac).toUpperCase().trim() : '';

  const session = db.sessions.find(
    (s) =>
      (sessionId && s.sessionId === sessionId) ||
      (s.status === 'active' &&
        ((cleanPhone && s.phone === cleanPhone) || (isRealMac(cleanMac) && s.mac === cleanMac)))
  );

  const prevIn = session ? Number(session.bytesIn || 0) : 0;
  const prevOut = session ? Number(session.bytesOut || 0) : 0;
  const deltaIn = Math.max(0, bytesIn - prevIn);
  const deltaOut = Math.max(0, bytesOut - prevOut);
  const now = Date.now();

  if (session) {
    if (sessionId && (!session.sessionId || session.sessionId.startsWith('ses-') || session.sessionId.startsWith('free-'))) {
      session.sessionId = sessionId;
    }
    const elapsedSec = session.lastAcctAt ? Math.max(1, (now - session.lastAcctAt) / 1000) : 30;
    session.downBps = Math.round((deltaOut * 8) / elapsedSec);
    session.upBps = Math.round((deltaIn * 8) / elapsedSec);
    session.lastAcctAt = now;
    session.bytesIn = Math.max(prevIn, bytesIn);
    session.bytesOut = Math.max(prevOut, bytesOut);
  }

  const targetPhone = cleanPhone || (session && session.phone) || cleanMac || 'unknown';
  if (deltaIn > 0 || deltaOut > 0) {
    const dateKey = getDateKey();
    const member = db.members.find((m) => m.phone === targetPhone);
    let bucket = db.usageDaily.find((u) => u.date === dateKey && u.phone === targetPhone);
    if (!bucket) {
      bucket = {
        date: dateKey,
        phone: targetPhone,
        name: member ? member.name : (session && session.name) || 'Free Guest',
        type: member ? member.category : (session && session.type) || 'free',
        bytesIn: 0,
        bytesOut: 0,
      };
      db.usageDaily.unshift(bucket);
      // Keep last 90 days of daily records
      const cutoffKey = getDateKey(Date.now() - 90 * 24 * 3600 * 1000);
      db.usageDaily = db.usageDaily.filter((u) => u.date >= cutoffKey);
    }
    bucket.bytesIn += deltaIn;
    bucket.bytesOut += deltaOut;
    if (member) {
      bucket.name = member.name;
      bucket.type = member.category;
    }
    save();
  }
}

function getUsageSummary(period = 'today') {
  const db = getState();
  const now = Date.now();
  const DAY = 24 * 3600 * 1000;
  const todayKey = getDateKey(now);
  const weekCutoff = getDateKey(now - 6 * DAY);
  const monthCutoff = getDateKey(now - 29 * DAY);

  let todayBytes = 0;
  let weekBytes = 0;
  let monthBytes = 0;

  const userMap = new Map();

  for (const row of db.usageDaily || []) {
    const total = Number(row.bytesIn || 0) + Number(row.bytesOut || 0);
    if (row.date === todayKey) todayBytes += total;
    if (row.date >= weekCutoff) weekBytes += total;
    if (row.date >= monthCutoff) monthBytes += total;

    const include =
      period === 'all' ||
      (period === 'today' && row.date === todayKey) ||
      (period === 'week' && row.date >= weekCutoff) ||
      (period === 'month' && row.date >= monthCutoff);

    if (include) {
      const existing = userMap.get(row.phone) || {
        phone: row.phone,
        name: row.name,
        type: row.type,
        bytesIn: 0,
        bytesOut: 0,
        totalBytes: 0,
      };
      existing.bytesIn += Number(row.bytesIn || 0);
      existing.bytesOut += Number(row.bytesOut || 0);
      existing.totalBytes = existing.bytesIn + existing.bytesOut;
      userMap.set(row.phone, existing);
    }
  }

  const users = Array.from(userMap.values()).sort((a, b) => b.totalBytes - a.totalBytes);
  return {
    period,
    totals: { todayBytes, weekBytes, monthBytes },
    users,
  };
}

function findAutoLoginTarget(mac = '', deviceId = '') {
  const db = getState();
  const cleanMac = normalizeMac(mac);
  const cleanDevice = deviceId ? String(deviceId).trim() : '';
  const now = Date.now();

  if (!isRealMac(cleanMac) && !cleanDevice) return null;

  // 1. Check if this device belongs to an active, valid Member
  const member = db.members.find((m) => {
    if (!m.enabled) return false;
    if (!m.isLifetime && m.expiresAt && m.expiresAt <= now) return false;
    const bMac = normalizeMac(m.boundMac);
    if (isRealMac(cleanMac) && bMac && bMac === cleanMac) return true;
    if (cleanDevice && m.boundDeviceId && m.boundDeviceId === cleanDevice) return true;
    return false;
  });

  if (member) {
    return { mode: 'member', phone: member.phone, member };
  }

  // 2. Check if this device has an unexpired Free WiFi session (e.g., WiFi toggled off/on)
  const freeSession = db.sessions.find((s) => {
    if (s.type !== 'free' || !s.expiresAt || s.expiresAt <= now) return false;
    if (s.status !== 'active' && s.status !== 'disconnected') return false;
    if (isRealMac(cleanMac) && normalizeMac(s.mac) === cleanMac) return true;
    if (cleanDevice && s.deviceId && s.deviceId === cleanDevice) return true;
    return false;
  });

  if (freeSession) {
    return { mode: 'free', phone: freeSession.phone, session: freeSession };
  }

  return null;
}

module.exports = {
  load,
  save,
  getState,
  normalizePhone,
  normalizeMac,
  hashPassword,
  verifyPassword,
  checkMemberAccess,
  checkFreeAccess,
  recordMemberSession,
  recordFreeSession,
  disconnectSessionById,
  recordAccountingUsage,
  getUsageSummary,
  findAutoLoginTarget,
};
