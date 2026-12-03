const express = require('express');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const db = require('./db');
const uam = require('./uam');
const radius = require('./radius');

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Simple in-memory admin session store
const adminTokens = new Map();

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const result = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      result[k] = v;
    }
  });
  return result;
}

function isAdminAuthenticated(req) {
  const cookies = parseCookies(req);
  const token = cookies.lg_admin_session;
  if (!token) return false;
  const sess = adminTokens.get(token);
  if (!sess) return false;
  if (sess.expiresAt < Date.now()) {
    adminTokens.delete(token);
    return false;
  }
  return true;
}

function requireAdmin(req, res, next) {
  if (!isAdminAuthenticated(req)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

function getLocalLanIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push({ name, address: net.address });
      }
    }
  }
  return ips;
}

// Serve static assets
app.use('/assets', express.static(path.join(__dirname, '..', 'public', 'assets')));

// HTML Page Routes
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'portal.html'));
});

app.get('/portal', (req, res) => {
  console.log('[HTTP] GET /portal', req.query);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.sendFile(path.join(__dirname, '..', 'public', 'portal.html'));
});

app.get('/admin/login', (req, res) => {
  if (isAdminAuthenticated(req)) {
    return res.redirect('/admin');
  }
  res.sendFile(path.join(__dirname, '..', 'public', 'admin-login.html'));
});

app.get('/admin', (req, res) => {
  if (!isAdminAuthenticated(req)) {
    return res.redirect('/admin/login');
  }
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, '..', 'public', 'admin.html'));
});

// ==========================================
// PORTAL PUBLIC API
// ==========================================

app.get('/api/portal/config', (req, res) => {
  const { settings } = db.getState();
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json({
    networkName: settings.networkName,
    portalTitle: settings.portalTitle,
    freeEnabled: settings.freeEnabled,
    freeDurationMinutes: settings.freeDurationMinutes,
    freeCooldownHours: settings.freeCooldownHours,
    defaultLang: settings.defaultLang || 'bn',
  });
});

app.post('/api/portal/member-login', (req, res) => {
  const { phone, mac, ip, uamip, uamport, challenge, userurl, deviceId: bodyDeviceId } = req.body || {};
  const cleanPhone = db.normalizePhone(phone);

  if (!cleanPhone || cleanPhone.length < 6) {
    return res.status(400).json({ ok: false, reason: 'invalid_phone' });
  }

  const deviceId = getOrCreateDeviceId(req, res, bodyDeviceId);
  const check = db.checkMemberAccess(cleanPhone, mac || '', deviceId);
  if (!check.ok) {
    return res.status(403).json({
      ok: false,
      reason: check.reason,
      expiresAt: check.member ? check.member.expiresAt : null,
    });
  }

  const state = db.getState();

  // Bind device immediately on first login
  const session = db.recordMemberSession({
    phone: cleanPhone,
    mac: mac || 'PC-DEMO-CLIENT',
    ip: ip || req.ip || '127.0.0.1',
    deviceId,
    source: uamip && challenge ? 'radius' : 'portal-demo',
  });

  // Real Cudy WR1500 CoovaChilli UAM flow
  if (uamip && challenge) {
    const redirectUrl = uam.buildChilliLogonUrl({
      uamip,
      uamport: uamport || '3990',
      challenge,
      username: `member:${cleanPhone}`,
      password: state.settings.radiusSecret || 'linkgate',
      uamSecret: state.settings.uamSecret || '',
      userurl: userurl || '',
    });
    return res.json({
      ok: true,
      mode: 'router',
      redirectUrl,
      deviceId,
      member: {
        name: check.member.name,
        phone: check.member.phone,
        category: check.member.category,
        isLifetime: check.member.isLifetime,
        expiresAt: check.member.expiresAt,
      },
    });
  }

  // PC Demo / Local Test Mode
  return res.json({
    ok: true,
    mode: 'demo',
    deviceId,
    session,
    member: {
      name: check.member.name,
      phone: check.member.phone,
      category: check.member.category,
      isLifetime: check.member.isLifetime,
      expiresAt: check.member.expiresAt,
    },
  });
});

function getOrCreateDeviceId(req, res, bodyDeviceId) {
  const cookies = parseCookies(req);
  let deviceId = cookies.lg_device_id || (bodyDeviceId ? String(bodyDeviceId).trim() : '');
  if (!deviceId || deviceId.length < 8) {
    deviceId = 'dev_' + crypto.randomBytes(12).toString('hex');
  }
  res.setHeader(
    'Set-Cookie',
    `lg_device_id=${encodeURIComponent(deviceId)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${365 * 24 * 3600}`
  );
  return deviceId;
}

app.post('/api/portal/check-device', (req, res) => {
  const { mac, ip, deviceId: bodyDeviceId } = req.body || {};
  const cookies = parseCookies(req);
  const deviceId = cookies.lg_device_id || bodyDeviceId || '';
  const clientIp = ip || req.ip || '';
  const check = db.checkFreeAccess('', mac || '', clientIp, deviceId);
  if (!check.ok && check.reason === 'cooldown') {
    return res.json({
      inCooldown: true,
      waitSeconds: check.waitSeconds,
      cooldownUntil: check.cooldownUntil,
      matchedBy: check.matchedBy,
    });
  }
  res.json({ inCooldown: false });
});

// Silent auto-reconnect when a known Member or active Free user toggles WiFi off/on
app.post('/api/portal/auto-login', (req, res) => {
  const { mac, ip, uamip, uamport, challenge, userurl, deviceId: bodyDeviceId } = req.body || {};
  if (!uamip || !challenge) {
    return res.json({ autoLogin: false });
  }
  const cookies = parseCookies(req);
  const deviceId = cookies.lg_device_id || bodyDeviceId || '';
  const target = db.findAutoLoginTarget(mac || '', deviceId);
  if (!target) {
    return res.json({ autoLogin: false });
  }

  const state = db.getState();
  const username = target.mode === 'member' ? `member:${target.phone}` : `free:${target.phone}`;
  const redirectUrl = uam.buildChilliLogonUrl({
    uamip,
    uamport: uamport || '3990',
    challenge,
    username,
    password: state.settings.radiusSecret || 'linkgate',
    uamSecret: state.settings.uamSecret || '',
    userurl: userurl || '',
  });

  if (target.mode === 'member') {
    db.recordMemberSession({
      phone: target.phone,
      mac: mac || target.member.boundMac || '',
      ip: ip || req.ip || '',
      deviceId,
      source: 'radius',
    });
  }

  return res.json({
    autoLogin: true,
    mode: target.mode,
    phone: target.phone,
    redirectUrl,
  });
});

app.post('/api/portal/free-login', (req, res) => {
  const { phone, mac, ip, uamip, uamport, challenge, userurl, deviceId: bodyDeviceId } = req.body || {};
  const cleanPhone = db.normalizePhone(phone);

  if (!cleanPhone || cleanPhone.length < 6) {
    return res.status(400).json({ ok: false, reason: 'invalid_phone' });
  }

  const deviceId = getOrCreateDeviceId(req, res, bodyDeviceId);
  const clientMac = mac || 'PC-DEMO-FREE';
  const clientIp = ip || req.ip || '127.0.0.1';
  const check = db.checkFreeAccess(cleanPhone, clientMac, clientIp, deviceId);

  if (!check.ok) {
    return res.status(403).json({
      ok: false,
      reason: check.reason,
      waitSeconds: check.waitSeconds || 0,
      cooldownUntil: check.cooldownUntil || null,
      matchedBy: check.matchedBy || 'phone',
    });
  }

  const state = db.getState();

  // Save free session immediately with all 4 identifiers (phone, MAC, WiFi IP, deviceId)
  let session = check.session;
  if (!check.resumed) {
    const created = db.recordFreeSession({
      phone: cleanPhone,
      mac: clientMac,
      ip: clientIp,
      deviceId,
      expiresAt: check.expiresAt,
      cooldownUntil: check.cooldownUntil,
      durationMinutes: check.durationMinutes,
      source: uamip && challenge ? 'radius' : 'portal-demo',
    });
    session = created.session;
  }

  // Real Cudy WR1500 CoovaChilli UAM flow
  if (uamip && challenge) {
    const redirectUrl = uam.buildChilliLogonUrl({
      uamip,
      uamport: uamport || '3990',
      challenge,
      username: `free:${cleanPhone}`,
      password: state.settings.radiusSecret || 'linkgate',
      uamSecret: state.settings.uamSecret || '',
      userurl: userurl || '',
    });
    return res.json({
      ok: true,
      mode: 'router',
      redirectUrl,
      deviceId,
      expiresAt: check.expiresAt,
      durationMinutes: state.settings.freeDurationMinutes,
    });
  }

  // PC Demo / Local Test Mode
  return res.json({
    ok: true,
    mode: 'demo',
    resumed: check.resumed,
    deviceId,
    session,
    expiresAt: check.expiresAt,
    cooldownHours: state.settings.freeCooldownHours,
    durationMinutes: state.settings.freeDurationMinutes,
  });
});

app.post('/api/portal/disconnect', (req, res) => {
  const { sessionId } = req.body || {};
  if (sessionId) {
    db.disconnectSessionById(sessionId);
  }
  res.json({ ok: true });
});

app.get('/api/portal/session-info', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const state = db.getState();
  const phone = db.normalizePhone(req.query.phone || '');
  const mac = req.query.mac ? String(req.query.mac).replace(/-/g, ':').toUpperCase().trim() : '';
  const active = state.sessions.find(
    (s) =>
      s.status === 'active' &&
      ((phone && s.phone === phone) || (mac && s.mac === mac))
  );
  if (!active) return res.json({ found: false });
  res.json({
    found: true,
    sessionId: active.id,
    phone: active.phone,
    type: active.type,
    isLifetime: !active.expiresAt,
    expiresAt: active.expiresAt,
    startedAt: active.startedAt,
  });
});

// ==========================================
// LAN CABLE AGENT API (Reports MAC + Live Bandwidth without touching Happy Family WiFi)
// ==========================================

app.post('/api/agent/lan-report', (req, res) => {
  const state = db.getState();
  const { secret, hostname, mac, ip, bytesIn, bytesOut, downBps, upBps } = req.body || {};

  if (!secret || secret !== (state.settings.radiusSecret || 'linkgate-rad-2026')) {
    return res.status(401).json({ error: 'Invalid secret' });
  }

  const cleanMac = db.normalizeMac(mac || '');
  if (!cleanMac) {
    return res.status(400).json({ error: 'MAC address required' });
  }

  const cleanIp = ip ? String(ip).trim() : 'LAN';
  const deviceLabel = (hostname || '').trim() || `LAN-${cleanMac.slice(-5).replace(/:/g, '')}`;
  const lanId = `LAN-${cleanMac.slice(-5).replace(/:/g, '')}`;
  const now = Date.now();

  // 1. Auto-register LAN device as Family · Lifetime member if not already in members
  let member = state.members.find((m) => db.normalizeMac(m.boundMac) === cleanMac || m.phone === lanId);
  if (!member) {
    member = {
      id: 'mem_' + crypto.randomBytes(6).toString('hex'),
      phone: lanId,
      name: `${deviceLabel} (LAN)`,
      category: 'lan',
      isLifetime: true,
      expiresAt: null,
      boundMac: cleanMac,
      boundDeviceId: null,
      enabled: true,
      createdAt: now,
      lastLoginAt: now,
      notes: 'Auto-detected via LAN Agent',
    };
    state.members.unshift(member);
  } else {
    member.lastLoginAt = now;
  }

  // 2. Update or create active LAN session
  const sessionId = `lan-${cleanMac.replace(/:/g, '')}`;
  let session = state.sessions.find((s) => s.sessionId === sessionId && s.status === 'active');
  if (!session) {
    session = {
      id: 'ses_' + crypto.randomBytes(6).toString('hex'),
      sessionId,
      phone: member.phone,
      name: member.name,
      mac: cleanMac,
      ip: cleanIp,
      type: 'lan',
      startedAt: now,
      expiresAt: null,
      status: 'active',
      source: 'lan-agent',
      bytesIn: Number(bytesIn || 0),
      bytesOut: Number(bytesOut || 0),
      downBps: Number(downBps || 0),
      upBps: Number(upBps || 0),
      lastSeenAt: now,
    };
    state.sessions.unshift(session);
    state.sessions = state.sessions.slice(0, 200);
    state.activityLog.push({ ts: now, type: 'family' });
    state.activityLog = state.activityLog.slice(-500);
    db.save();
  } else {
    session.ip = cleanIp;
    session.lastSeenAt = now;
    if (typeof downBps === 'number') session.downBps = downBps;
    if (typeof upBps === 'number') session.upBps = upBps;
    db.recordAccountingUsage({
      phone: member.phone,
      mac: cleanMac,
      sessionId,
      bytesIn: Number(bytesIn || 0),
      bytesOut: Number(bytesOut || 0),
    });
    db.save();
  }

  res.json({ ok: true, memberId: member.id, phone: member.phone });
});

// ==========================================
// ADMIN AUTH API
// ==========================================

app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body || {};
  const { settings } = db.getState();

  if (
    username === (settings.adminUsername || 'admin') &&
    db.verifyPassword(password || '', settings.adminPasswordHash)
  ) {
    const token = crypto.randomBytes(32).toString('hex');
    adminTokens.set(token, {
      username,
      expiresAt: Date.now() + 7 * 24 * 3600 * 1000,
    });
    res.setHeader(
      'Set-Cookie',
      `lg_admin_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${7 * 24 * 3600}`
    );
    return res.json({ ok: true });
  }

  return res.status(401).json({ ok: false, error: 'Invalid credentials' });
});

app.post('/api/admin/logout', (req, res) => {
  const cookies = parseCookies(req);
  if (cookies.lg_admin_session) {
    adminTokens.delete(cookies.lg_admin_session);
  }
  res.setHeader('Set-Cookie', 'lg_admin_session=; HttpOnly; Path=/; Max-Age=0');
  res.json({ ok: true });
});

// ==========================================
// ADMIN PROTECTED API
// ==========================================

app.get('/api/admin/overview', requireAdmin, (req, res) => {
  const state = db.getState();
  const now = Date.now();
  const DAY = 24 * 3600 * 1000;

  const activeSessions = state.sessions.filter((s) => s.status === 'active');
  const activeMembers = state.members.filter(
    (m) => m.enabled && (m.isLifetime || (m.expiresAt && m.expiresAt > now))
  );
  const expiredMembers = state.members.filter(
    (m) => !m.isLifetime && m.expiresAt && m.expiresAt <= now
  );
  const expiringSoon = state.members.filter(
    (m) => !m.isLifetime && m.expiresAt && m.expiresAt > now && m.expiresAt <= now + 5 * DAY
  );
  const freeLast24h = state.freeLogs.filter((f) => f.startedAt >= now - DAY);

  // Build 12 buckets (every 2 hours over last 24h) for the activity chart
  const buckets = [];
  for (let i = 11; i >= 0; i--) {
    const end = now - i * 2 * 3600 * 1000;
    const start = end - 2 * 3600 * 1000;
    const d = new Date(end);
    const label = `${String(d.getHours()).padStart(2, '0')}:00`;
    const items = state.activityLog.filter((a) => a.ts >= start && a.ts < end);
    const memberCount = items.filter((a) => a.type === 'paid' || a.type === 'family').length;
    const freeCount = items.filter((a) => a.type === 'free').length;
    buckets.push({ label, memberCount, freeCount, total: memberCount + freeCount });
  }

  res.json({
    stats: {
      activeSessions: activeSessions.length,
      activeMembers: activeMembers.length,
      totalMembers: state.members.length,
      expiredMembers: expiredMembers.length,
      expiringSoon: expiringSoon.length,
      freeLast24h: freeLast24h.length,
      activeCooldowns: state.freeLogs.filter((f) => f.cooldownUntil > now).length,
    },
    chart: buckets,
    activeSessionsList: activeSessions.slice(0, 8),
    radius: radius.getRadiusStatus(),
    lanIps: getLocalLanIps(),
    port: PORT,
    settings: {
      networkName: state.settings.networkName,
      uamSecret: state.settings.uamSecret,
      radiusSecret: state.settings.radiusSecret,
      radiusAuthPort: state.settings.radiusAuthPort,
      radiusAcctPort: state.settings.radiusAcctPort,
      coaPort: state.settings.coaPort,
      routerIp: state.settings.routerIp,
      freeEnabled: state.settings.freeEnabled,
      freeDurationMinutes: state.settings.freeDurationMinutes,
      freeCooldownHours: state.settings.freeCooldownHours,
    },
  });
});

app.get('/api/admin/members', requireAdmin, (req, res) => {
  const state = db.getState();
  res.json({ members: state.members });
});

app.post('/api/admin/members', requireAdmin, (req, res) => {
  const { phone, name, category, durationMonths, isLifetime, customExpiry, notes, mac } = req.body || {};
  const isLan = category === 'lan';
  let cleanPhone = db.normalizePhone(phone);
  const cleanMac = db.normalizeMac(mac || '');

  if (isLan && !cleanPhone) {
    // Allow adding a LAN Cable Family device by MAC or name even without a phone number
    cleanPhone = cleanMac ? `LAN-${cleanMac.slice(-5).replace(/:/g, '')}` : `LAN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  }

  if (!isLan && (!cleanPhone || cleanPhone.length < 6)) {
    return res.status(400).json({ error: 'Valid phone number is required' });
  }

  const state = db.getState();
  if (state.members.some((m) => m.phone === cleanPhone)) {
    return res.status(409).json({ error: 'This phone number or LAN ID is already registered' });
  }

  const now = Date.now();
  let expiresAt = null;
  // LAN Cable devices default to Lifetime automatically
  const lifetime = isLan ? (isLifetime !== false) : Boolean(isLifetime);

  if (!lifetime) {
    if (customExpiry) {
      expiresAt = new Date(customExpiry).getTime();
    } else {
      const months = Math.max(1, Number(durationMonths) || 1);
      const d = new Date(now);
      d.setMonth(d.getMonth() + months);
      expiresAt = d.getTime();
    }
  }

  const member = {
    id: 'mem_' + crypto.randomBytes(6).toString('hex'),
    phone: cleanPhone,
    name: (name || '').trim() || (isLan ? 'LAN Family Device' : cleanPhone),
    category: isLan ? 'lan' : category === 'family' ? 'family' : 'paid',
    isLifetime: lifetime,
    expiresAt,
    boundMac: cleanMac || null,
    boundDeviceId: null,
    enabled: true,
    createdAt: now,
    lastLoginAt: null,
    notes: (notes || '').trim(),
  };

  state.members.unshift(member);
  // Clear any old free-trial cooldown logs for this phone number when upgraded to Member
  state.freeLogs = state.freeLogs.filter((f) => f.phone !== cleanPhone);
  db.save();
  res.status(201).json({ member });
});

app.patch('/api/admin/members/:id', requireAdmin, (req, res) => {
  const state = db.getState();
  const member = state.members.find((m) => m.id === req.params.id);
  if (!member) return res.status(404).json({ error: 'Member not found' });

  const { phone, name, category, enabled, isLifetime, extendMonths, customExpiry, notes, resetDeviceLock } = req.body || {};

  if (typeof phone === 'string' && phone.trim()) {
    const cleanPhone = db.normalizePhone(phone);
    if (!cleanPhone || cleanPhone.length < 6) {
      return res.status(400).json({ error: 'Valid phone number is required' });
    }
    const dup = state.members.find((m) => m.phone === cleanPhone && m.id !== member.id);
    if (dup) {
      return res.status(409).json({ error: 'Another member already has this phone number' });
    }
    member.phone = cleanPhone;
  }
  if (typeof name === 'string') member.name = name.trim() || member.phone;
  if (category === 'paid' || category === 'family' || category === 'lan') member.category = category;
  if (typeof enabled === 'boolean') member.enabled = enabled;
  if (typeof notes === 'string') member.notes = notes.trim();
  if (resetDeviceLock === true) {
    member.boundMac = null;
    member.boundDeviceId = null;
  }

  if (isLifetime === true) {
    member.isLifetime = true;
    member.expiresAt = null;
  } else if (extendMonths) {
    member.isLifetime = false;
    const base = member.expiresAt && member.expiresAt > Date.now() ? member.expiresAt : Date.now();
    const d = new Date(base);
    d.setMonth(d.getMonth() + Number(extendMonths));
    member.expiresAt = d.getTime();
  } else if (customExpiry) {
    member.isLifetime = false;
    // Set to end of selected day (23:59:59) if YYYY-MM-DD
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(customExpiry)
      ? new Date(customExpiry + 'T23:59:59').getTime()
      : new Date(customExpiry).getTime();
    if (!Number.isNaN(parsed)) {
      member.expiresAt = parsed;
    }
  }

  db.save();
  res.json({ member });
});

app.delete('/api/admin/members/:id', requireAdmin, (req, res) => {
  const state = db.getState();
  const idx = state.members.findIndex((m) => m.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Member not found' });
  state.members.splice(idx, 1);
  db.save();
  res.json({ ok: true });
});

app.get('/api/admin/sessions', requireAdmin, (req, res) => {
  const state = db.getState();
  res.json({ sessions: state.sessions });
});

app.delete('/api/admin/sessions/history', requireAdmin, (req, res) => {
  const state = db.getState();
  const before = state.sessions.length;
  state.sessions = state.sessions.filter((s) => s.status === 'active');
  db.save();
  res.json({ ok: true, removed: before - state.sessions.length });
});

app.post('/api/admin/sessions/:id/disconnect', requireAdmin, async (req, res) => {
  const state = db.getState();
  const session = db.disconnectSessionById(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });

  let coaResult = null;
  if (session.source === 'radius' && state.settings.routerIp) {
    coaResult = await radius.sendCoaDisconnect({
      routerIp: state.settings.routerIp,
      coaPort: state.settings.coaPort,
      secret: state.settings.radiusSecret,
      username: session.type === 'free' ? `free:${session.phone}` : `member:${session.phone}`,
      mac: session.mac,
      sessionId: session.sessionId,
    });
  }

  res.json({ ok: true, session, coaResult });
});

app.get('/api/admin/free-logs', requireAdmin, (req, res) => {
  const state = db.getState();
  res.json({ freeLogs: state.freeLogs });
});

app.delete('/api/admin/free-logs/expired', requireAdmin, (req, res) => {
  const state = db.getState();
  const now = Date.now();
  const before = state.freeLogs.length;
  state.freeLogs = state.freeLogs.filter((f) => f.cooldownUntil > now);
  db.save();
  res.json({ ok: true, removed: before - state.freeLogs.length });
});

app.delete('/api/admin/free-logs/:id', requireAdmin, (req, res) => {
  const state = db.getState();
  const idx = state.freeLogs.findIndex((f) => f.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Log not found' });
  state.freeLogs.splice(idx, 1);
  db.save();
  res.json({ ok: true });
});

app.get('/api/admin/usage', requireAdmin, (req, res) => {
  const period = ['today', 'week', 'month', 'all'].includes(req.query.period) ? req.query.period : 'today';
  res.json(db.getUsageSummary(period));
});

app.get('/api/admin/settings', requireAdmin, (req, res) => {
  const { settings } = db.getState();
  const safe = { ...settings };
  delete safe.adminPasswordHash;
  res.json({ settings: safe });
});

app.patch('/api/admin/settings', requireAdmin, (req, res) => {
  const state = db.getState();
  const s = state.settings;
  const body = req.body || {};

  if (typeof body.networkName === 'string' && body.networkName.trim()) s.networkName = body.networkName.trim();
  if (typeof body.portalTitle === 'string' && body.portalTitle.trim()) s.portalTitle = body.portalTitle.trim();
  if (typeof body.freeEnabled === 'boolean') s.freeEnabled = body.freeEnabled;
  if (body.freeDurationMinutes !== undefined) {
    s.freeDurationMinutes = Math.max(1, Math.min(240, Number(body.freeDurationMinutes) || 10));
  }
  if (body.freeCooldownHours !== undefined) {
    s.freeCooldownHours = Math.max(0.1, Math.min(168, Number(body.freeCooldownHours) || 2));
  }
  if (typeof body.uamSecret === 'string' && body.uamSecret.trim()) s.uamSecret = body.uamSecret.trim();
  if (typeof body.radiusSecret === 'string' && body.radiusSecret.trim()) s.radiusSecret = body.radiusSecret.trim();
  if (typeof body.routerIp === 'string' && body.routerIp.trim()) s.routerIp = body.routerIp.trim();
  if (body.coaPort !== undefined) s.coaPort = Number(body.coaPort) || 3799;
  if (typeof body.newAdminPassword === 'string' && body.newAdminPassword.length >= 6) {
    s.adminPasswordHash = db.hashPassword(body.newAdminPassword);
  }

  db.save();
  const safe = { ...s };
  delete safe.adminPasswordHash;
  res.json({ ok: true, settings: safe });
});

// Boot database
db.load();

// Only start UDP RADIUS, timers, and HTTP listeners when running on PC / VPS (not Vercel serverless)
if (!process.env.VERCEL) {
  radius.startRadiusServers();

  // Auto-expiry watcher: checks every 15s and sends RADIUS CoA Disconnect to Cudy when a session expires
  setInterval(async () => {
    const state = db.getState();
    const now = Date.now();
    let changed = false;
    for (const s of state.sessions) {
      if (s.status === 'active' && s.source === 'lan-agent' && s.lastSeenAt && now - s.lastSeenAt > 90000) {
        s.status = 'disconnected';
        s.disconnectedAt = now;
        s.downBps = 0;
        s.upBps = 0;
        changed = true;
        continue;
      }
      if (s.status === 'active' && s.expiresAt && s.expiresAt <= now) {
        s.status = 'expired';
        s.disconnectedAt = now;
        changed = true;
        if (s.source === 'radius' && state.settings.routerIp) {
          await radius.sendCoaDisconnect({
            routerIp: state.settings.routerIp,
            coaPort: state.settings.coaPort,
            secret: state.settings.radiusSecret,
            username: s.type === 'free' ? `free:${s.phone}` : `member:${s.phone}`,
            mac: s.mac,
            sessionId: s.sessionId,
          });
        }
      }
    }
    if (changed) db.save();
  }, 15000);

  app.listen(PORT, () => {
    const ips = getLocalLanIps();
    console.log('');
    console.log('LinkGate WiFi Captive Portal & RADIUS Controller');
    console.log('------------------------------------------------');
    console.log(`Captive Portal : http://localhost:${PORT}/portal`);
    console.log(`Admin Console  : http://localhost:${PORT}/admin`);
    console.log(`Default Login  : admin / admin1234`);
    if (ips.length) {
      console.log(`LAN Address    : http://${ips[0].address}:${PORT}/portal`);
    }
    console.log('');
  });

  // Also bind port 80 so Cudy UAM Server URLs without a port (e.g. http://192.168.10.56/portal) work directly
  if (PORT !== 80) {
    const http = require('http');
    const s80 = http.createServer(app);
    s80.on('error', (err) => {
      console.warn(`[HTTP] Port 80 unavailable (${err.code}); continuing on :${PORT}`);
    });
    s80.listen(80, '0.0.0.0', () => {
      console.log('[HTTP] Also listening on port 80 (no port needed in Cudy UAM Server URL)');
    });
  }
}

module.exports = app;
