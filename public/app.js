const state = {
  user: null,
  currentPage: 'dashboard',
  selectedLocationId: '',
  locations: [],
  eventSource: null,
  refreshCurrentView: null,
};

// --- Helpers ---
async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    credentials: 'include',
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function toast(msg, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  document.getElementById('toast-container').appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

async function withButtonLoading(btn, fn, loadingText = '⏳ Processing...') {
  if (!btn) return fn();
  if (btn.disabled) return;
  const originalHtml = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = loadingText;
  try {
    return await fn();
  } finally {
    if (document.body.contains(btn)) {
      btn.disabled = false;
      btn.innerHTML = originalHtml;
    }
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatRs(val) {
  return `₹${Number(val || 0).toFixed(2)}`;
}

function openModal(title, html) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('modal-backdrop').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modal-backdrop').classList.add('hidden');
  document.getElementById('modal-body').innerHTML = '';
}

document.getElementById('modal-close').addEventListener('click', closeModal);
document.getElementById('modal-backdrop').addEventListener('click', (e) => {
  if (e.target.id === 'modal-backdrop') closeModal();
});

// Searchable Dropdown Component
function createSearchableSelect(container, { placeholder = 'Search item...', options = [], openOnType = false, onSelect, onAfterSelect }) {
  container.classList.add('searchable-select');
  container.innerHTML = `
    <input type="text" class="ss-input" placeholder="${escapeHtml(placeholder)}" autocomplete="off" />
    <div class="ss-dropdown hidden"></div>
  `;

  const input = container.querySelector('.ss-input');
  const dropdown = container.querySelector('.ss-dropdown');
  let selected = null;
  let currentOptions = options;
  let filteredOptions = options;
  let activeIndex = -1;

  function renderList(filterText = '') {
    const q = filterText.trim().toLowerCase();
    filteredOptions = q
      ? currentOptions.filter((o) => o.label.toLowerCase().includes(q))
      : currentOptions;

    if (activeIndex >= filteredOptions.length) activeIndex = -1;

    if (!filteredOptions.length) {
      dropdown.innerHTML = `<div class="ss-empty">No matching items found</div>`;
    } else {
      dropdown.innerHTML = filteredOptions
        .map(
          (o, idx) => `
          <div class="ss-option ${idx === activeIndex ? 'active' : ''}" data-value="${escapeHtml(o.value)}">
            <span>${escapeHtml(o.label)}</span>
            ${o.meta ? `<span style="color:#64748b;font-size:12px;">${escapeHtml(o.meta)}</span>` : ''}
          </div>`
        )
        .join('');
    }
  }

  function pickOption(opt) {
    if (!opt) return;
    selected = opt;
    input.value = opt.label;
    activeIndex = -1;
    dropdown.classList.add('hidden');
    if (onSelect) onSelect(opt);
    if (onAfterSelect) onAfterSelect(opt);
  }

  input.addEventListener('focus', () => {
    if (openOnType && !input.value.trim()) {
      dropdown.classList.add('hidden');
      return;
    }
    renderList(input.value);
    dropdown.classList.remove('hidden');
  });

  input.addEventListener('input', () => {
    selected = null;
    activeIndex = -1;
    if (onSelect) onSelect(null);
    if (openOnType && !input.value.trim()) {
      dropdown.classList.add('hidden');
      return;
    }
    renderList(input.value);
    dropdown.classList.remove('hidden');
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (dropdown.classList.contains('hidden')) {
        renderList(input.value);
        dropdown.classList.remove('hidden');
      }
      if (filteredOptions.length) {
        activeIndex = (activeIndex + 1) % filteredOptions.length;
        renderList(input.value);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredOptions.length) {
        activeIndex = activeIndex <= 0 ? filteredOptions.length - 1 : activeIndex - 1;
        renderList(input.value);
      }
    } else if (e.key === 'Enter') {
      if (filteredOptions.length === 1) {
        e.preventDefault();
        pickOption(filteredOptions[0]);
      } else if (activeIndex >= 0 && filteredOptions[activeIndex]) {
        e.preventDefault();
        pickOption(filteredOptions[activeIndex]);
      }
    } else if (e.key === 'Escape') {
      dropdown.classList.add('hidden');
    }
  });

  dropdown.addEventListener('mousedown', (e) => {
    const optEl = e.target.closest('.ss-option');
    if (!optEl) return;
    const val = optEl.dataset.value;
    const found = currentOptions.find((o) => String(o.value) === String(val)) || null;
    pickOption(found);
  });

  document.addEventListener('click', (e) => {
    if (!container.contains(e.target)) {
      dropdown.classList.add('hidden');
    }
  });

  return {
    setOptions(newOpts) {
      currentOptions = newOpts;
      renderList(input.value);
    },
    getSelected() {
      return selected;
    },
    clear() {
      selected = null;
      activeIndex = -1;
      input.value = '';
      dropdown.classList.add('hidden');
    },
    focus() {
      input.focus();
    },
  };
}

// --- Auth & Boot ---
async function boot() {
  try {
    const health = await api('/api/health');
    document.getElementById('db-mode-pill').textContent = `DB: ${health.dbMode}`;
  } catch {
    // ignore
  }

  try {
    const { user } = await api('/api/auth/me');
    onLoginSuccess(user);
  } catch {
    showLoginView();
  }
}

function showLoginView() {
  state.user = null;
  if (state.eventSource) {
    state.eventSource.close();
    state.eventSource = null;
  }
  document.getElementById('login-view').classList.remove('hidden');
  document.getElementById('app-view').classList.add('hidden');
}

function connectRealtimeStream() {
  if (state.eventSource) {
    state.eventSource.close();
  }
  const es = new EventSource('/api/events', { withCredentials: true });
  state.eventSource = es;

  es.onmessage = async (event) => {
    try {
      const payload = JSON.parse(event.data || '{}');
      if (!payload.resource || payload.resource === 'connected') return;
      await refreshNotifBadge();
      if (typeof state.refreshCurrentView === 'function') {
        await state.refreshCurrentView(payload.resource);
      }
    } catch {
      // ignore parse errors
    }
  };
}

async function onLoginSuccess(user) {
  state.user = user;
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('app-view').classList.remove('hidden');

  document.getElementById('user-name-label').textContent = user.name;
  const roleBadge = document.getElementById('user-role-badge');
  roleBadge.textContent = user.role;
  roleBadge.className = `role-badge ${user.role}`;

  const isAdmin = user.role === 'admin';
  document.getElementById('admin-nav-section').classList.toggle('hidden', !isAdmin);
  document.getElementById('admin-location-filter-wrap').classList.toggle('hidden', !isAdmin);

  const locRes = await api('/api/locations');
  state.locations = locRes.locations || [];

  if (isAdmin) {
    const sel = document.getElementById('global-location-filter');
    sel.innerHTML =
      `<option value="">All Canteen Locations</option>` +
      state.locations.map((l) => `<option value="${l.id}">${escapeHtml(l.name)}</option>`).join('');
    sel.value = state.selectedLocationId;
    document.getElementById('user-location-pill').classList.add('hidden');
  } else {
    state.selectedLocationId = String(user.location_id || '');
    const pill = document.getElementById('user-location-pill');
    pill.textContent = `📍 ${user.location_name || 'Assigned Canteen'}`;
    pill.classList.remove('hidden');
  }

  await refreshNotifBadge();
  connectRealtimeStream();
  if (!state.notifTimer) {
    state.notifTimer = setInterval(() => {
      if (state.user) refreshNotifBadge();
    }, 15000);
  }
  navigate(state.currentPage || 'dashboard');
}

document.querySelectorAll('.chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById('login-username').value = btn.dataset.user;
    document.getElementById('login-password').value = btn.dataset.pass;
  });
});

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const submitBtn = e.target.querySelector('button[type="submit"]');
  await withButtonLoading(submitBtn, async () => {
    const errBox = document.getElementById('login-error');
    errBox.classList.add('hidden');
    try {
      const username = document.getElementById('login-username').value.trim();
      const password = document.getElementById('login-password').value;
      const { user } = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      await onLoginSuccess(user);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    }
  });
});

document.getElementById('logout-btn').addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST' });
  showLoginView();
});

document.getElementById('global-location-filter').addEventListener('change', (e) => {
  state.selectedLocationId = e.target.value;
  navigate(state.currentPage);
});

function closeMobileSidebar() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebar-overlay')?.classList.add('hidden');
}

document.getElementById('mobile-menu-btn')?.addEventListener('click', () => {
  document.getElementById('sidebar')?.classList.toggle('open');
  document.getElementById('sidebar-overlay')?.classList.toggle('hidden');
});

document.getElementById('sidebar-overlay')?.addEventListener('click', closeMobileSidebar);

document.getElementById('nav-list').addEventListener('click', (e) => {
  const btn = e.target.closest('.nav-item');
  if (!btn) return;
  closeMobileSidebar();
  navigate(btn.dataset.page);
});

async function refreshNotifBadge() {
  try {
    const { unreadCount } = await api('/api/notifications');
    const badge = document.getElementById('notif-badge');
    if (unreadCount > 0) {
      badge.textContent = unreadCount;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  } catch {
    // ignore
  }
}

const PAGE_TITLES = {
  dashboard: 'Dashboard',
  sales: 'Add Sale',
  purchases: 'Purchase & Master Items',
  inventory: 'Inventory Management',
  reports: 'Sales & Purchase Reports',
  notifications: 'Notifications',
  users: 'User Auth Management (Admin)',
  locations: 'Canteen Locations & Telegram Settings (Admin)',
};

function navigate(page) {
  state.currentPage = page;
  state.refreshCurrentView = null;
  document.querySelectorAll('.nav-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.page === page);
  });
  document.getElementById('page-title').textContent = PAGE_TITLES[page] || 'CanteenPOS';

  const handlers = {
    dashboard: renderDashboard,
    sales: renderSalesPage,
    purchases: renderPurchasesPage,
    inventory: renderInventoryPage,
    reports: renderReportsPage,
    notifications: renderNotificationsPage,
    users: renderUsersPage,
    locations: renderLocationsPage,
  };
  (handlers[page] || renderDashboard)();
}

function locQuery() {
  return state.user?.role === 'admin' && state.selectedLocationId
    ? `?location_id=${state.selectedLocationId}`
    : '';
}

// --- 1. DASHBOARD ---
async function renderDashboard() {
  const container = document.getElementById('page-content');
  container.innerHTML = `<div class="card">Loading dashboard...</div>`;
  try {
    const data = await api(`/api/dashboard${locQuery()}`);
    const s = data.stats;

    const todayIso = new Date().toISOString().slice(0, 10);
    container.innerHTML = `
      <div class="card" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
        <div>
          <div class="card-title">Daily Summary &amp; Telegram Dispatch</div>
          <div style="font-size:13px;color:var(--muted);">Select any date (default today) to send separate Sale &amp; Purchase reports to all configured location Telegram Chat IDs.</div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <input id="tg-report-date" type="date" value="${todayIso}" />
          <button id="tg-share-btn" class="btn btn-primary">✈️ Send Telegram Report</button>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-label">Today Sale (Rs.)</div>
          <div class="stat-value">${formatRs(s.todaySaleRs)}</div>
          <div class="stat-sub">Today Sale Count: ${s.todaySaleCount} bills</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Today Purchase Qty</div>
          <div class="stat-value">${s.todayPurchaseQty}</div>
          <div class="stat-sub">Total units purchased today</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Today Purchase (Rs.)</div>
          <div class="stat-value">${formatRs(s.todayPurchaseRs)}</div>
          <div class="stat-sub">Total purchase value today</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Last Week Sale</div>
          <div class="stat-value">${formatRs(s.lastWeekSaleRs)}</div>
          <div class="stat-sub">Last 7 days total</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Last Month Sale</div>
          <div class="stat-value">${formatRs(s.lastMonthSaleRs)}</div>
          <div class="stat-sub">Last 30 days total</div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">Recent Sales</div></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Item</th><th>Qty</th><th>Amount</th><th>Time</th></tr></thead>
              <tbody>
                ${
                  data.recentSales.length
                    ? data.recentSales
                        .map(
                          (r) => `<tr>
                            <td>${escapeHtml(r.item_name)}<br><small style="color:var(--muted)">${escapeHtml(r.location_name)}</small></td>
                            <td>${r.qty}</td>
                            <td>${formatRs(r.total_amount)}</td>
                            <td>${escapeHtml(r.created_at)}</td>
                          </tr>`
                        )
                        .join('')
                    : `<tr><td colspan="4">No sales yet.</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><div class="card-title">Recent Purchases</div></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Item</th><th>Party / Inv</th><th>Qty</th><th>Rs.</th></tr></thead>
              <tbody>
                ${
                  data.recentPurchases.length
                    ? data.recentPurchases
                        .map(
                          (r) => `<tr>
                            <td>${escapeHtml(r.item_name)}<br><small style="color:var(--muted)">${escapeHtml(r.location_name)}</small></td>
                            <td>${escapeHtml(r.party_name)}<br><small>${escapeHtml(r.invoice_number)}</small></td>
                            <td>${r.qty}</td>
                            <td>${formatRs(r.purchase_rs)}</td>
                          </tr>`
                        )
                        .join('')
                    : `<tr><td colspan="4">No purchases yet.</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    document.getElementById('tg-share-btn').addEventListener('click', () => {
      const selectedDate = document.getElementById('tg-report-date')?.value || '';
      openTelegramShareModal(selectedDate);
    });
    state.refreshCurrentView = async (resource) => {
      if (['sales', 'purchases', 'locations'].includes(resource)) {
        await renderDashboard();
      }
    };
  } catch (err) {
    container.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

async function openTelegramShareModal(selectedDate = '') {
  try {
    const q = new URLSearchParams();
    if (state.user.role === 'admin' && state.selectedLocationId) {
      q.set('location_id', state.selectedLocationId);
    }
    if (selectedDate) q.set('date', selectedDate);
    const qs = q.toString() ? `?${q.toString()}` : '';
    const { bundles, botConfigured } = await api(`/api/dashboard/telegram-summary${qs}`);

    const botNotice = !botConfigured
      ? `<div class="alert alert-warn" style="margin-bottom:12px;">
          <strong>TELEGRAM_BOT_TOKEN not set in .env!</strong> Create a free bot via <code>@BotFather</code> on Telegram and add <code>TELEGRAM_BOT_TOKEN=...</code> to your <code>.env</code> file, then restart the server.
        </div>`
      : '';

    const html =
      botNotice +
      bundles
        .map((b) => {
          const recips = b.recipients || [];
          return `
      <div class="card" style="margin-bottom:14px;">
        <div class="card-header">
          <strong>📍 ${escapeHtml(b.location_name)} (${escapeHtml(b.date)})</strong>
          <span>${recips.length} Telegram Chat(s)</span>
        </div>
        <div style="font-size:12px;font-weight:700;margin-bottom:4px;">Message 1: Sale Report</div>
        <div class="wa-preview-box">${escapeHtml(b.saleMessage)}</div>
        <div style="font-size:12px;font-weight:700;margin-bottom:4px;">Message 2: Purchase Report</div>
        <div class="wa-preview-box">${escapeHtml(b.purchaseMessage)}</div>
        ${
          recips.length
            ? `<div style="display:flex;flex-direction:column;gap:8px;margin-top:8px;">
                <button class="btn btn-success btn-sm tg-send-all" data-loc="${b.location_id}">✈️ Send to All Chats for ${escapeHtml(b.location_name)}</button>
              </div>`
            : `<div class="alert alert-warn">Admin must add Telegram Chat ID(s) for this location in Canteens &amp; Telegram settings.</div>`
        }
      </div>`;
        })
        .join('');

    openModal(`Telegram Sale & Purchase Report (${selectedDate || 'Today'})`, html || '<p>No locations found.</p>');

    document.querySelectorAll('.tg-send-all').forEach((btn) => {
      btn.addEventListener('click', () =>
        withButtonLoading(btn, async () => {
          try {
            const res = await api('/api/dashboard/telegram-send', {
              method: 'POST',
              body: JSON.stringify({
                date: selectedDate,
                location_id: Number(btn.dataset.loc),
              }),
            });
            if (res.errors?.length) {
              toast(`Sent ${res.sentCount} messages, ${res.errors.length} failed: ${res.errors[0]}`, 'error');
            } else {
              toast(`Sent ${res.sentCount} Telegram messages!`);
            }
          } catch (err) {
            toast(err.message, 'error');
          }
        })
      );
    });
  } catch (err) {
    toast(err.message, 'error');
  }
}

// --- 2. ADD SALE PAGE ---
async function renderSalesPage() {
  const container = document.getElementById('page-content');
  const isAdmin = state.user.role === 'admin';
  const activeLocId = isAdmin
    ? Number(state.selectedLocationId || state.locations[0]?.id || 1)
    : state.user.location_id;

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div class="card-title">Add Sale</div>
        ${
          isAdmin
            ? `<select id="sale-location-select" class="select-sm">
                ${state.locations.map((l) => `<option value="${l.id}" ${l.id === activeLocId ? 'selected' : ''}>${escapeHtml(l.name)}</option>`).join('')}
              </select>`
            : `<span class="location-pill">📍 ${escapeHtml(state.user.location_name || '')}</span>`
        }
      </div>
      <form id="add-sale-form" class="form-stack">
        <div class="form-row">
          <div class="form-group" style="grid-column: span 2;">
            <label>1. Search Item (Available in Inventory Only)</label>
            <div id="sale-item-select"></div>
          </div>
          <div class="form-group">
            <label for="sale-qty">2. Qty</label>
            <input id="sale-qty" type="number" min="1" step="1" placeholder="Enter qty" required />
          </div>
          <div class="form-group">
            <label for="sale-amount">3. Amount (Rs.) [Auto-Calculated]</label>
            <input id="sale-amount" type="text" readonly value="0.00" />
          </div>
          <div>
            <button type="submit" class="btn btn-primary btn-block">Add Sale</button>
          </div>
        </div>
        <div id="sale-stock-bar" class="stock-info-bar hidden"></div>
      </form>
    </div>

    <div class="card">
      <div class="card-header"><div class="card-title">Sale Data Table (Latest on Top)</div></div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Item Name</th>
              <th>Qty</th>
              <th>Price (Rs.)</th>
              <th>Date &amp; Time</th>
              <th>Location</th>
              ${isAdmin ? '<th>Actions</th>' : ''}
            </tr>
          </thead>
          <tbody id="sales-table-body"><tr><td colspan="6">Loading...</td></tr></tbody>
        </table>
      </div>
    </div>
  `;

  let currentInventory = [];
  let selectedInv = null;

  const ss = createSearchableSelect(document.getElementById('sale-item-select'), {
    placeholder: 'Type to search available item...',
    options: [],
    openOnType: true,
    onSelect: (opt) => {
      selectedInv = opt ? opt.raw : null;
      const bar = document.getElementById('sale-stock-bar');
      if (selectedInv) {
        bar.innerHTML = `
          <span>Available Inventory Qty: <strong>${selectedInv.qty} ${escapeHtml(selectedInv.unit)}</strong></span>
          <span>1 Pc Sale Price: <strong>${formatRs(selectedInv.sale_price)}</strong></span>
        `;
        bar.classList.remove('hidden');
      } else {
        bar.classList.add('hidden');
      }
      recalcSaleAmount();
    },
    onAfterSelect: () => {
      document.getElementById('sale-qty')?.focus();
    },
  });

  function recalcSaleAmount() {
    const qty = Number(document.getElementById('sale-qty').value || 0);
    const price = selectedInv ? Number(selectedInv.sale_price || 0) : 0;
    document.getElementById('sale-amount').value = (qty * price).toFixed(2);
  }

  document.getElementById('sale-qty').addEventListener('input', recalcSaleAmount);

  function getFormLocId() {
    const sel = document.getElementById('sale-location-select');
    return sel ? Number(sel.value) : activeLocId;
  }

  async function loadAvailableInventory() {
    const locId = getFormLocId();
    const res = await api(`/api/inventory?available=1&location_id=${locId}`);
    currentInventory = res.inventory || [];
    ss.setOptions(
      currentInventory.map((inv) => ({
        value: inv.item_id,
        label: inv.item_name,
        meta: `Stock: ${inv.qty} ${inv.unit} | ₹${inv.sale_price}`,
        raw: inv,
      }))
    );
  }

  async function loadSalesTable() {
    const res = await api(`/api/sales${locQuery()}`);
    const tbody = document.getElementById('sales-table-body');
    const rows = res.sales || [];
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="${isAdmin ? 6 : 5}">No sales recorded yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows
      .map(
        (s) => `
      <tr>
        <td><strong>${escapeHtml(s.item_name)}</strong></td>
        <td>${s.qty} ${escapeHtml(s.unit || '')}</td>
        <td><strong>${formatRs(s.total_amount)}</strong> <small style="color:var(--muted)">(@ ${formatRs(s.unit_price)})</small></td>
        <td>${escapeHtml(s.created_at)}</td>
        <td>${escapeHtml(s.location_name)}</td>
        ${
          isAdmin
            ? `<td>
                <button class="btn btn-outline btn-sm edit-sale-btn" data-id="${s.id}" data-qty="${s.qty}" data-name="${escapeHtml(s.item_name)}">Edit</button>
                <button class="btn btn-danger btn-sm del-sale-btn" data-id="${s.id}">Delete</button>
              </td>`
            : ''
        }
      </tr>`
      )
      .join('');

    if (isAdmin) {
      tbody.querySelectorAll('.edit-sale-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.id;
          openModal(
            `Edit Sale: ${btn.dataset.name}`,
            `<form id="edit-sale-form" class="form-stack">
              <div class="form-group">
                <label>New Qty</label>
                <input id="edit-sale-qty" type="number" min="1" step="1" value="${btn.dataset.qty}" required />
              </div>
              <button type="submit" class="btn btn-primary">Save Changes</button>
            </form>`
          );
          document.getElementById('edit-sale-form').addEventListener('submit', async (ev) => {
            ev.preventDefault();
            try {
              await api(`/api/sales/${id}`, {
                method: 'PUT',
                body: JSON.stringify({ qty: Number(document.getElementById('edit-sale-qty').value) }),
              });
              closeModal();
              toast('Sale updated');
              await Promise.all([loadAvailableInventory(), loadSalesTable()]);
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        });
      });

      tbody.querySelectorAll('.del-sale-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!confirm('Delete this sale entry and restore inventory?')) return;
          try {
            await api(`/api/sales/${btn.dataset.id}`, { method: 'DELETE' });
            toast('Sale deleted');
            await Promise.all([loadAvailableInventory(), loadSalesTable()]);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      });
    }
  }

  if (isAdmin) {
    document.getElementById('sale-location-select').addEventListener('change', async () => {
      ss.clear();
      selectedInv = null;
      document.getElementById('sale-stock-bar').classList.add('hidden');
      recalcSaleAmount();
      await loadAvailableInventory();
    });
  }

  document.getElementById('add-sale-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!selectedInv) {
      toast('Please select an available item from the dropdown', 'error');
      ss.focus();
      return;
    }
    const qty = Number(document.getElementById('sale-qty').value);
    if (!qty || qty <= 0) {
      toast('Please enter a valid quantity', 'error');
      return;
    }
    const submitBtn = e.target.querySelector('button[type="submit"]');
    await withButtonLoading(submitBtn, async () => {
      try {
        await api('/api/sales', {
          method: 'POST',
          body: JSON.stringify({
            item_id: selectedInv.item_id,
            qty,
            location_id: getFormLocId(),
          }),
        });
        toast('Sale added successfully');
        ss.clear();
        selectedInv = null;
        document.getElementById('sale-qty').value = '';
        document.getElementById('sale-amount').value = '0.00';
        document.getElementById('sale-stock-bar').classList.add('hidden');
        await Promise.all([loadAvailableInventory(), loadSalesTable(), refreshNotifBadge()]);
        // Auto-focus back to Input 1 (Item Search)
        ss.focus();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  await Promise.all([loadAvailableInventory(), loadSalesTable()]);
  state.refreshCurrentView = async (resource) => {
    if (['sales', 'purchases', 'inventory', 'items'].includes(resource)) {
      await Promise.all([loadAvailableInventory(), loadSalesTable()]);
    }
  };
  ss.focus();
}

// --- 3. PURCHASE PAGE ---
async function renderPurchasesPage() {
  const container = document.getElementById('page-content');
  const isAdmin = state.user.role === 'admin';
  const activeLocId = isAdmin
    ? Number(state.selectedLocationId || state.locations[0]?.id || 1)
    : state.user.location_id;

  container.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <div class="card-header"><div class="card-title">Add Item Name (Master List — Unique Only)</div></div>
        <form id="add-item-form" class="form-row">
          <div class="form-group">
            <label for="new-item-name">Item Name</label>
            <input id="new-item-name" type="text" placeholder="e.g. Cold Drink 500ml" required />
          </div>
          <div class="form-group">
            <label for="new-item-unit">Unit</label>
            <select id="new-item-unit">
              <option value="pcs">pcs</option>
              <option value="cup">cup</option>
              <option value="plate">plate</option>
              <option value="bottle">bottle</option>
              <option value="pack">pack</option>
              <option value="kg">kg</option>
              <option value="__custom__">+ Add Custom Unit</option>
            </select>
          </div>
          <div id="custom-unit-wrap" class="form-group hidden">
            <label for="new-item-custom-unit">Custom Unit Name</label>
            <input id="new-item-custom-unit" type="text" placeholder="e.g. box, dozen, liter" />
          </div>
          <div>
            <button type="submit" class="btn btn-success btn-block">Add Item</button>
          </div>
        </form>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Add Purchase Data</div>
          ${
            isAdmin
              ? `<select id="pur-location-select" class="select-sm">
                  ${state.locations.map((l) => `<option value="${l.id}" ${l.id === activeLocId ? 'selected' : ''}>${escapeHtml(l.name)}</option>`).join('')}
                </select>`
              : `<span class="location-pill">📍 ${escapeHtml(state.user.location_name || '')}</span>`
          }
        </div>
        <form id="add-purchase-form" class="form-stack">
          <div class="form-row">
            <div class="form-group">
              <label for="pur-invoice">1. Invoice Number</label>
              <input id="pur-invoice" type="text" placeholder="e.g. INV-1005" required />
            </div>
            <div class="form-group">
              <label for="pur-party">2. Party Name</label>
              <input id="pur-party" type="text" placeholder="Supplier / Party" required />
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label>3. Item Name (Search)</label>
              <div id="pur-item-select"></div>
            </div>
            <div class="form-group">
              <label for="pur-qty">4. Purchase Qty</label>
              <input id="pur-qty" type="number" min="1" step="1" placeholder="Qty" required />
            </div>
            <div class="form-group">
              <label for="pur-rs">5. Purchase Rs.</label>
              <input id="pur-rs" type="number" min="0" step="0.01" placeholder="Total Rs." required />
            </div>
          </div>
          <div>
            <button type="submit" class="btn btn-primary">Add Purchase</button>
          </div>
        </form>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><div class="card-title">Purchase Data Table (Latest on Top)</div></div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Item Name</th>
              <th>Qty</th>
              <th>Price (Rs.)</th>
              <th>Invoice &amp; Party</th>
              <th>Date &amp; Time</th>
              <th>Location</th>
              ${isAdmin ? '<th>Actions</th>' : ''}
            </tr>
          </thead>
          <tbody id="purchases-table-body"><tr><td colspan="7">Loading...</td></tr></tbody>
        </table>
      </div>
    </div>
  `;

  let selectedItem = null;
  const ss = createSearchableSelect(document.getElementById('pur-item-select'), {
    placeholder: 'Search item name...',
    options: [],
    onSelect: (opt) => {
      selectedItem = opt ? opt.raw : null;
    },
  });

  async function loadMasterItems() {
    const res = await api('/api/items');
    ss.setOptions(
      (res.items || []).map((it) => ({
        value: it.id,
        label: it.name,
        meta: it.unit,
        raw: it,
      }))
    );
  }

  async function loadPurchasesTable() {
    const res = await api(`/api/purchases${locQuery()}`);
    const tbody = document.getElementById('purchases-table-body');
    const rows = res.purchases || [];
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="${isAdmin ? 7 : 6}">No purchases recorded yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows
      .map(
        (p) => `
      <tr>
        <td><strong>${escapeHtml(p.item_name)}</strong></td>
        <td>${p.qty} ${escapeHtml(p.unit || '')}</td>
        <td><strong>${formatRs(p.purchase_rs)}</strong></td>
        <td>${escapeHtml(p.invoice_number)}<br><small style="color:var(--muted)">${escapeHtml(p.party_name)}</small></td>
        <td>${escapeHtml(p.created_at)}</td>
        <td>${escapeHtml(p.location_name)}</td>
        ${
          isAdmin
            ? `<td>
                <button class="btn btn-outline btn-sm edit-pur-btn" data-id="${p.id}" data-inv="${escapeHtml(p.invoice_number)}" data-party="${escapeHtml(p.party_name)}" data-qty="${p.qty}" data-rs="${p.purchase_rs}">Edit</button>
                <button class="btn btn-danger btn-sm del-pur-btn" data-id="${p.id}">Delete</button>
              </td>`
            : ''
        }
      </tr>`
      )
      .join('');

    if (isAdmin) {
      tbody.querySelectorAll('.edit-pur-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.id;
          openModal(
            'Edit Purchase',
            `<form id="edit-pur-form" class="form-stack">
              <div class="form-group"><label>Invoice Number</label><input id="ep-inv" value="${btn.dataset.inv}" required /></div>
              <div class="form-group"><label>Party Name</label><input id="ep-party" value="${btn.dataset.party}" required /></div>
              <div class="form-group"><label>Qty</label><input id="ep-qty" type="number" min="1" value="${btn.dataset.qty}" required /></div>
              <div class="form-group"><label>Purchase Rs.</label><input id="ep-rs" type="number" min="0" step="0.01" value="${btn.dataset.rs}" required /></div>
              <button type="submit" class="btn btn-primary">Save Changes</button>
            </form>`
          );
          document.getElementById('edit-pur-form').addEventListener('submit', async (ev) => {
            ev.preventDefault();
            try {
              await api(`/api/purchases/${id}`, {
                method: 'PUT',
                body: JSON.stringify({
                  invoice_number: document.getElementById('ep-inv').value,
                  party_name: document.getElementById('ep-party').value,
                  qty: Number(document.getElementById('ep-qty').value),
                  purchase_rs: Number(document.getElementById('ep-rs').value),
                }),
              });
              closeModal();
              toast('Purchase updated');
              await loadPurchasesTable();
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        });
      });

      tbody.querySelectorAll('.del-pur-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!confirm('Delete this purchase entry?')) return;
          try {
            await api(`/api/purchases/${btn.dataset.id}`, { method: 'DELETE' });
            toast('Purchase deleted');
            await loadPurchasesTable();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      });
    }
  }

  document.getElementById('new-item-unit').addEventListener('change', (e) => {
    const wrap = document.getElementById('custom-unit-wrap');
    const customInput = document.getElementById('new-item-custom-unit');
    if (e.target.value === '__custom__') {
      wrap.classList.remove('hidden');
      customInput.required = true;
      customInput.focus();
    } else {
      wrap.classList.add('hidden');
      customInput.required = false;
      customInput.value = '';
    }
  });

  document.getElementById('add-item-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    await withButtonLoading(submitBtn, async () => {
      try {
        const name = document.getElementById('new-item-name').value.trim();
        const unitSelect = document.getElementById('new-item-unit').value;
        const customUnit = document.getElementById('new-item-custom-unit').value.trim();
        const unit = unitSelect === '__custom__' ? customUnit : unitSelect;
        if (!unit) {
          toast('Please enter a custom unit name', 'error');
          return;
        }
        await api('/api/items', { method: 'POST', body: JSON.stringify({ name, unit }) });
        toast(`Item "${name}" (${unit}) added to master list`);
        document.getElementById('new-item-name').value = '';
        document.getElementById('new-item-custom-unit').value = '';
        document.getElementById('new-item-unit').value = 'pcs';
        document.getElementById('custom-unit-wrap').classList.add('hidden');
        await Promise.all([loadMasterItems(), refreshNotifBadge()]);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  document.getElementById('add-purchase-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!selectedItem) {
      toast('Please select an item name', 'error');
      ss.focus();
      return;
    }
    const locSel = document.getElementById('pur-location-select');
    const location_id = locSel ? Number(locSel.value) : activeLocId;
    const submitBtn = e.target.querySelector('button[type="submit"]');
    await withButtonLoading(submitBtn, async () => {
      try {
        await api('/api/purchases', {
          method: 'POST',
          body: JSON.stringify({
            location_id,
            invoice_number: document.getElementById('pur-invoice').value.trim(),
            party_name: document.getElementById('pur-party').value.trim(),
            item_id: selectedItem.id,
            qty: Number(document.getElementById('pur-qty').value),
            purchase_rs: Number(document.getElementById('pur-rs').value),
          }),
        });
        toast('Purchase added and inventory updated');
        document.getElementById('pur-invoice').value = '';
        document.getElementById('pur-party').value = '';
        document.getElementById('pur-qty').value = '';
        document.getElementById('pur-rs').value = '';
        ss.clear();
        selectedItem = null;
        await Promise.all([loadPurchasesTable(), refreshNotifBadge()]);
        // Auto-focus back to Input 1
        document.getElementById('pur-invoice').focus();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  await Promise.all([loadMasterItems(), loadPurchasesTable()]);
  state.refreshCurrentView = async (resource) => {
    if (['purchases', 'items'].includes(resource)) {
      await Promise.all([loadMasterItems(), loadPurchasesTable()]);
    }
  };
  document.getElementById('pur-invoice').focus();
}

// --- 4. INVENTORY PAGE ---
async function renderInventoryPage() {
  const container = document.getElementById('page-content');
  container.innerHTML = `
    <div class="card">
      <div class="card-header" style="align-items:flex-start;">
        <div>
          <div class="card-title">Inventory Stock &amp; Pricing</div>
          <div style="font-size:12px;color:#475569;margin-top:4px;background:#f8fafc;padding:6px 10px;border-radius:6px;border:1px solid var(--border);">
            <strong>Note:</strong>
            <strong>SA</strong> = Set Alert |
            <strong>NSA</strong> = Not Set Alert |
            <strong>SPS</strong> = Sale Price Set |
            <strong>NSPS</strong> = Not Sale Price Set
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <input id="inv-search" type="text" placeholder="Search item name..." style="min-width:200px;" />
          <select id="inv-alert-filter" class="select-sm" title="Filter by Alert Status">
            <option value="all">Alert: All</option>
            <option value="SA">SA</option>
            <option value="NSA">NSA</option>
          </select>
          <select id="inv-price-filter" class="select-sm" title="Filter by Sale Price Status">
            <option value="all">Price: All</option>
            <option value="SPS">SPS</option>
            <option value="NSPS">NSPS</option>
          </select>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Item Name</th>
              <th>Location</th>
              <th>Available Qty</th>
              <th>Alert Qty</th>
              <th>1 Pc Sale Price</th>
              <th>Actions (Alert &amp; Sale Price)</th>
            </tr>
          </thead>
          <tbody id="inv-table-body"><tr><td colspan="6">Loading...</td></tr></tbody>
        </table>
      </div>
    </div>
  `;

  async function loadInventory() {
    const search = document.getElementById('inv-search').value;
    const alertFilter = document.getElementById('inv-alert-filter').value;
    const priceFilter = document.getElementById('inv-price-filter').value;

    const q = new URLSearchParams();
    if (state.user.role === 'admin' && state.selectedLocationId) {
      q.set('location_id', state.selectedLocationId);
    }
    if (search.trim()) q.set('search', search.trim());
    if (alertFilter !== 'all') q.set('alert_filter', alertFilter);
    if (priceFilter !== 'all') q.set('price_filter', priceFilter);

    const res = await api(`/api/inventory?${q.toString()}`);
    const rows = res.inventory || [];
    const tbody = document.getElementById('inv-table-body');

    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="6">No inventory items found.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows
      .map((inv) => {
        const isLow = Number(inv.qty) <= Number(inv.alert_qty);
        return `
        <tr>
          <td><strong>${escapeHtml(inv.item_name)}</strong></td>
          <td>${escapeHtml(inv.location_name)}</td>
          <td>
            <strong style="color:${isLow ? 'var(--danger)' : 'var(--success)'};">${inv.qty} ${escapeHtml(inv.unit)}</strong>
            ${isLow ? `<span class="status-pill status-blocked">Low Stock</span>` : ''}
          </td>
          <td>${inv.alert_qty}</td>
          <td><strong>${formatRs(inv.sale_price)}</strong></td>
          <td>
            <button class="btn btn-warning btn-sm set-alert-btn" data-id="${inv.id}" data-name="${escapeHtml(inv.item_name)}" data-val="${inv.alert_qty}">Qty Alert Set</button>
            <button class="btn btn-primary btn-sm set-price-btn" data-id="${inv.id}" data-name="${escapeHtml(inv.item_name)}" data-val="${inv.sale_price}">1 Pc Sale Price</button>
          </td>
        </tr>`;
      })
      .join('');

    tbody.querySelectorAll('.set-alert-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        openModal(
          `Set Qty Alert: ${btn.dataset.name}`,
          `<form id="alert-form" class="form-stack">
            <div class="form-group">
              <label>Alert Threshold Qty (Notify when stock drops to or below this qty)</label>
              <input id="modal-alert-qty" type="number" min="0" step="1" value="${btn.dataset.val}" required />
            </div>
            <button type="submit" class="btn btn-warning">Save Alert Qty</button>
          </form>`
        );
        document.getElementById('alert-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          try {
            await api(`/api/inventory/${btn.dataset.id}/alert`, {
              method: 'PATCH',
              body: JSON.stringify({ alert_qty: Number(document.getElementById('modal-alert-qty').value) }),
            });
            closeModal();
            toast('Alert quantity updated');
            await Promise.all([loadInventory(), refreshNotifBadge()]);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      });
    });

    tbody.querySelectorAll('.set-price-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        openModal(
          `Set 1 Pc Sale Price: ${btn.dataset.name}`,
          `<form id="price-form" class="form-stack">
            <div class="form-group">
              <label>1 Piece Sale Price (Rs.) — Used automatically on Add Sale page</label>
              <input id="modal-sale-price" type="number" min="0" step="0.01" value="${btn.dataset.val}" required />
            </div>
            <button type="submit" class="btn btn-primary">Save Sale Price</button>
          </form>`
        );
        document.getElementById('price-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          try {
            await api(`/api/inventory/${btn.dataset.id}/price`, {
              method: 'PATCH',
              body: JSON.stringify({ sale_price: Number(document.getElementById('modal-sale-price').value) }),
            });
            closeModal();
            toast('1 Pc Sale Price updated');
            await loadInventory();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      });
    });
  }

  document.getElementById('inv-search').addEventListener('input', loadInventory);
  document.getElementById('inv-alert-filter').addEventListener('change', loadInventory);
  document.getElementById('inv-price-filter').addEventListener('change', loadInventory);

  await loadInventory();
  state.refreshCurrentView = async (resource) => {
    if (['inventory', 'sales', 'purchases', 'items'].includes(resource)) {
      await loadInventory();
    }
  };
}

// --- 5. REPORTS PAGE ---
async function renderReportsPage() {
  const container = document.getElementById('page-content');
  const isAdmin = state.user.role === 'admin';

  container.innerHTML = `
    <div class="card">
      <div class="card-header"><div class="card-title">Filter &amp; Download Reports</div></div>
      <form id="report-filter-form" class="form-row">
        <div class="form-group">
          <label>Report Type</label>
          <select id="rep-type">
            <option value="all">All (Sales &amp; Purchases)</option>
            <option value="sales">Sales Only</option>
            <option value="purchases">Purchases Only</option>
          </select>
        </div>
        <div class="form-group">
          <label>From Date</label>
          <input id="rep-from" type="date" />
        </div>
        <div class="form-group">
          <label>To Date</label>
          <input id="rep-to" type="date" />
        </div>
        <div class="form-group">
          <label>Item Name (Optional)</label>
          <div id="rep-item-select"></div>
        </div>
        ${
          isAdmin
            ? `<div class="form-group">
                <label>Location</label>
                <select id="rep-location">
                  <option value="">All Locations</option>
                  ${state.locations.map((l) => `<option value="${l.id}">${escapeHtml(l.name)}</option>`).join('')}
                </select>
              </div>`
            : ''
        }
        <div style="display:flex;gap:8px;">
          <button type="submit" class="btn btn-primary">View Report</button>
          <button type="button" id="rep-download-btn" class="btn btn-success">⬇ Download CSV</button>
        </div>
      </form>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-title">Report Results</div>
        <div id="rep-summary" style="font-size:13px;font-weight:700;"></div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Type</th>
              <th>Location</th>
              <th>Item Name</th>
              <th>Qty</th>
              <th>Rate</th>
              <th>Total (Rs.)</th>
              <th>Invoice / Party</th>
              <th>Date &amp; Time</th>
            </tr>
          </thead>
          <tbody id="rep-table-body"><tr><td colspan="8">Loading...</td></tr></tbody>
        </table>
      </div>
    </div>
  `;

  let selectedItemId = '';
  const ss = createSearchableSelect(document.getElementById('rep-item-select'), {
    placeholder: 'All items...',
    options: [],
    onSelect: (opt) => {
      selectedItemId = opt ? String(opt.value) : '';
    },
  });

  const itemsRes = await api('/api/items');
  ss.setOptions(
    (itemsRes.items || []).map((it) => ({
      value: it.id,
      label: it.name,
      meta: it.unit,
    }))
  );

  function buildParams() {
    const q = new URLSearchParams();
    q.set('type', document.getElementById('rep-type').value);
    const from = document.getElementById('rep-from').value;
    const to = document.getElementById('rep-to').value;
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    if (selectedItemId) q.set('item_id', selectedItemId);
    const locEl = document.getElementById('rep-location');
    if (locEl && locEl.value) q.set('location_id', locEl.value);
    return q.toString();
  }

  async function loadReport() {
    const res = await api(`/api/reports/data?${buildParams()}`);
    const rows = res.rows || [];
    const tbody = document.getElementById('rep-table-body');
    const totalAmt = rows.reduce((a, r) => a + Number(r.total_rs || 0), 0);
    document.getElementById('rep-summary').textContent = `Records: ${rows.length} | Sum: ${formatRs(totalAmt)}`;

    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="8">No matching records found.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows
      .map(
        (r) => `
      <tr>
        <td><span class="status-pill ${r.record_type === 'Sale' ? 'status-active' : 'status-inactive'}">${escapeHtml(r.record_type)}</span></td>
        <td>${escapeHtml(r.location_name)}</td>
        <td><strong>${escapeHtml(r.item_name)}</strong></td>
        <td>${r.qty}</td>
        <td>${formatRs(r.rate_rs)}</td>
        <td><strong>${formatRs(r.total_rs)}</strong></td>
        <td>${r.invoice_number !== '-' ? `${escapeHtml(r.invoice_number)} (${escapeHtml(r.party_name)})` : '-'}</td>
        <td>${escapeHtml(r.created_at)}</td>
      </tr>`
      )
      .join('');
  }

  document.getElementById('report-filter-form').addEventListener('submit', (e) => {
    e.preventDefault();
    loadReport();
  });

  document.getElementById('rep-download-btn').addEventListener('click', () => {
    window.location.href = `/api/reports/download?${buildParams()}`;
  });

  await loadReport();
  state.refreshCurrentView = async (resource) => {
    if (['sales', 'purchases'].includes(resource)) {
      await loadReport();
    }
  };
}

// --- 6. NOTIFICATIONS PAGE ---
async function renderNotificationsPage() {
  const container = document.getElementById('page-content');
  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div class="card-title">
          Notifications &amp; Low Stock Alerts
          <span id="notif-page-count" class="badge" style="margin-left:8px;">0</span>
        </div>
        <button id="mark-all-read-btn" class="btn btn-outline btn-sm">Mark All Read</button>
      </div>
      <div id="notif-list" class="form-stack">Loading...</div>
    </div>
  `;

  async function loadNotifs() {
    const res = await api('/api/notifications');
    const list = document.getElementById('notif-list');
    const items = res.notifications || [];
    const unread = Number(res.unreadCount || 0);
    const countEl = document.getElementById('notif-page-count');
    if (countEl) {
      countEl.textContent = `${unread} Unread / ${items.length} Total`;
    }
    if (!items.length) {
      list.innerHTML = `<div class="alert alert-info">No notifications right now.</div>`;
      return;
    }
    list.innerHTML = items
      .map(
        (n) => `
      <div class="alert ${n.type === 'low_stock' ? 'alert-warn' : 'alert-info'}" style="display:flex;justify-content:space-between;align-items:center;gap:12px;opacity:${n.is_read ? 0.65 : 1};">
        <div>
          <strong>${escapeHtml(n.title)}</strong>
          <div>${escapeHtml(n.message)}</div>
          <small style="color:var(--muted);">${escapeHtml(n.created_at)}</small>
        </div>
        ${
          !n.is_read
            ? `<button class="btn btn-outline btn-sm mark-read-btn" data-id="${n.id}">Mark Read</button>`
            : `<span class="status-pill status-inactive">Read</span>`
        }
      </div>`
      )
      .join('');

    list.querySelectorAll('.mark-read-btn').forEach((btn) => {
      btn.addEventListener('click', () =>
        withButtonLoading(btn, async () => {
          await api(`/api/notifications/${btn.dataset.id}/read`, { method: 'PATCH' });
          await Promise.all([loadNotifs(), refreshNotifBadge()]);
        })
      );
    });
  }

  document.getElementById('mark-all-read-btn').addEventListener('click', (e) =>
    withButtonLoading(e.currentTarget, async () => {
      await api('/api/notifications/read-all', { method: 'PATCH' });
      await Promise.all([loadNotifs(), refreshNotifBadge()]);
    })
  );

  await loadNotifs();
  state.refreshCurrentView = async () => {
    await loadNotifs();
  };
}

// --- 7. USERS AUTH PAGE (ADMIN ONLY) ---
async function renderUsersPage() {
  if (state.user.role !== 'admin') return;
  const container = document.getElementById('page-content');
  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div class="card-title">Users &amp; Access Control</div>
        <button id="add-user-btn" class="btn btn-primary btn-sm">+ Create User</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Username</th>
              <th>Role</th>
              <th>Canteen Location</th>
              <th>Status / Lock</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="users-table-body"><tr><td colspan="6">Loading...</td></tr></tbody>
        </table>
      </div>
    </div>
  `;

  async function loadUsers() {
    const res = await api('/api/users');
    const tbody = document.getElementById('users-table-body');
    tbody.innerHTML = (res.users || [])
      .map(
        (u) => `
      <tr>
        <td><strong>${escapeHtml(u.name)}</strong></td>
        <td>${escapeHtml(u.username)}</td>
        <td><span class="role-badge ${u.role}">${escapeHtml(u.role)}</span></td>
        <td>${escapeHtml(u.location_name || 'All / HQ')}</td>
        <td>
          <span class="status-pill ${u.is_active ? 'status-active' : 'status-inactive'}">${u.is_active ? 'Active' : 'Inactive'}</span>
          ${u.is_blocked ? `<span class="status-pill status-blocked">Blocked (5/5)</span>` : ''}
        </td>
        <td style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn btn-outline btn-sm edit-user-btn" data-user='${escapeHtml(JSON.stringify(u))}'>Edit</button>
          <button class="btn btn-warning btn-sm pwd-user-btn" data-id="${u.id}" data-name="${escapeHtml(u.name)}">${u.is_blocked ? 'Reset Password & Unlock' : 'Change Password'}</button>
          <button class="btn btn-outline btn-sm toggle-user-btn" data-id="${u.id}" data-active="${u.is_active ? 0 : 1}">${u.is_active ? 'Deactivate' : 'Activate'}</button>
          <button class="btn btn-danger btn-sm del-user-btn" data-id="${u.id}">Delete</button>
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('.edit-user-btn').forEach((btn) => {
      btn.addEventListener('click', () => openUserModal(JSON.parse(btn.dataset.user)));
    });

    tbody.querySelectorAll('.pwd-user-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        openModal(
          `Change Password: ${btn.dataset.name}`,
          `<form id="pwd-reset-form" class="form-stack">
            <div class="alert alert-info">Changing the password automatically unlocks the account if it was blocked after 5 failed attempts.</div>
            <div class="form-group">
              <label>New Password</label>
              <input id="new-user-pwd" type="password" minlength="4" required />
            </div>
            <button type="submit" class="btn btn-primary">Update Password &amp; Unlock</button>
          </form>`
        );
        document.getElementById('pwd-reset-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          try {
            await api(`/api/users/${btn.dataset.id}/password`, {
              method: 'PATCH',
              body: JSON.stringify({ password: document.getElementById('new-user-pwd').value }),
            });
            closeModal();
            toast('Password updated and account unlocked');
            await loadUsers();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      });
    });

    tbody.querySelectorAll('.toggle-user-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/users/${btn.dataset.id}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ is_active: Number(btn.dataset.active) }),
          });
          toast('User status updated');
          await loadUsers();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });

    tbody.querySelectorAll('.del-user-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this user permanently?')) return;
        try {
          await api(`/api/users/${btn.dataset.id}`, { method: 'DELETE' });
          toast('User deleted');
          await loadUsers();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  }

  function openUserModal(existing = null) {
    openModal(
      existing ? `Edit User: ${existing.name}` : 'Create New User',
      `<form id="user-form" class="form-stack">
        <div class="form-group"><label>Full Name</label><input id="uf-name" value="${escapeHtml(existing?.name || '')}" required /></div>
        <div class="form-group"><label>Username</label><input id="uf-username" value="${escapeHtml(existing?.username || '')}" required /></div>
        ${!existing ? `<div class="form-group"><label>Password</label><input id="uf-password" type="password" minlength="4" required /></div>` : ''}
        <div class="form-group">
          <label>Role</label>
          <select id="uf-role">
            <option value="user" ${existing?.role !== 'admin' ? 'selected' : ''}>User (Location Staff)</option>
            <option value="admin" ${existing?.role === 'admin' ? 'selected' : ''}>Admin</option>
          </select>
        </div>
        <div class="form-group">
          <label>Canteen Location</label>
          <select id="uf-location">
            ${state.locations.map((l) => `<option value="${l.id}" ${Number(existing?.location_id) === l.id ? 'selected' : ''}>${escapeHtml(l.name)}</option>`).join('')}
          </select>
        </div>
        <button type="submit" class="btn btn-primary">${existing ? 'Save Changes' : 'Create User'}</button>
      </form>`
    );

    document.getElementById('user-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const payload = {
        name: document.getElementById('uf-name').value.trim(),
        username: document.getElementById('uf-username').value.trim(),
        role: document.getElementById('uf-role').value,
        location_id: Number(document.getElementById('uf-location').value),
        is_active: existing ? existing.is_active : 1,
      };
      if (!existing) payload.password = document.getElementById('uf-password').value;

      try {
        if (existing) {
          await api(`/api/users/${existing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
          toast('User updated');
        } else {
          await api('/api/users', { method: 'POST', body: JSON.stringify(payload) });
          toast('User created');
        }
        closeModal();
        await loadUsers();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  document.getElementById('add-user-btn').addEventListener('click', () => openUserModal(null));
  await loadUsers();
  state.refreshCurrentView = async (resource) => {
    if (resource === 'users' || resource === 'locations') {
      await loadUsers();
    }
  };
}

// --- 8. LOCATIONS & TELEGRAM SETTINGS (ADMIN ONLY) ---
async function renderLocationsPage() {
  if (state.user.role !== 'admin') return;
  const container = document.getElementById('page-content');
  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div class="card-title">Canteen Locations &amp; Telegram Chat IDs</div>
        <button id="add-loc-btn" class="btn btn-primary btn-sm">+ Add Canteen Location</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Canteen Name</th>
              <th>Address</th>
              <th>Telegram Chat IDs</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="loc-table-body"><tr><td colspan="4">Loading...</td></tr></tbody>
        </table>
      </div>
    </div>
  `;

  async function loadLocations() {
    const res = await api('/api/locations');
    state.locations = res.locations || [];
    const tbody = document.getElementById('loc-table-body');
    tbody.innerHTML = state.locations
      .map((l) => {
        const tgList = l.telegram_chats || [];
        const tgHtml = tgList.length
          ? tgList
              .map(
                (t) => `
              <div style="display:inline-flex;align-items:center;gap:6px;background:#eff6ff;border:1px solid #bfdbfe;padding:3px 9px;border-radius:999px;font-size:12px;margin:2px;">
                <span>✈️ ${escapeHtml(t.label)}: ${escapeHtml(t.chat_id)}</span>
                <button class="del-tg-btn" data-loc-id="${l.id}" data-tg-id="${t.id}" style="background:none;border:none;color:var(--danger);cursor:pointer;font-weight:700;" title="Remove">&times;</button>
              </div>`
              )
              .join('')
          : '<span style="color:var(--muted)">No Telegram Chat IDs added</span>';

        return `
      <tr>
        <td><strong>${escapeHtml(l.name)}</strong></td>
        <td>${escapeHtml(l.address || '-')}</td>
        <td style="white-space:normal;min-width:240px;">${tgHtml}</td>
        <td style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn btn-outline btn-sm edit-loc-btn" data-loc='${escapeHtml(JSON.stringify(l))}'>Edit</button>
          <button class="btn btn-primary btn-sm tg-loc-btn" data-id="${l.id}" data-name="${escapeHtml(l.name)}">+ Add Telegram</button>
          <button class="btn btn-danger btn-sm del-loc-btn" data-id="${l.id}">Delete</button>
        </td>
      </tr>`;
      })
      .join('');

    tbody.querySelectorAll('.del-tg-btn').forEach((btn) => {
      btn.addEventListener('click', () =>
        withButtonLoading(
          btn,
          async () => {
            try {
              await api(`/api/locations/${btn.dataset.locId}/telegram/${btn.dataset.tgId}`, {
                method: 'DELETE',
              });
              toast('Telegram Chat ID removed');
              await loadLocations();
            } catch (err) {
              toast(err.message, 'error');
            }
          },
          '...'
        )
      );
    });

    tbody.querySelectorAll('.edit-loc-btn').forEach((btn) => {
      btn.addEventListener('click', () => openLocModal(JSON.parse(btn.dataset.loc)));
    });

    tbody.querySelectorAll('.tg-loc-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        openModal(
          `Add Telegram Chat ID: ${btn.dataset.name}`,
          `<form id="tg-chat-form" class="form-stack">
            <div class="form-group">
              <label>Contact Label (e.g. Manager, Owner, Group)</label>
              <input id="modal-tg-label" type="text" value="Manager" required />
            </div>
            <div class="form-group">
              <label>Telegram Chat ID (e.g. 123456789 or -1001234567890)</label>
              <input id="modal-tg-chat" type="text" placeholder="Enter Telegram Chat ID" required />
            </div>
            <button type="submit" class="btn btn-primary">Add Telegram Chat ID</button>
          </form>`
        );
        document.getElementById('tg-chat-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const submitBtn = ev.target.querySelector('button[type="submit"]');
          await withButtonLoading(submitBtn, async () => {
            try {
              await api(`/api/locations/${btn.dataset.id}/telegram`, {
                method: 'POST',
                body: JSON.stringify({
                  label: document.getElementById('modal-tg-label').value.trim(),
                  chat_id: document.getElementById('modal-tg-chat').value.trim(),
                }),
              });
              closeModal();
              toast('Telegram Chat ID added');
              await loadLocations();
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        });
      });
    });

    tbody.querySelectorAll('.del-loc-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this canteen location?')) return;
        try {
          await api(`/api/locations/${btn.dataset.id}`, { method: 'DELETE' });
          toast('Location deleted');
          await loadLocations();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  }

  function openLocModal(existing = null) {
    openModal(
      existing ? `Edit Location: ${existing.name}` : 'Add Canteen Location',
      `<form id="loc-form" class="form-stack">
        <div class="form-group"><label>Canteen Name</label><input id="lf-name" value="${escapeHtml(existing?.name || '')}" required /></div>
        <div class="form-group"><label>Address</label><input id="lf-addr" value="${escapeHtml(existing?.address || '')}" /></div>
        <button type="submit" class="btn btn-primary">${existing ? 'Save Changes' : 'Add Location'}</button>
      </form>`
    );
    document.getElementById('loc-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const payload = {
        name: document.getElementById('lf-name').value.trim(),
        address: document.getElementById('lf-addr').value.trim(),
      };
      try {
        if (existing) {
          await api(`/api/locations/${existing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
          toast('Location updated');
        } else {
          await api('/api/locations', { method: 'POST', body: JSON.stringify(payload) });
          toast('Location added');
        }
        closeModal();
        await loadLocations();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  document.getElementById('add-loc-btn').addEventListener('click', () => openLocModal(null));
  await loadLocations();
  state.refreshCurrentView = async (resource) => {
    if (resource === 'locations') {
      await loadLocations();
    }
  };
}

// Enforce autocomplete="off" on all forms and inputs (including dynamically rendered ones)
function enforceAutocompleteOff(root = document) {
  root.querySelectorAll('form, input').forEach((el) => {
    if (el.getAttribute('autocomplete') !== 'off') {
      el.setAttribute('autocomplete', 'off');
    }
  });
}
enforceAutocompleteOff(document);
new MutationObserver((mutations) => {
  for (const m of mutations) {
    for (const node of m.addedNodes) {
      if (node.nodeType === 1) {
        if (node.matches('form, input')) node.setAttribute('autocomplete', 'off');
        enforceAutocompleteOff(node);
      }
    }
  }
}).observe(document.body, { childList: true, subtree: true });

boot();
