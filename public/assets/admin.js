const state = {
  view: 'overview',
  overview: null,
  members: [],
  sessions: [],
  freeLogs: [],
  usage: null,
  usagePeriod: 'today',
  sessionsPage: 1,
  freeLogsPage: 1,
  pageSize: 10,
  selectedDurationMonths: 1,
  selectedLifetime: false,
  freeToggleValue: true,
};

const viewTitles = {
  overview: 'Overview',
  members: 'Members',
  sessions: 'Sessions',
  freelogs: 'Free trials',
  usage: 'Data usage',
  setup: 'Cudy WR1500 setup',
  settings: 'Settings',
};

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatBps(bps) {
  const n = Number(bps || 0);
  if (n <= 0) return '';
  if (n < 1000) return `${n} bps`;
  if (n < 1000 * 1000) return `${(n / 1000).toFixed(0)} Kbps`;
  return `${(n / (1000 * 1000)).toFixed(1)} Mbps`;
}

function showToast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDate(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatDateTime(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatRemaining(ts) {
  const diff = ts - Date.now();
  if (diff <= 0) return 'Expired';
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m left`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ${mins % 60}m left`;
  const days = Math.floor(hrs / 24);
  return `${days}d left`;
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts,
  });
  if (res.status === 401) {
    window.location.href = '/admin/login';
    throw new Error('Unauthorized');
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function switchView(view, updateHash = true) {
  const validView = viewTitles[view] ? view : 'overview';
  state.view = validView;
  if (updateHash && window.location.hash !== `#${validView}`) {
    window.history.replaceState(null, '', `#${validView}`);
  }
  document.getElementById('pageTitle').textContent = viewTitles[validView] || 'Overview';
  document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === validView);
  });
  document.querySelectorAll('.view-section').forEach((sec) => {
    sec.classList.toggle('hidden', sec.id !== `view-${validView}`);
  });
  loadAll();
}

function renderChart(buckets) {
  const container = document.getElementById('activityChart');
  if (!buckets || !buckets.length) {
    container.innerHTML = '';
    return;
  }

  const maxVal = Math.max(4, ...buckets.map((b) => Math.max(b.freeCount, b.memberCount, b.total)));
  const width = 720;
  const height = 260;
  const padL = 32;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const chartW = width - padL - padR;
  const chartH = height - padT - padB;
  const stepX = chartW / Math.max(1, buckets.length - 1);

  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const gridStroke = isDark ? 'rgba(237,237,237,0.07)' : 'rgba(23,23,23,0.07)';
  const labelFill = isDark ? '#85858b' : '#737373';
  const accentStroke = isDark ? '#14b8a6' : '#0d9488';
  const accentArea = isDark ? 'rgba(20,184,166,0.14)' : 'rgba(13,148,136,0.10)';
  const memberStroke = isDark ? '#71717a' : '#737373';

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
    const y = padT + chartH - ratio * chartH;
    const val = Math.round(ratio * maxVal);
    return `
      <line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="${gridStroke}" stroke-width="1" />
      <text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="${labelFill}" font-family="IBM Plex Mono, monospace" font-size="11">${val}</text>
    `;
  }).join('');

  const ptsFree = buckets.map((b, i) => ({
    x: padL + i * stepX,
    y: padT + chartH - (b.freeCount / maxVal) * chartH,
    v: b.freeCount,
    label: b.label,
  }));

  const ptsMember = buckets.map((b, i) => ({
    x: padL + i * stepX,
    y: padT + chartH - (b.memberCount / maxVal) * chartH,
    v: b.memberCount,
    label: b.label,
  }));

  function smoothPath(pts) {
    if (!pts.length) return '';
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const cx = (prev.x + curr.x) / 2;
      d += ` C ${cx} ${prev.y}, ${cx} ${curr.y}, ${curr.x} ${curr.y}`;
    }
    return d;
  }

  const freeLine = smoothPath(ptsFree);
  const memberLine = smoothPath(ptsMember);
  const baseY = padT + chartH;
  const freeArea = `${freeLine} L ${ptsFree[ptsFree.length - 1].x} ${baseY} L ${ptsFree[0].x} ${baseY} Z`;

  const xLabels = buckets.map((b, i) =>
    i % 2 === 0
      ? `<text x="${padL + i * stepX}" y="${height - 8}" text-anchor="middle" fill="${labelFill}" font-family="IBM Plex Mono, monospace" font-size="10">${b.label}</text>`
      : ''
  ).join('');

  const dots = ptsFree.map((p, i) => `
    <g>
      <title>${p.label}: ${p.v} free, ${ptsMember[i].v} member</title>
      <circle cx="${p.x}" cy="${p.y}" r="3.5" fill="${accentStroke}" />
      <circle cx="${ptsMember[i].x}" cy="${ptsMember[i].y}" r="2.5" fill="${memberStroke}" />
    </g>
  `).join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" width="100%" height="100%" preserveAspectRatio="none">
      ${gridLines}
      <path d="${freeArea}" fill="${accentArea}" />
      <path d="${memberLine}" fill="none" stroke="${memberStroke}" stroke-width="1.75" stroke-dasharray="4 3" />
      <path d="${freeLine}" fill="none" stroke="${accentStroke}" stroke-width="2" />
      ${dots}
      ${xLabels}
    </svg>
  `;
}

function renderOverview() {
  const ov = state.overview;
  if (!ov) return;

  document.getElementById('statActiveSessions').textContent = ov.stats.activeSessions;
  document.getElementById('statActiveMembers').textContent = ov.stats.activeMembers;
  document.getElementById('statMembersMeta').textContent =
    `${ov.stats.totalMembers} total · ${ov.stats.expiredMembers} expired`;
  document.getElementById('statFree24h').textContent = ov.stats.freeLast24h;
  document.getElementById('statCooldownsMeta').textContent = `${ov.stats.activeCooldowns} in cooldown`;
  document.getElementById('statFreeLimit').textContent = ov.settings.freeEnabled
    ? `${ov.settings.freeDurationMinutes}m`
    : 'Off';
  document.getElementById('statFreePolicyMeta').textContent = ov.settings.freeEnabled
    ? `${ov.settings.freeCooldownHours}h cooldown`
    : 'Disabled on portal';
  const qToggle = document.getElementById('quickFreeToggle');
  if (qToggle) qToggle.setAttribute('aria-checked', ov.settings.freeEnabled ? 'true' : 'false');

  document.getElementById('navMemberCount').textContent = ov.stats.totalMembers;
  document.getElementById('navSessionCount').textContent = ov.stats.activeSessions;
  document.getElementById('navFreeCount').textContent = ov.stats.activeCooldowns;

  const rDot = document.getElementById('radiusDot');
  rDot.className = 'status-dot ' + (ov.radius.authListening ? 'online' : 'warning');
  document.getElementById('radiusPortText').textContent = `:${ov.radius.authPort}`;

  const telNet = document.getElementById('telNetworkName');
  if (telNet) telNet.textContent = ov.settings.networkName;
  const telRouter = document.getElementById('telRouter');
  if (telRouter) telRouter.textContent = `Cudy WR1500 · ${ov.settings.routerIp}`;
  const telRad = document.getElementById('telRadiusStats');
  if (telRad) telRad.textContent = `RADIUS :${ov.radius.authPort} · ${ov.radius.totalAuthRequests || 0} auths`;
  const telUp = document.getElementById('telUpdatedAt');
  if (telUp) telUp.textContent = `Synced ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;

  renderChart(ov.chart);

  const list = document.getElementById('overviewSessionsList');
  if (!ov.activeSessionsList.length) {
    list.innerHTML = `<div style="padding: 24px 20px; font-size: 13px; color: var(--text-muted);">No active sessions right now</div>`;
  } else {
    list.innerHTML = ov.activeSessionsList.map((s) => `
      <div class="session-row">
        <div class="session-info">
          <div class="session-primary">
            <span class="status-dot online"></span>
            <span class="mono">${escapeHtml(s.phone)}</span>
            <span class="tag ${s.type === 'free' ? 'tag-accent' : ''}">${escapeHtml(s.type)}</span>
          </div>
          <div class="session-secondary mono">${escapeHtml(s.mac)} · ${s.expiresAt ? formatRemaining(s.expiresAt) : 'Lifetime'}</div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" onclick="disconnectSession('${s.id}')">Kick</button>
      </div>
    `).join('');
  }
}

function renderMembers() {
  const tbody = document.getElementById('membersTableBody');
  const query = (document.getElementById('memberSearch').value || '').toLowerCase().trim();
  const filter = document.getElementById('memberFilter').value;
  const now = Date.now();

  const filtered = state.members.filter((m) => {
    const matchQ = !query || m.phone.includes(query) || (m.name || '').toLowerCase().includes(query);
    if (!matchQ) return false;
    const isExpired = !m.isLifetime && m.expiresAt && m.expiresAt <= now;
    if (filter === 'active') return m.enabled && !isExpired;
    if (filter === 'expired') return isExpired;
    if (filter === 'lifetime') return m.isLifetime;
    if (filter === 'family') return m.category === 'family' || m.category === 'lan';
    if (filter === 'lan') return m.category === 'lan';
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="color: var(--text-muted); padding: 24px 20px;">No members match this filter</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((m) => {
    const isExpired = !m.isLifetime && m.expiresAt && m.expiresAt <= now;
    let statusTag = `<span class="tag tag-positive"><span class="status-dot online"></span>Active</span>`;
    if (!m.enabled) {
      statusTag = `<span class="tag"><span class="status-dot"></span>Paused</span>`;
    } else if (isExpired) {
      statusTag = `<span class="tag tag-danger"><span class="status-dot danger"></span>Expired</span>`;
    }

    const deviceText = m.boundMac
      ? `<span class="mono" style="font-size: 12px; color: var(--text-secondary);">${escapeHtml(m.boundMac)}</span>`
      : m.boundDeviceId
      ? `<span class="tag">Browser locked</span>`
      : `<span style="color: var(--text-muted); font-size: 12px;">Unbound</span>`;

    const validityText = m.isLifetime
      ? `<span class="mono" style="color: var(--accent);">Lifetime</span>`
      : `<span class="mono">${formatDate(m.expiresAt)}</span> <span style="color: var(--text-muted); font-size: 12px;">(${formatRemaining(m.expiresAt)})</span>`;

    const catLabel = m.category === 'lan' ? 'LAN · Family' : m.category === 'family' ? 'Family' : 'Paid';
    const catClass = m.category === 'lan' ? 'tag tag-accent' : 'tag';

    return `
      <tr>
        <td class="mono">${escapeHtml(m.phone)}</td>
        <td>${escapeHtml(m.name)}</td>
        <td><span class="${catClass}">${catLabel}</span></td>
        <td>${deviceText}</td>
        <td>${validityText}</td>
        <td>${statusTag}</td>
        <td class="num-col">
          <div class="row-actions">
            <button type="button" class="btn btn-secondary btn-sm" onclick="openEditMember('${m.id}')">Edit</button>
            <button type="button" class="btn btn-ghost btn-sm" onclick="toggleMember('${m.id}', ${!m.enabled})">${m.enabled ? 'Pause' : 'Resume'}</button>
            <button type="button" class="btn btn-danger btn-sm" onclick="deleteMember('${m.id}')">Remove</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function renderPaginationBar(containerId, totalItems, currentPage, pageSize, onPageFnName) {
  const bar = document.getElementById(containerId);
  if (!bar) return;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems === 0) {
    bar.innerHTML = `<span class="mono">0 entries</span><span></span>`;
    return;
  }
  const start = (currentPage - 1) * pageSize + 1;
  const end = Math.min(totalItems, currentPage * pageSize);
  bar.innerHTML = `
    <span class="mono">Showing ${start}–${end} of ${totalItems}</span>
    <div class="pagination-controls">
      <button type="button" class="btn btn-secondary btn-xs" ${currentPage <= 1 ? 'disabled' : ''} onclick="${onPageFnName}(${currentPage - 1})">Previous</button>
      <span class="mono" style="padding: 0 8px;">${currentPage} / ${totalPages}</span>
      <button type="button" class="btn btn-secondary btn-xs" ${currentPage >= totalPages ? 'disabled' : ''} onclick="${onPageFnName}(${currentPage + 1})">Next</button>
    </div>
  `;
}

window.setSessionsPage = (p) => {
  const totalPages = Math.max(1, Math.ceil(state.sessions.length / state.pageSize));
  state.sessionsPage = Math.max(1, Math.min(totalPages, p));
  renderSessions();
};

window.setFreeLogsPage = (p) => {
  const totalPages = Math.max(1, Math.ceil(state.freeLogs.length / state.pageSize));
  state.freeLogsPage = Math.max(1, Math.min(totalPages, p));
  renderFreeLogs();
};

function renderSessions() {
  const tbody = document.getElementById('sessionsTableBody');
  const total = state.sessions.length;
  const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
  if (state.sessionsPage > totalPages) state.sessionsPage = totalPages;

  if (!total) {
    tbody.innerHTML = `<tr><td colspan="8" style="color: var(--text-muted); padding: 24px 20px;">No sessions recorded yet</td></tr>`;
    renderPaginationBar('sessionsPagination', 0, 1, state.pageSize, 'setSessionsPage');
    return;
  }

  const start = (state.sessionsPage - 1) * state.pageSize;
  const pageItems = state.sessions.slice(start, start + state.pageSize);

  tbody.innerHTML = pageItems.map((s) => {
    const active = s.status === 'active';
    const statusTag = active
      ? `<span class="tag tag-positive"><span class="status-dot online"></span>Active</span>`
      : `<span class="tag">${escapeHtml(s.status)}</span>`;
    const usedBytes = Number(s.bytesIn || 0) + Number(s.bytesOut || 0);
    const speedStr = active && s.downBps ? formatBps(s.downBps) : '';

    return `
      <tr>
        <td class="mono">${escapeHtml(s.phone)}</td>
        <td><span class="tag ${s.type === 'free' || s.type === 'lan' ? 'tag-accent' : ''}">${s.type === 'lan' ? 'LAN · Family' : escapeHtml(s.type)}</span></td>
        <td class="mono" style="color: var(--text-secondary);">${escapeHtml(s.mac)} / ${escapeHtml(s.ip)}</td>
        <td class="mono">${usedBytes > 0 ? formatBytes(usedBytes) : '—'}${speedStr ? ` <span style="color: var(--accent); font-size: 11px;">(${speedStr})</span>` : ''}</td>
        <td class="mono" style="color: var(--text-secondary);">${formatDateTime(s.startedAt)}</td>
        <td class="mono">${s.expiresAt ? formatDateTime(s.expiresAt) : 'Lifetime'}</td>
        <td>${statusTag}</td>
        <td class="num-col">
          ${active ? `<button type="button" class="btn btn-danger btn-sm" onclick="disconnectSession('${s.id}')">Disconnect</button>` : '<span style="color: var(--text-muted);">—</span>'}
        </td>
      </tr>
    `;
  }).join('');

  renderPaginationBar('sessionsPagination', total, state.sessionsPage, state.pageSize, 'setSessionsPage');
}

function renderUsage() {
  const u = state.usage;
  if (!u) return;
  document.getElementById('usageTodayVal').textContent = formatBytes(u.totals.todayBytes);
  document.getElementById('usageWeekVal').textContent = formatBytes(u.totals.weekBytes);
  document.getElementById('usageMonthVal').textContent = formatBytes(u.totals.monthBytes);
  const telToday = document.getElementById('telTodayUsage');
  if (telToday) telToday.textContent = formatBytes(u.totals.todayBytes);

  const tbody = document.getElementById('usageTableBody');
  if (!u.users.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="color: var(--text-muted); padding: 24px 20px;">No data usage recorded for this period yet. Usage updates automatically every 60 seconds while users browse.</td></tr>`;
    return;
  }

  const maxBytes = Math.max(1, u.users[0].totalBytes);
  tbody.innerHTML = u.users.map((row) => {
    const pct = Math.max(3, Math.round((row.totalBytes / maxBytes) * 100));
    return `
      <tr>
        <td class="mono">${escapeHtml(row.phone)}</td>
        <td>${escapeHtml(row.name)}</td>
        <td><span class="tag ${row.type === 'free' ? 'tag-accent' : ''}">${escapeHtml(row.type)}</span></td>
        <td class="mono num-col">${formatBytes(row.bytesOut)}</td>
        <td class="mono num-col" style="color: var(--text-secondary);">${formatBytes(row.bytesIn)}</td>
        <td class="mono num-col" style="font-weight: 500;">${formatBytes(row.totalBytes)}</td>
        <td>
          <div style="height: 6px; width: 100%; background: var(--bg-raised); border-radius: 3px; overflow: hidden;">
            <div style="height: 100%; width: ${pct}%; background: var(--accent); border-radius: 3px;"></div>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function renderFreeLogs() {
  const tbody = document.getElementById('freeLogsTableBody');
  const now = Date.now();
  const total = state.freeLogs.length;
  const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
  if (state.freeLogsPage > totalPages) state.freeLogsPage = totalPages;

  if (!total) {
    tbody.innerHTML = `<tr><td colspan="6" style="color: var(--text-muted); padding: 24px 20px;">No free trial sessions yet</td></tr>`;
    renderPaginationBar('freeLogsPagination', 0, 1, state.pageSize, 'setFreeLogsPage');
    return;
  }

  const start = (state.freeLogsPage - 1) * state.pageSize;
  const pageItems = state.freeLogs.slice(start, start + state.pageSize);

  tbody.innerHTML = pageItems.map((f) => {
    const inCooldown = f.cooldownUntil > now;
    const statusTag = inCooldown
      ? `<span class="tag tag-warning"><span class="status-dot warning"></span>${formatRemaining(f.cooldownUntil)}</span>`
      : `<span class="tag">Eligible again</span>`;

    return `
      <tr>
        <td class="mono">${escapeHtml(f.phone)}</td>
        <td class="mono" style="color: var(--text-secondary);">${escapeHtml(f.mac)}</td>
        <td class="mono">${f.durationMinutes} min</td>
        <td class="mono" style="color: var(--text-secondary);">${formatDateTime(f.startedAt)}</td>
        <td>${statusTag}</td>
        <td class="num-col">
          <button type="button" class="btn btn-secondary btn-sm" onclick="clearFreeLog('${f.id}')">Reset cooldown</button>
        </td>
      </tr>
    `;
  }).join('');

  renderPaginationBar('freeLogsPagination', total, state.freeLogsPage, state.pageSize, 'setFreeLogsPage');
}

function renderCudySetup() {
  const ov = state.overview;
  if (!ov) return;
  const serverHost = (ov.lanIps && ov.lanIps.length ? ov.lanIps[0].address : window.location.hostname);
  const portSuffix = ov.port && ov.port !== 80 ? `:${ov.port}` : '';
  const items = [
    { label: 'Profile', value: 'Manual' },
    { label: 'UAM Server', value: `http://${serverHost}${portSuffix}/portal` },
    { label: 'UAM Secret', value: ov.settings.uamSecret },
    { label: 'RADIUS server 1', value: serverHost },
    { label: 'RADIUS Secret', value: ov.settings.radiusSecret },
    { label: 'CoA Port', value: String(ov.settings.coaPort || 3799) },
    { label: 'Preferred DNS', value: '8.8.8.8' },
    { label: 'UAM Allowed', value: serverHost },
  ];

  const grid = document.getElementById('cudyConfigGrid');
  grid.innerHTML = items.map((item) => `
    <div class="kv-box">
      <div>
        <div class="kv-label">${escapeHtml(item.label)}</div>
        <div class="kv-val">${escapeHtml(item.value)}</div>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" onclick="copyText('${escapeHtml(item.value)}')">Copy</button>
    </div>
  `).join('');
}

function populateSettings() {
  const ov = state.overview;
  if (!ov) return;
  const s = ov.settings;
  document.getElementById('setNetworkName').value = s.networkName;
  document.getElementById('setFreeDuration').value = s.freeDurationMinutes;
  document.getElementById('setFreeCooldown').value = s.freeCooldownHours;
  document.getElementById('setUamSecret').value = s.uamSecret;
  document.getElementById('setRadiusSecret').value = s.radiusSecret;
  document.getElementById('setRouterIp').value = s.routerIp;
  state.freeToggleValue = Boolean(s.freeEnabled);
  updateFreeSwitchUI();
}

function updateFreeSwitchUI() {
  const sw = document.getElementById('setFreeToggle');
  sw.setAttribute('aria-checked', state.freeToggleValue ? 'true' : 'false');
  document.getElementById('setFreeToggleLabel').textContent = state.freeToggleValue
    ? 'Enabled for unregistered numbers'
    : 'Disabled (members only)';
}

async function loadAll() {
  try {
    const [ov, mem, ses, fl, usg] = await Promise.all([
      api('/api/admin/overview'),
      api('/api/admin/members'),
      api('/api/admin/sessions'),
      api('/api/admin/free-logs'),
      api(`/api/admin/usage?period=${encodeURIComponent(state.usagePeriod)}`),
    ]);
    state.overview = ov;
    state.members = mem.members;
    state.sessions = ses.sessions;
    state.freeLogs = fl.freeLogs;
    state.usage = usg;

    renderOverview();
    renderMembers();
    renderSessions();
    renderFreeLogs();
    renderUsage();
    renderCudySetup();
    if (state.view === 'settings') populateSettings();
  } catch (err) {
    console.error(err);
  }
}

// Actions exposed globally for row buttons
window.copyText = (text) => {
  navigator.clipboard.writeText(text).then(() => showToast('Copied to clipboard'));
};

window.extendMember = async (id, months) => {
  await api(`/api/admin/members/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ extendMonths: months }),
  });
  showToast(`Extended validity by ${months} month`);
  loadAll();
};

window.toggleMember = async (id, enabled) => {
  await api(`/api/admin/members/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  });
  showToast(enabled ? 'Member resumed' : 'Member paused');
  loadAll();
};

window.deleteMember = async (id) => {
  if (!confirm('Remove this phone number from allowed members?')) return;
  await api(`/api/admin/members/${id}`, { method: 'DELETE' });
  showToast('Member removed');
  loadAll();
};

window.disconnectSession = async (id) => {
  await api(`/api/admin/sessions/${id}/disconnect`, { method: 'POST' });
  showToast('Session disconnected');
  loadAll();
};

window.clearFreeLog = async (id) => {
  await api(`/api/admin/free-logs/${id}`, { method: 'DELETE' });
  showToast('Cooldown reset');
  loadAll();
};

function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarBackdrop').classList.remove('open');
}

function openSidebar() {
  document.getElementById('sidebar').classList.add('open');
  document.getElementById('sidebarBackdrop').classList.add('open');
}

document.getElementById('mobileMenuBtn').addEventListener('click', openSidebar);
document.getElementById('closeSidebarBtn').addEventListener('click', closeSidebar);
document.getElementById('sidebarBackdrop').addEventListener('click', closeSidebar);

// Light / Dark theme switcher
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const label = document.getElementById('themeToggleLabel');
  if (label) label.textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
  try { localStorage.setItem('lg_admin_theme', theme); } catch (_) {}
  if (state.overview) renderChart(state.overview.chart);
}

const savedTheme = (() => {
  try { return localStorage.getItem('lg_admin_theme') || 'light'; } catch (_) { return 'light'; }
})();
applyTheme(savedTheme);

document.getElementById('themeToggleBtn').addEventListener('click', () => {
  const cur = document.documentElement.getAttribute('data-theme') || 'light';
  applyTheme(cur === 'dark' ? 'light' : 'dark');
});

document.getElementById('quickFreeToggle').addEventListener('click', async () => {
  if (!state.overview) return;
  const nextVal = !state.overview.settings.freeEnabled;
  try {
    await api('/api/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify({ freeEnabled: nextVal }),
    });
    state.freeToggleValue = nextVal;
    updateFreeSwitchUI();
    showToast(nextVal ? 'Free WiFi enabled' : 'Free WiFi turned off');
    loadAll();
  } catch (err) {
    showToast(err.message);
  }
});

// UI bindings
document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
  btn.addEventListener('click', () => {
    closeSidebar();
    switchView(btn.dataset.view);
  });
});

document.querySelectorAll('[data-jump]').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.jump));
});

document.getElementById('memberSearch').addEventListener('input', renderMembers);
document.getElementById('memberFilter').addEventListener('change', renderMembers);
document.getElementById('refreshSessionsBtn').addEventListener('click', () => {
  loadAll().then(() => showToast('Refreshed'));
});
document.getElementById('clearSessionLogsBtn').addEventListener('click', async () => {
  if (!confirm('Clear all disconnected and expired session logs? Active sessions will stay online.')) return;
  const res = await api('/api/admin/sessions/history', { method: 'DELETE' });
  state.sessionsPage = 1;
  showToast(`Cleared ${res.removed || 0} old log entries`);
  loadAll();
});
document.getElementById('clearFreeLogsBtn').addEventListener('click', async () => {
  if (!confirm('Clear all expired free trial logs? Active cooldowns will remain enforced.')) return;
  const res = await api('/api/admin/free-logs/expired', { method: 'DELETE' });
  state.freeLogsPage = 1;
  showToast(`Cleared ${res.removed || 0} expired free logs`);
  loadAll();
});
document.getElementById('globalRefreshBtn').addEventListener('click', () => {
  loadAll().then(() => showToast('Live data refreshed'));
});

window.addEventListener('hashchange', () => {
  const h = window.location.hash.replace('#', '');
  if (viewTitles[h] && h !== state.view) {
    switchView(h, false);
  }
});

document.querySelectorAll('#usagePeriodTabs .preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#usagePeriodTabs .preset-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.usagePeriod = btn.dataset.period;
    loadAll();
  });
});

document.getElementById('setFreeToggle').addEventListener('click', () => {
  state.freeToggleValue = !state.freeToggleValue;
  updateFreeSwitchUI();
});

document.getElementById('settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    networkName: document.getElementById('setNetworkName').value.trim(),
    freeEnabled: state.freeToggleValue,
    freeDurationMinutes: Number(document.getElementById('setFreeDuration').value),
    freeCooldownHours: Number(document.getElementById('setFreeCooldown').value),
    uamSecret: document.getElementById('setUamSecret').value.trim(),
    radiusSecret: document.getElementById('setRadiusSecret').value.trim(),
    routerIp: document.getElementById('setRouterIp').value.trim(),
  };
  const newPass = document.getElementById('setNewPassword').value;
  if (newPass) payload.newAdminPassword = newPass;

  try {
    await api('/api/admin/settings', { method: 'PATCH', body: JSON.stringify(payload) });
    document.getElementById('setNewPassword').value = '';
    showToast('Settings saved');
    loadAll();
  } catch (err) {
    showToast(err.message);
  }
});

function syncAddCategoryUI() {
  const isLan = document.getElementById('mCategory').value === 'lan';
  document.getElementById('mMacWrap').classList.toggle('hidden', !isLan);
  document.getElementById('mPhone').required = !isLan;
  document.getElementById('mPhoneLabel').textContent = isLan ? 'Phone number (optional for LAN)' : 'Phone number';
  if (isLan) {
    // Auto-select Lifetime for LAN Cable Family members
    state.selectedLifetime = true;
    state.selectedDurationMonths = null;
    document.querySelectorAll('#durationPresets .preset-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.lifetime === 'true');
    });
  }
}

document.getElementById('mCategory').addEventListener('change', syncAddCategoryUI);

// Add Member Modal
function openModal() {
  document.getElementById('addMemberError').classList.add('hidden');
  document.getElementById('addMemberForm').reset();
  state.selectedLifetime = false;
  state.selectedDurationMonths = 1;
  document.querySelectorAll('#durationPresets .preset-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.months === '1');
  });
  syncAddCategoryUI();
  document.getElementById('addMemberModal').classList.remove('hidden');
  document.getElementById('mPhone').focus();
}

function closeModal() {
  document.getElementById('addMemberModal').classList.add('hidden');
}

document.getElementById('openAddMemberBtn').addEventListener('click', openModal);
document.getElementById('addMemberTableBtn').addEventListener('click', openModal);
document.getElementById('closeModalBtn').addEventListener('click', closeModal);
document.getElementById('cancelModalBtn').addEventListener('click', closeModal);

document.querySelectorAll('#durationPresets .preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#durationPresets .preset-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    if (btn.dataset.lifetime === 'true') {
      state.selectedLifetime = true;
      state.selectedDurationMonths = null;
    } else {
      state.selectedLifetime = false;
      state.selectedDurationMonths = Number(btn.dataset.months);
    }
  });
});

document.getElementById('addMemberForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('addMemberError');
  errEl.classList.add('hidden');

  try {
    await api('/api/admin/members', {
      method: 'POST',
      body: JSON.stringify({
        phone: document.getElementById('mPhone').value.trim(),
        name: document.getElementById('mName').value.trim(),
        category: document.getElementById('mCategory').value,
        mac: document.getElementById('mMac').value.trim(),
        isLifetime: state.selectedLifetime,
        durationMonths: state.selectedDurationMonths || 1,
      }),
    });
    closeModal();
    showToast('Member added');
    loadAll();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
  await api('/api/admin/logout', { method: 'POST' });
  window.location.href = '/admin/login';
});

// Edit Member Modal
let editIsLifetime = false;
let editResetDevice = false;

function toDateInputValue(ts) {
  const d = new Date(ts || Date.now());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function updateEditValidityUI() {
  document.getElementById('eModeDate').classList.toggle('active', !editIsLifetime);
  document.getElementById('eModeLifetime').classList.toggle('active', editIsLifetime);
  document.getElementById('eDateWrap').classList.toggle('hidden', editIsLifetime);
}

window.openEditMember = (id) => {
  const m = state.members.find((x) => x.id === id);
  if (!m) return;
  editIsLifetime = Boolean(m.isLifetime);
  editResetDevice = false;

  document.getElementById('editMemberError').classList.add('hidden');
  document.getElementById('eId').value = m.id;
  document.getElementById('ePhone').value = m.phone;
  document.getElementById('eName').value = m.name || '';
  document.getElementById('eCategory').value = m.category || 'paid';
  document.getElementById('eExpiryDate').value = toDateInputValue(m.expiresAt || Date.now() + 30 * 86400000);
  updateEditValidityUI();

  const boundText = document.getElementById('eBoundDeviceText');
  const resetBtn = document.getElementById('eResetDeviceBtn');
  if (m.boundMac || m.boundDeviceId) {
    boundText.textContent = m.boundMac ? `MAC: ${m.boundMac}` : 'Browser device locked';
    resetBtn.classList.remove('hidden');
  } else {
    boundText.textContent = 'Not bound yet (locks on first login)';
    resetBtn.classList.add('hidden');
  }

  document.getElementById('editMemberModal').classList.remove('hidden');
};

function closeEditModal() {
  document.getElementById('editMemberModal').classList.add('hidden');
}

document.getElementById('closeEditModalBtn').addEventListener('click', closeEditModal);
document.getElementById('cancelEditModalBtn').addEventListener('click', closeEditModal);

document.getElementById('eModeDate').addEventListener('click', () => {
  editIsLifetime = false;
  updateEditValidityUI();
});

document.getElementById('eModeLifetime').addEventListener('click', () => {
  editIsLifetime = true;
  updateEditValidityUI();
});

function shiftEditDate(months) {
  const input = document.getElementById('eExpiryDate');
  const d = input.value ? new Date(input.value + 'T12:00:00') : new Date();
  d.setMonth(d.getMonth() + months);
  input.value = toDateInputValue(d.getTime());
}

document.getElementById('eSubMonthBtn').addEventListener('click', () => shiftEditDate(-1));
document.getElementById('eAddMonthBtn').addEventListener('click', () => shiftEditDate(1));

document.getElementById('eResetDeviceBtn').addEventListener('click', () => {
  editResetDevice = true;
  document.getElementById('eBoundDeviceText').textContent = 'Will unlock on save';
  document.getElementById('eResetDeviceBtn').classList.add('hidden');
});

document.getElementById('editMemberForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('editMemberError');
  errEl.classList.add('hidden');

  const id = document.getElementById('eId').value;
  const payload = {
    phone: document.getElementById('ePhone').value.trim(),
    name: document.getElementById('eName').value.trim(),
    category: document.getElementById('eCategory').value,
    isLifetime: editIsLifetime,
    resetDeviceLock: editResetDevice,
  };
  if (!editIsLifetime) {
    payload.customExpiry = document.getElementById('eExpiryDate').value;
  }

  try {
    await api(`/api/admin/members/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    closeEditModal();
    showToast('Member updated');
    loadAll();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

// Initial load: stay on current hash tab across page reloads + 5s live auto-refresh
const initialHash = window.location.hash.replace('#', '');
switchView(viewTitles[initialHash] ? initialHash : 'overview', false);
loadAll().then(populateSettings);
setInterval(loadAll, 5000);
