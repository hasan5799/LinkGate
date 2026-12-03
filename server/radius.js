const dgram = require('dgram');
const crypto = require('crypto');
const db = require('./db');

// RADIUS Packet Codes (RFC 2865 / 2866 / 5176)
const CODE_ACCESS_REQUEST = 1;
const CODE_ACCESS_ACCEPT = 2;
const CODE_ACCESS_REJECT = 3;
const CODE_ACCOUNTING_REQUEST = 4;
const CODE_ACCOUNTING_RESPONSE = 5;
const CODE_DISCONNECT_REQUEST = 40;

// RADIUS Attribute Types
const ATTR_USER_NAME = 1;
const ATTR_USER_PASSWORD = 2;
const ATTR_CHAP_PASSWORD = 3;
const ATTR_NAS_IP_ADDRESS = 4;
const ATTR_FRAMED_IP_ADDRESS = 8;
const ATTR_REPLY_MESSAGE = 18;
const ATTR_SESSION_TIMEOUT = 27;
const ATTR_IDLE_TIMEOUT = 28;
const ATTR_TERMINATION_ACTION = 29;
const ATTR_CALLING_STATION_ID = 31; // Client MAC address
const ATTR_ACCT_STATUS_TYPE = 40;
const ATTR_ACCT_INPUT_OCTETS = 42;
const ATTR_ACCT_OUTPUT_OCTETS = 43;
const ATTR_ACCT_SESSION_ID = 44;
const ATTR_ACCT_INPUT_GIGAWORDS = 52;
const ATTR_ACCT_OUTPUT_GIGAWORDS = 53;
const ATTR_CHAP_CHALLENGE = 60;
const ATTR_ACCT_INTERIM_INTERVAL = 85;

const runtimeStatus = {
  authListening: false,
  acctListening: false,
  authPort: 1812,
  acctPort: 1813,
  lastRequestAt: null,
  totalAuthRequests: 0,
  totalAccepts: 0,
  totalRejects: 0,
  lastError: null,
};

function parseAttributes(buf, offset) {
  const attrs = {};
  let pos = offset;
  while (pos + 2 <= buf.length) {
    const type = buf[pos];
    const len = buf[pos + 1];
    if (len < 2 || pos + len > buf.length) break;
    const val = buf.subarray(pos + 2, pos + len);
    attrs[type] = val;
    pos += len;
  }
  return attrs;
}

function parseRadiusPacket(msg) {
  if (msg.length < 20) return null;
  const code = msg[0];
  const identifier = msg[1];
  const length = msg.readUInt16BE(2);
  if (length > msg.length) return null;
  const authenticator = msg.subarray(4, 20);
  const attributes = parseAttributes(msg, 20);
  return { code, identifier, length, authenticator, attributes };
}

function encodeAttrString(type, str) {
  const val = Buffer.from(str, 'utf8');
  const buf = Buffer.alloc(2 + val.length);
  buf[0] = type;
  buf[1] = 2 + val.length;
  val.copy(buf, 2);
  return buf;
}

function encodeAttrUInt32(type, num) {
  const buf = Buffer.alloc(6);
  buf[0] = type;
  buf[1] = 6;
  buf.writeUInt32BE(num >>> 0, 2);
  return buf;
}

// WISPr-Session-Terminate-Time (Vendor-Specific Attr 26, Vendor 14122, Sub-Attr 9)
function encodeWisprTerminateTime(timeoutSec) {
  const target = new Date(Date.now() + timeoutSec * 1000);
  const iso = target.toISOString().replace(/\.\d{3}Z$/, '+00:00');
  const val = Buffer.from(iso, 'utf8');
  const subLen = 2 + val.length;
  const totalLen = 2 + 4 + subLen;
  const buf = Buffer.alloc(totalLen);
  buf[0] = 26; // Vendor-Specific
  buf[1] = totalLen;
  buf.writeUInt32BE(14122, 2); // WISPr Vendor ID
  buf[6] = 9; // WISPr-Session-Terminate-Time
  buf[7] = subLen;
  val.copy(buf, 8);
  return buf;
}

function buildRadiusResponse(code, identifier, reqAuthenticator, secret, attrBuffers = []) {
  const secretBuf = Buffer.from(secret, 'utf8');
  const includeMA = code === CODE_ACCESS_ACCEPT || code === CODE_ACCESS_REJECT;

  // RFC 2869 / CVE-2024-3596 (BlastRADIUS): include Message-Authenticator (Attr 80)
  const maAttr = includeMA ? Buffer.concat([Buffer.from([80, 18]), Buffer.alloc(16, 0)]) : Buffer.alloc(0);
  const attrsBeforeMA = Buffer.concat(attrBuffers);
  const attrs = includeMA ? Buffer.concat([attrsBeforeMA, maAttr]) : attrsBeforeMA;

  const totalLen = 20 + attrs.length;
  const header = Buffer.alloc(4);
  header[0] = code;
  header[1] = identifier;
  header.writeUInt16BE(totalLen, 2);

  if (includeMA) {
    const hmac = crypto
      .createHmac('md5', secretBuf)
      .update(Buffer.concat([header, reqAuthenticator, attrs]))
      .digest();
    hmac.copy(attrs, attrsBeforeMA.length + 2);
  }

  const responseAuth = crypto
    .createHash('md5')
    .update(Buffer.concat([header, reqAuthenticator, attrs, secretBuf]))
    .digest();

  return Buffer.concat([header, responseAuth, attrs]);
}

function formatMac(raw) {
  if (!raw) return '';
  return raw.toString('utf8').replace(/-/g, ':').toUpperCase().trim();
}

function formatIp(buf) {
  if (!buf || buf.length !== 4) return '';
  return `${buf[0]}.${buf[1]}.${buf[2]}.${buf[3]}`;
}

function handleAccessRequest(pkt, rawMsg, rinfo, socket) {
  const state = db.getState();
  const secret = state.settings.radiusSecret || 'linkgate-rad-2026';
  const rawUser = pkt.attributes[ATTR_USER_NAME] ? pkt.attributes[ATTR_USER_NAME].toString('utf8') : '';
  const mac = formatMac(pkt.attributes[ATTR_CALLING_STATION_ID]);
  const framedIp = formatIp(pkt.attributes[ATTR_FRAMED_IP_ADDRESS]);

  // Verify incoming Message-Authenticator (Attr 80) if present to detect secret mismatch
  if (pkt.attributes[80] && pkt.attributes[80].length === 16) {
    const copy = Buffer.from(rawMsg.subarray(0, pkt.length));
    const maIdx = copy.indexOf(pkt.attributes[80], 20);
    if (maIdx > 0) {
      copy.fill(0, maIdx, maIdx + 16);
      const candidates = [secret, 'testing123', '', 'linkgate-uam-2026', 'chillispot'];
      const matched = candidates.find((c) =>
        crypto.createHmac('md5', Buffer.from(c, 'utf8')).update(copy).digest().equals(pkt.attributes[80])
      );
      console.log(
        `[RADIUS] Incoming MA secret match=${matched === secret} (matchedCandidate=${matched !== undefined ? JSON.stringify(matched) : 'NONE'}) from ${rinfo.address}:${rinfo.port}`
      );
    }
  }

  runtimeStatus.lastRequestAt = Date.now();
  runtimeStatus.totalAuthRequests += 1;

  // Username convention from our UAM portal:
  // "member:01711223344" or "free:01755889900" or plain "01711223344"
  let mode = 'auto';
  let phone = rawUser;
  if (rawUser.startsWith('member:')) {
    mode = 'member';
    phone = rawUser.slice(7);
  } else if (rawUser.startsWith('free:')) {
    mode = 'free';
    phone = rawUser.slice(5);
  }

  let decision = null;

  if (mode === 'member' || mode === 'auto') {
    let check = db.checkMemberAccess(phone, mac);
    // Support CoovaChilli MAC-Auth: if router sends client MAC as username, auto-accept bound valid members
    if (!check.ok && mode === 'auto' && mac) {
      const target = db.findAutoLoginTarget(mac, '');
      if (target && target.mode === 'member') {
        phone = target.phone;
        check = db.checkMemberAccess(phone, mac);
      }
    }
    if (check.ok) {
      db.recordMemberSession({ phone, mac, ip: framedIp, source: 'radius' });
      decision = {
        accept: true,
        timeout: check.sessionTimeoutSec,
        message: 'Welcome, WiFi access granted',
      };
    } else if (mode === 'member') {
      const msg =
        check.reason === 'device_locked'
          ? 'This number is already linked to another device'
          : check.reason === 'expired'
          ? 'Your WiFi plan has expired'
          : check.reason === 'disabled'
          ? 'Your number is currently paused'
          : 'Phone number not registered';
      decision = { accept: false, message: msg };
    }
  }

  if (!decision && (mode === 'free' || mode === 'auto')) {
    const freeCheck = db.checkFreeAccess(phone, mac, framedIp);
    if (freeCheck.ok) {
      if (!freeCheck.resumed) {
        db.recordFreeSession({
          phone,
          mac,
          ip: framedIp,
          expiresAt: freeCheck.expiresAt,
          cooldownUntil: freeCheck.cooldownUntil,
          durationMinutes: freeCheck.durationMinutes,
          source: 'radius',
        });
      }
      decision = {
        accept: true,
        timeout: freeCheck.sessionTimeoutSec,
        message: 'Free WiFi session started',
      };
    } else {
      decision = {
        accept: false,
        message:
          freeCheck.reason === 'cooldown'
            ? `Free cooldown active (${Math.ceil(freeCheck.waitSeconds / 60)} min left)`
            : 'Free WiFi is currently disabled',
      };
    }
  }

  if (decision && decision.accept) {
    runtimeStatus.totalAccepts += 1;
    const strictTimeout = Math.max(5, Math.floor(decision.timeout));
    const isFreeSession = mode === 'free' || rawUser.startsWith('free:');
    const attrs = [
      encodeAttrUInt32(ATTR_SESSION_TIMEOUT, strictTimeout),
      encodeAttrUInt32(ATTR_TERMINATION_ACTION, 0),
      encodeAttrUInt32(ATTR_ACCT_INTERIM_INTERVAL, 30),
      encodeWisprTerminateTime(strictTimeout),
      encodeAttrString(ATTR_REPLY_MESSAGE, decision.message),
    ];
    // Only apply Idle-Timeout to Free sessions; keep Members authorized across WiFi off/on & trips outside
    if (isFreeSession) {
      attrs.push(encodeAttrUInt32(ATTR_IDLE_TIMEOUT, Math.min(strictTimeout, 1800)));
    }
    const resp = buildRadiusResponse(CODE_ACCESS_ACCEPT, pkt.identifier, pkt.authenticator, secret, attrs);
    socket.send(resp, rinfo.port, rinfo.address, (err, bytes) => {
      console.log(
        `[RADIUS] ACCEPT ${rawUser} (${mac || 'no-mac'}) id=${pkt.identifier} -> ${rinfo.address}:${rinfo.port} bytes=${bytes} err=${err ? err.message : 'none'} attrs=[${Object.keys(pkt.attributes).join(',')}] timeout=${decision.timeout}s`
      );
    });
  } else {
    runtimeStatus.totalRejects += 1;
    const attrs = [encodeAttrString(ATTR_REPLY_MESSAGE, (decision && decision.message) || 'Access denied')];
    const resp = buildRadiusResponse(CODE_ACCESS_REJECT, pkt.identifier, pkt.authenticator, secret, attrs);
    socket.send(resp, rinfo.port, rinfo.address);
    console.log(`[RADIUS] REJECT ${rawUser} (${mac || 'no-mac'}) reason=${decision && decision.message}`);
  }
}

function readUInt32Attr(attrs, type) {
  const buf = attrs[type];
  return buf && buf.length === 4 ? buf.readUInt32BE(0) : 0;
}

function handleAccountingRequest(pkt, rinfo, socket) {
  const state = db.getState();
  const secret = state.settings.radiusSecret || 'linkgate-rad-2026';
  const statusType = readUInt32Attr(pkt.attributes, ATTR_ACCT_STATUS_TYPE);
  const sessionId = pkt.attributes[ATTR_ACCT_SESSION_ID]
    ? pkt.attributes[ATTR_ACCT_SESSION_ID].toString('utf8')
    : '';
  const rawUser = pkt.attributes[ATTR_USER_NAME] ? pkt.attributes[ATTR_USER_NAME].toString('utf8') : '';
  const phone = rawUser.replace(/^(free|member):/, '');
  const mac = formatMac(pkt.attributes[ATTR_CALLING_STATION_ID]);

  // Bytes: Output = Download to client, Input = Upload from client
  const inOctets = readUInt32Attr(pkt.attributes, ATTR_ACCT_INPUT_OCTETS);
  const outOctets = readUInt32Attr(pkt.attributes, ATTR_ACCT_OUTPUT_OCTETS);
  const inGiga = readUInt32Attr(pkt.attributes, ATTR_ACCT_INPUT_GIGAWORDS);
  const outGiga = readUInt32Attr(pkt.attributes, ATTR_ACCT_OUTPUT_GIGAWORDS);
  const bytesIn = inGiga * 4294967296 + inOctets;
  const bytesOut = outGiga * 4294967296 + outOctets;

  // Record usage on Start (1), Interim-Update (3), and Stop (2)
  console.log(
    `[RADIUS ACCT] type=${statusType} user=${rawUser || 'none'} mac=${mac || 'none'} down=${bytesOut}B up=${bytesIn}B`
  );
  if (statusType === 2 || statusType === 3) {
    db.recordAccountingUsage({ phone, mac, sessionId, bytesIn, bytesOut });
  }

  // 2 = Accounting Stop
  if (statusType === 2) {
    const active = state.sessions.find(
      (s) => s.status === 'active' && ((sessionId && s.sessionId === sessionId) || (mac && s.mac === mac))
    );
    if (active) {
      active.status = 'disconnected';
      active.disconnectedAt = Date.now();
      db.save();
    }
  }

  const resp = buildRadiusResponse(CODE_ACCOUNTING_RESPONSE, pkt.identifier, pkt.authenticator, secret, []);
  socket.send(resp, rinfo.port, rinfo.address);
}

/**
 * Send RADIUS CoA Disconnect-Request (UDP 3799) to Cudy WR1500
 * to immediately kick an active user.
 */
function sendCoaDisconnect({ routerIp, coaPort, secret, username, mac, sessionId }) {
  return new Promise((resolve) => {
    try {
      const client = dgram.createSocket('udp4');
      const attrBuffers = [];
      if (username) attrBuffers.push(encodeAttrString(ATTR_USER_NAME, username));
      if (mac) attrBuffers.push(encodeAttrString(ATTR_CALLING_STATION_ID, mac));
      if (sessionId) attrBuffers.push(encodeAttrString(ATTR_ACCT_SESSION_ID, sessionId));

      const attrs = Buffer.concat(attrBuffers);
      const totalLen = 20 + attrs.length;
      const header = Buffer.alloc(4);
      header[0] = CODE_DISCONNECT_REQUEST;
      header[1] = Math.floor(Math.random() * 255);
      header.writeUInt16BE(totalLen, 2);

      const zeroAuth = Buffer.alloc(16, 0);
      const reqAuth = crypto
        .createHash('md5')
        .update(Buffer.concat([header, zeroAuth, attrs, Buffer.from(secret, 'utf8')]))
        .digest();

      const packet = Buffer.concat([header, reqAuth, attrs]);
      client.send(packet, Number(coaPort) || 3799, routerIp, (err) => {
        client.close();
        resolve({ sent: !err, error: err ? err.message : null });
      });
    } catch (err) {
      resolve({ sent: false, error: err.message });
    }
  });
}

function startRadiusServers() {
  const settings = db.getState().settings;
  const authPort = Number(process.env.RADIUS_AUTH_PORT || settings.radiusAuthPort || 1812);
  const acctPort = Number(process.env.RADIUS_ACCT_PORT || settings.radiusAcctPort || 1813);

  runtimeStatus.authPort = authPort;
  runtimeStatus.acctPort = acctPort;

  const authSocket = dgram.createSocket('udp4');
  authSocket.on('error', (err) => {
    runtimeStatus.authListening = false;
    runtimeStatus.lastError = `Auth UDP ${authPort}: ${err.message}`;
    console.warn(`[RADIUS] Auth socket error on port ${authPort}: ${err.message}`);
  });
  authSocket.on('message', (msg, rinfo) => {
    const pkt = parseRadiusPacket(msg);
    if (pkt && pkt.code === CODE_ACCESS_REQUEST) {
      handleAccessRequest(pkt, msg, rinfo, authSocket);
    }
  });
  authSocket.bind(authPort, '0.0.0.0', () => {
    runtimeStatus.authListening = true;
    console.log(`[RADIUS] Auth server listening on UDP :${authPort}`);
  });

  const acctSocket = dgram.createSocket('udp4');
  acctSocket.on('error', (err) => {
    runtimeStatus.acctListening = false;
    console.warn(`[RADIUS] Acct socket error on port ${acctPort}: ${err.message}`);
  });
  acctSocket.on('message', (msg, rinfo) => {
    const pkt = parseRadiusPacket(msg);
    if (pkt && pkt.code === CODE_ACCOUNTING_REQUEST) {
      handleAccountingRequest(pkt, rinfo, acctSocket);
    }
  });
  acctSocket.bind(acctPort, '0.0.0.0', () => {
    runtimeStatus.acctListening = true;
    console.log(`[RADIUS] Accounting server listening on UDP :${acctPort}`);
  });
}

function getRadiusStatus() {
  return { ...runtimeStatus };
}

module.exports = {
  startRadiusServers,
  getRadiusStatus,
  sendCoaDisconnect,
};
