/* ==========================================================================
   SecondServe Business Portal Controller (100% Real-Time Data + Live Sync)
   Handles Overview Analytics, Slot Schedule, Cancellation Recovery Trigger,
   Service Catalog CRUD, Waitlist Queue, and Business Profile.
   ========================================================================== */

let offerTimerInterval = null;

document.addEventListener('DOMContentLoaded', async () => {
  const db = await MockBackend.syncNow();
  renderBusinessPortal(db);

  window.addEventListener('secondserve:db-updated', (event) => {
    renderBusinessPortal(event.detail);
  });
  window.addEventListener('storage', (event) => {
    if (event.key !== APP_CONFIG.STORAGE_KEYS.DB_STATE || !event.newValue) return;
    try {
      renderBusinessPortal(JSON.parse(event.newValue));
    } catch (error) {
      console.warn('Updated business portal data could not be read:', error);
      UI.showToast('Could not refresh platform data. Reload the business portal to try again.', 'error');
    }
  });
});

function renderBusinessPortal(updatedDb) {
  const user = Auth.requireRole('BUSINESS');
  if (!user) return;

  const db = updatedDb || MockBackend.init();
  const business =
    db.businesses.find(
      (b) => b.ownerUserId === user.id || b.ownerId === user.id || b.id === user.businessId
    ) || db.businesses[0];

  hydrateSidebar(user, business);

  const page = document.body.dataset.page;
  if (page === 'business-dashboard') renderDashboardPage(db, business);
  if (page === 'business-schedule') renderSchedulePage(db, business);
  if (page === 'business-services') renderServicesPage(db, business);
  if (page === 'business-waitlist') renderWaitlistPage(db, business);
  if (page === 'business-notifications') renderBusinessNotificationsPage(db, business);
  if (page === 'business-profile') renderProfilePage(db, business);
}

function hydrateSidebar(user, business) {
  const nameEl = document.getElementById('sidebarUserName');
  const bizEl = document.getElementById('sidebarBizName');
  const avatarEl = document.getElementById('sidebarAvatar');
  const logoutBtn = document.getElementById('logoutBtn');

  if (nameEl) nameEl.textContent = user.fullName;
  if (bizEl) bizEl.textContent = business ? business.name : 'Clinic / Studio Portal';
  if (avatarEl) avatarEl.textContent = user.fullName.slice(0, 2).toUpperCase();
  if (logoutBtn && !logoutBtn.dataset.bound) {
    logoutBtn.dataset.bound = 'true';
    logoutBtn.addEventListener('click', () => Auth.logout());
  }
}

/* ==========================================================================
1. OVERVIEW DASHBOARD + ACTIONABLE OPERATIONS QUEUE
   ========================================================================== */
function renderDashboardPage(db, business) {
  if (!business) {
    document.getElementById('welcomeBizTitle').textContent = 'Welcome to SecondServe';
    return;
  }

  const bizSlots = db.slots.filter((s) => s.businessId === business.id);
  const totalSlots = bizSlots.length;
  const cancelledSlots = bizSlots.filter((s) => s.wasCancelled).length;
  const recoveredSlots = bizSlots.filter((s) => s.status === 'RECOVERED').length;
  const recoveryRate = cancelledSlots > 0 ? Math.round((recoveredSlots / cancelledSlots) * 100) : 100;

  document.getElementById('welcomeBizTitle').textContent = `Welcome back, ${business.name}`;
  document.getElementById('verifyBadge').innerHTML = business.verified
    ? '<span class="badge badge-lime"><span class="status-dot"></span>Verified Provider</span>'
    : '<span class="badge badge-coral"><span class="status-dot"></span>Pending Admin Verification</span>';

  document.getElementById('kpiTotalSlots').textContent = totalSlots;
  document.getElementById('kpiCancelledSlots').textContent = cancelledSlots;
  document.getElementById('kpiRecoveredSlots').textContent = recoveredSlots;
  document.getElementById('kpiRecoveryRate').textContent = `${recoveryRate}%`;

  // Render Recent Slot & Recovery Activity Table
  const tbody = document.getElementById('recentActivityBody');
  if (tbody) {
    if (bizSlots.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="4" class="empty-state">No slots published yet. Go to <strong>Schedule &amp; Recovery</strong> to publish your first appointment slot.</td></tr>';
    } else {
      tbody.innerHTML = bizSlots
        .slice()
        .reverse()
        .map((slot) => {
          const service = db.services.find((srv) => srv.id === slot.serviceId);
          const booking = db.bookings.find((b) => b.slotId === slot.id && b.status === 'CONFIRMED');
          const customer = booking ? db.users.find((u) => u.id === booking.customerId) : null;

          return `
            <tr>
              <td class="mono-num">${slot.slotDate} · ${slot.startTime}</td>
              <td><strong>${UI.escapeHtml(service?.name || 'Service')}</strong></td>
              <td>${customer ? UI.escapeHtml(customer.fullName) : '<span style="color:var(--color-text-muted)">Awaiting match</span>'}</td>
              <td>${renderSlotStatusBadge(slot.status)}</td>
            </tr>
          `;
        })
        .join('');
    }
  }

  renderOperationsQueue(db, business, bizSlots);
}

function renderBusinessNotificationsPage(db, business) {
  const list = document.getElementById('businessNotificationsList');
  const count = document.getElementById('businessNotificationsCount');
  if (!list || !count || !business) return;

  const ownerId = business.ownerUserId || business.ownerId;
  const entries = db.waitlist
    .filter((entry) => entry.businessId === business.id)
    .slice()
    .sort((first, second) => {
      const firstDate = Date.parse(first.createdAt || '') || Number(first.id) || 0;
      const secondDate = Date.parse(second.createdAt || '') || Number(second.id) || 0;
      return secondDate - firstDate;
    });
  const notifications = db.notifications.filter(
    (notification) =>
      notification.userId === ownerId &&
      notification.businessId === business.id &&
      notification.type === 'WAITLIST_JOINED'
  );
  const notificationByWaitlistId = new Map(
    notifications.map((notification) => [notification.relatedWaitlistId, notification])
  );
  const unreadCount = notifications.filter((notification) => !notification.read).length;
  count.textContent = `${unreadCount} NEW`;

  if (entries.length === 0) {
    list.innerHTML = '<div class="business-notification-empty">No patient requests yet. New waitlist joins for your services will appear here.</div>';
    return;
  }

  list.innerHTML = entries
    .map((entry) => {
      const notification = notificationByWaitlistId.get(entry.id);
      const patient = db.users.find((user) => user.id === entry.customerId);
      const service = db.services.find((item) => item.id === entry.serviceId);
      const status = entry.status || 'WAITING';
      const preferredWindow = `${entry.preferredDate || 'Any date'} · ${entry.timeStart || 'Any time'}–${entry.timeEnd || ''}`;
      const joinedAt = entry.createdAt && !Number.isNaN(new Date(entry.createdAt).getTime())
        ? new Date(entry.createdAt).toLocaleString()
        : 'Previous waitlist request';
      const requestAction = status === 'WAITING'
        ? `<a class="btn btn-primary btn-sm" href="schedule.html?serviceId=${encodeURIComponent(entry.serviceId)}">Review in Slots &amp; Recovery</a>`
        : status === 'OFFERED'
          ? '<a class="btn btn-outline btn-sm" href="waitlist.html">View active offer</a>'
          : '';

      return `
        <article class="business-notification${notification && !notification.read ? ' is-unread' : ''}">
          <span class="business-notification-mark" aria-hidden="true">${notification && !notification.read ? '!' : '↗'}</span>
          <div class="business-notification-copy">
            <div class="business-notification-heading">
              <strong>${UI.escapeHtml(patient?.fullName || 'Customer')} joined the waitlist</strong>
              <span class="badge ${status === 'WAITING' ? 'badge-lime' : 'badge-neutral'}">${UI.escapeHtml(status)}</span>
              ${notification && !notification.read ? '<span class="badge badge-coral">NEW</span>' : ''}
            </div>
            <p>Requested service: <strong>${UI.escapeHtml(service?.name || 'Service')}</strong> · Preferred: ${UI.escapeHtml(preferredWindow)} · Match score: ${Number(entry.priorityScore) || 0}%</p>
            <time>${UI.escapeHtml(joinedAt)}</time>
          </div>
          <div class="business-notification-actions">
            ${requestAction}
            ${notification && !notification.read ? `<button type="button" class="btn btn-outline btn-sm" data-mark-waitlist-notification="${UI.escapeHtml(notification.id)}">Mark seen</button>` : ''}
          </div>
        </article>
      `;
    })
    .join('');

  list.querySelectorAll('[data-mark-waitlist-notification]').forEach((button) => {
    button.addEventListener('click', () => {
      const latestDb = MockBackend.init();
      const notificationId = Number(button.dataset.markWaitlistNotification);
      const notification = latestDb.notifications.find(
        (item) => item.id === notificationId && item.userId === ownerId && item.type === 'WAITLIST_JOINED'
      );
      if (!notification) return;
      notification.read = true;
      MockBackend.save(latestDb);
    });
  });
}

function renderOperationsQueue(db, business, bizSlots) {
  const queue = document.getElementById('operationsQueue');
  const summary = document.getElementById('operationsSummary');
  const count = document.getElementById('operationsQueueCount');
  if (!queue || !summary || !count) return;

  const now = new Date();
  const pendingOffers = db.offers.filter(
    (offer) => offer.businessId === business.id && offer.status === 'PENDING'
  );
  const upcomingOpenSlots = bizSlots
    .filter((slot) => {
      if (slot.status !== 'OPEN') return false;
      const start = new Date(`${slot.slotDate}T${slot.startTime}`);
      return !Number.isNaN(start.getTime()) && start >= now;
    })
    .sort((a, b) => new Date(`${a.slotDate}T${a.startTime}`) - new Date(`${b.slotDate}T${b.startTime}`));
  const waitingCustomers = db.waitlist.filter(
    (entry) => entry.businessId === business.id && entry.status === 'WAITING'
  );

  summary.innerHTML = `
    <div class="operations-metric">
      <span class="operations-metric-value">${pendingOffers.length}</span>
      <span class="operations-metric-label">Offers awaiting response</span>
    </div>
    <div class="operations-metric">
      <span class="operations-metric-value">${upcomingOpenSlots.length}</span>
      <span class="operations-metric-label">Upcoming open slots</span>
    </div>
    <div class="operations-metric">
      <span class="operations-metric-value">${waitingCustomers.length}</span>
      <span class="operations-metric-label">Customers waiting</span>
    </div>
  `;

  const items = [
    ...pendingOffers.map((offer) => {
      const slot = db.slots.find((item) => item.id === offer.slotId);
      const customer = db.users.find((item) => item.id === offer.customerId);
      const service = db.services.find((item) => item.id === offer.serviceId);
      const expired = new Date(offer.expiresAt) <= now;
      return {
        priority: expired ? 0 : new Date(offer.expiresAt).getTime(),
        urgent: true,
        title: expired ? 'Offer timed out — review the waitlist' : 'Recovery offer awaiting a response',
        detail: `${customer?.fullName || 'Customer'} · ${service?.name || 'Service'} · ${slot ? `${slot.slotDate} at ${slot.startTime}` : 'Slot details unavailable'}`,
        badge: expired ? 'EXPIRED' : 'EXPIRES IN',
        timer: expired ? '' : offer.expiresAt,
        href: 'waitlist.html',
        action: 'Review offers'
      };
    }),
    ...upcomingOpenSlots.map((slot) => {
      const service = db.services.find((item) => item.id === slot.serviceId);
      const matchingWaitlist = waitingCustomers.filter((entry) => entry.serviceId === slot.serviceId).length;
      return {
        priority: new Date(`${slot.slotDate}T${slot.startTime}`).getTime(),
        urgent: false,
        title: matchingWaitlist ? 'Open slot with waiting customers' : 'Upcoming slot is still open',
        detail: `${service?.name || 'Service'} · ${slot.slotDate} at ${slot.startTime}${matchingWaitlist ? ` · ${matchingWaitlist} matching ${matchingWaitlist === 1 ? 'customer' : 'customers'} waiting` : ''}`,
        badge: matchingWaitlist ? 'MATCH AVAILABLE' : 'OPEN SLOT',
        timer: '',
        href: matchingWaitlist ? 'waitlist.html' : 'schedule.html',
        action: matchingWaitlist ? 'Review waitlist' : 'Manage schedule'
      };
    })
  ].sort((a, b) => a.priority - b.priority);

  count.textContent = `${items.length} ${items.length === 1 ? 'ACTION' : 'ACTIONS'}`;
  if (!items.length) {
    queue.innerHTML = `
      <div class="operations-empty">
        <span class="operations-empty-mark" aria-hidden="true">✓</span>
        <div><strong>You're all caught up</strong><p>No pending recovery offers or upcoming open slots need attention.</p></div>
      </div>
    `;
  } else {
    queue.innerHTML = items.slice(0, 8).map((item) => `
      <article class="operations-item${item.urgent ? ' is-urgent' : ''}">
        <span class="operations-item-mark" aria-hidden="true">${item.urgent ? '!' : '↗'}</span>
        <div class="operations-item-copy">
          <div class="operations-item-heading">
            <strong>${UI.escapeHtml(item.title)}</strong>
            ${item.timer
              ? `<span class="badge badge-coral" data-business-offer-timer="${UI.escapeHtml(item.timer)}">${UI.formatCountdown(item.timer)}</span>`
              : `<span class="badge ${item.urgent ? 'badge-coral' : 'badge-neutral'}">${UI.escapeHtml(item.badge)}</span>`}
          </div>
          <p>${UI.escapeHtml(item.detail)}</p>
        </div>
        <a class="btn btn-outline btn-sm operations-item-action" href="${item.href}">${UI.escapeHtml(item.action)}</a>
      </article>
    `).join('');
  }

  clearInterval(offerTimerInterval);
  if (pendingOffers.length) {
    offerTimerInterval = setInterval(() => {
      document.querySelectorAll('[data-business-offer-timer]').forEach((timer) => {
        timer.textContent = UI.formatCountdown(timer.dataset.businessOfferTimer);
      });
    }, 1000);
  }
}

/* ==========================================================================
2. SCHEDULE & AUTOMATIC CANCELLATION RECOVERY TRIGGER
   ========================================================================== */
function renderSchedulePage(db, business) {
  if (!business) return;

  const serviceSelect = document.getElementById('slotServiceId');
  const bizServices = db.services.filter((s) => s.businessId === business.id && s.active && !s.deleted);

  if (serviceSelect) {
    serviceSelect.innerHTML = bizServices.length
      ? bizServices
          .map((s) => `<option value="${s.id}">${UI.escapeHtml(s.name)} (${s.durationMinutes}m)</option>`)
          .join('')
      : '<option value="">Add a service first in Services Catalog</option>';

    const requestedServiceId = Number(new URLSearchParams(window.location.search).get('serviceId'));
    if (bizServices.some((service) => service.id === requestedServiceId)) {
      serviceSelect.value = String(requestedServiceId);
    }
  }

  const dateInput = document.getElementById('slotDate');
  if (dateInput && !dateInput.value) {
    dateInput.value = new Date().toISOString().split('T')[0];
  }

  const createForm = document.getElementById('createSlotForm');
  if (createForm && !createForm.dataset.bound) {
    createForm.dataset.bound = 'true';
    createForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const latestDb = MockBackend.init();
      const serviceId = Number(serviceSelect.value);
      const slotDate = document.getElementById('slotDate').value;
      const startTime = document.getElementById('slotStartTime').value;
      const endTime = document.getElementById('slotEndTime').value;

      if (!serviceId || !slotDate || !startTime || !endTime) {
        UI.showToast('Please add an active service and complete all slot fields.', 'error');
        return;
      }

      const newSlot = {
        id: Date.now(),
        businessId: business.id,
        serviceId,
        slotDate,
        startTime,
        endTime,
        status: 'OPEN',
        wasCancelled: false
      };
      latestDb.slots.push(newSlot);

      const match = dispatchPriorityOffer(latestDb, newSlot);
      MockBackend.save(latestDb);
      UI.showToast(
        match
          ? `Slot published. ${match.user.fullName} received the top-ranked ${Number(match.candidate.priorityScore) || 0}% match offer.`
          : 'Slot published and open to customers. No matching waitlist requests were found.'
      );
      drawScheduleTable(latestDb, business);
    });
  }

  drawScheduleTable(db, business);
}

function drawScheduleTable(db, business) {
  const tbody = document.getElementById('scheduleTableBody');
  if (!tbody) return;

  const slots = db.slots.filter((s) => s.businessId === business.id);
  const customers = db.users
    .filter((user) => user.role === 'CUSTOMER')
    .slice()
    .sort((first, second) => String(first.fullName || '').localeCompare(String(second.fullName || '')));
  if (slots.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="6" class="empty-state">No slots created yet. Use the form above to publish an open slot.</td></tr>';
    return;
  }

  tbody.innerHTML = slots
    .map((slot) => {
      const service = db.services.find((s) => s.id === slot.serviceId);
      const activeBooking = db.bookings.find((b) => b.slotId === slot.id && b.status === 'CONFIRMED');
      const customer = activeBooking ? db.users.find((u) => u.id === activeBooking.customerId) : null;
      const pendingOffer = db.offers.find((offer) => offer.slotId === slot.id && offer.status === 'PENDING');
      const offeredCustomer = pendingOffer
        ? db.users.find((user) => user.id === pendingOffer.customerId)
        : null;
      const displayedCustomer = customer || offeredCustomer;

      let actionBtn = '<span style="color:var(--color-text-muted);font-size:12px;">No actions</span>';
      if (slot.status === 'BOOKED' || slot.status === 'RECOVERED') {
        actionBtn = `<button type="button" class="btn btn-coral btn-sm" data-cancel-slot="${slot.id}">Cancel &amp; Trigger Recovery</button>`;
      } else if (slot.status === 'OPEN') {
        const serviceAvailable = Boolean(service && service.active && !service.deleted);
        const hasWaitingMatch = serviceAvailable && db.waitlist.some(
          (entry) =>
            entry.businessId === slot.businessId &&
            entry.serviceId === slot.serviceId &&
            entry.status === 'WAITING'
        );
        const hasHistory = db.bookings.some((booking) => booking.slotId === slot.id) ||
          db.offers.some((offer) => offer.slotId === slot.id);
        const deleteBtn = hasHistory
          ? '<span style="color:var(--color-text-muted);font-size:12px;">Linked history</span>'
          : `<button type="button" class="btn btn-outline btn-sm" data-delete-slot="${slot.id}">Delete slot</button>`;
        actionBtn = `
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${!serviceAvailable
              ? '<span style="color:var(--color-text-muted);font-size:12px;">Service removed</span>'
              : hasWaitingMatch
              ? `<button type="button" class="btn btn-primary btn-sm" data-match-open-slot="${slot.id}">Match highest score</button>`
              : '<span style="color:var(--color-text-muted);font-size:12px;">Open to customers</span>'}
            ${deleteBtn}
          </div>
        `;
      } else if (slot.status === 'RECOVERING') {
        actionBtn = `<span class="badge badge-coral mono-num">OFFER DISPATCHED</span>`;
      }

      return `
        <tr>
          <td class="mono-num">${slot.slotDate}</td>
          <td class="mono-num">${slot.startTime} – ${slot.endTime}</td>
          <td><strong>${UI.escapeHtml(service?.name || 'Service')}</strong></td>
          <td>${displayedCustomer ? `${UI.escapeHtml(displayedCustomer.fullName)}${offeredCustomer && !customer ? ' <span class="badge badge-lime">OFFER PENDING</span>' : ''}` : '—'}</td>
          <td>${renderSlotStatusBadge(slot.status)}</td>
          <td>${actionBtn}</td>
        </tr>
      `;
    })
    .join('');

  // Bind Cancellation -> Automatic Matching Engine Execution
  tbody.querySelectorAll('[data-cancel-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const latestDb = MockBackend.init();
      const slotId = Number(btn.dataset.cancelSlot);
      executeAutomaticMatchingEngine(latestDb, slotId);
      drawScheduleTable(latestDb, business);
    });
  });

  tbody.querySelectorAll('[data-match-open-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const latestDb = MockBackend.init();
      const slotId = Number(btn.dataset.matchOpenSlot);
      const slot = latestDb.slots.find(
        (item) => item.id === slotId && item.businessId === business.id && item.status === 'OPEN'
      );
      if (!slot) {
        UI.showToast('This slot is no longer open.', 'error');
        drawScheduleTable(latestDb, business);
        return;
      }

      const match = dispatchPriorityOffer(latestDb, slot);
      if (!match) {
        UI.showToast('No matching waitlist requests are available for this slot.', 'error');
        drawScheduleTable(latestDb, business);
        return;
      }

      MockBackend.save(latestDb);
      UI.showToast(
        `${match.user.fullName} received the top-scoring offer (${Number(match.candidate.priorityScore) || 0}%).`
      );
      drawScheduleTable(latestDb, business);
    });
  });

  tbody.querySelectorAll('[data-delete-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const latestDb = MockBackend.init();
      const slotId = Number(btn.dataset.deleteSlot);
      const slot = latestDb.slots.find(
        (item) => item.id === slotId && item.businessId === business.id && item.status === 'OPEN'
      );
      if (!slot) {
        UI.showToast('This slot is no longer available to delete.', 'error');
        drawScheduleTable(latestDb, business);
        return;
      }

      const hasHistory = latestDb.bookings.some((booking) => booking.slotId === slotId) ||
        latestDb.offers.some((offer) => offer.slotId === slotId);
      if (hasHistory) {
        UI.showToast('This slot is linked to booking or offer history and cannot be deleted.', 'error');
        drawScheduleTable(latestDb, business);
        return;
      }
      if (!window.confirm('Delete this unused open slot? This action cannot be undone.')) return;

      latestDb.slots = latestDb.slots.filter((item) => item.id !== slotId);
      MockBackend.save(latestDb);
      UI.showToast('Open appointment slot deleted.');
      drawScheduleTable(latestDb, business);
    });
  });
}

function dispatchPriorityOffer(db, slot) {
  const candidates = db.waitlist
    .filter(
      (entry) =>
        entry.businessId === slot.businessId &&
        entry.serviceId === slot.serviceId &&
        entry.status === 'WAITING' &&
        db.users.some((user) => user.id === entry.customerId && user.role === 'CUSTOMER')
    )
    .sort((first, second) => (Number(second.priorityScore) || 0) - (Number(first.priorityScore) || 0));

  if (candidates.length === 0) {
    slot.status = 'OPEN';
    return null;
  }

  const candidate = candidates[0];
  const user = db.users.find((customer) => customer.id === candidate.customerId);
  const offerId = Date.now();
  candidate.status = 'OFFERED';
  slot.status = 'RECOVERING';
  db.offers.push({
    id: offerId,
    slotId: slot.id,
    waitlistId: candidate.id,
    customerId: candidate.customerId,
    businessId: slot.businessId,
    serviceId: slot.serviceId,
    status: 'PENDING',
    expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString()
  });
  db.notifications.push({
    id: offerId + 1,
    userId: candidate.customerId,
    type: 'SLOT_OFFER',
    relatedOfferId: offerId,
    message: `A slot opened for ${db.services.find((service) => service.id === slot.serviceId)?.name || 'your requested service'} on ${slot.slotDate} at ${slot.startTime}. You are the top match (${Number(candidate.priorityScore) || 0}%). Accept within 15 minutes.`,
    read: false,
    createdAt: new Date().toISOString()
  });

  return { candidate, user };
}

/**
 * Core Automatic Matching Engine
 */
function executeAutomaticMatchingEngine(db, slotId) {
  const slot = db.slots.find((s) => s.id === slotId);
  if (!slot) return;

  // 1. Cancel existing confirmed booking
  const existingBooking = db.bookings.find((b) => b.slotId === slot.id && b.status === 'CONFIRMED');
  if (existingBooking) {
    existingBooking.status = 'CANCELLED';
  }

  slot.wasCancelled = true;

  // 2. Dispatch the slot to the highest-scoring eligible waitlist customer.
  const match = dispatchPriorityOffer(db, slot);
  if (!match) {
    MockBackend.save(db);
    UI.showToast('Appointment cancelled. No matching waitlist entries—slot reopened publicly.', 'error');
    return;
  }

  MockBackend.save(db);
  UI.showToast(
    `Matching Engine triggered. ${match.user.fullName} received the highest-scoring offer (${Number(match.candidate.priorityScore) || 0}%).`
  );
}

/* ==========================================================================
3. SERVICE CATALOG MANAGEMENT
   ========================================================================== */
function renderServicesPage(db, business) {
  if (!business) return;

  const form = document.getElementById('addServiceForm');
  if (form && !form.dataset.bound) {
    form.dataset.bound = 'true';
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const latestDb = MockBackend.init();
      const name = document.getElementById('srvName').value.trim();
      const durationMinutes = Number(document.getElementById('srvDuration').value);
      const price = Number(document.getElementById('srvPrice').value);

      if (!name || durationMinutes <= 0) {
        UI.showToast('Enter a valid service name and duration.', 'error');
        return;
      }

      latestDb.services.push({
        id: Date.now(),
        businessId: business.id,
        name,
        durationMinutes,
        price: price || 0,
        active: true
      });

      const cloudConfigured = typeof FirebaseBridge !== 'undefined' && FirebaseBridge.init();
      const cloudSaved = await MockBackend.save(latestDb);
      form.reset();
      drawServicesGrid(latestDb, business);
      if (cloudConfigured && !cloudSaved) {
        UI.showToast('Service saved on this device, but could not sync to customer portals. Check the connection and try again.', 'error');
        return;
      }
      UI.showToast('Service published and available to customers.');
    });
  }

  drawServicesGrid(db, business);
}

function drawServicesGrid(db, business) {
  const container = document.getElementById('servicesListGrid');
  if (!container) return;

  const services = db.services.filter((s) => s.businessId === business.id && !s.deleted);
  if (services.length === 0) {
    container.innerHTML =
      '<div class="empty-state">No services added yet. Use the form above to add your first service.</div>';
    return;
  }

  container.innerHTML = services
    .map(
      (srv) => `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <span class="badge ${srv.active ? 'badge-lime' : 'badge-neutral'}">${srv.active ? 'ACTIVE' : 'PAUSED'}</span>
          <span class="mono-num" style="font-weight:700;">${UI.formatCurrency(srv.price)}</span>
        </div>
        <h3 style="font-size:1.1rem;margin-bottom:6px;">${UI.escapeHtml(srv.name)}</h3>
        <p style="font-size:13px;color:var(--color-text-secondary);margin-bottom:18px;">
          Duration: <strong class="mono-num">${srv.durationMinutes} mins</strong>
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-outline btn-sm" data-toggle-srv="${srv.id}">
            ${srv.active ? 'Pause Service' : 'Activate Service'}
          </button>
          <button type="button" class="btn btn-coral btn-sm" data-delete-srv="${srv.id}">Delete Service</button>
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-toggle-srv]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const latestDb = MockBackend.init();
      const id = Number(btn.dataset.toggleSrv);
      const srv = latestDb.services.find((s) => s.id === id && s.businessId === business.id && !s.deleted);
      if (srv) {
        srv.active = !srv.active;
        MockBackend.save(latestDb);
        drawServicesGrid(latestDb, business);
        UI.showToast(`Service ${srv.active ? 'activated' : 'paused'}.`);
      }
    });
  });

  container.querySelectorAll('[data-delete-srv]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const latestDb = MockBackend.init();
      const id = Number(btn.dataset.deleteSrv);
      const service = latestDb.services.find(
        (item) => item.id === id && item.businessId === business.id && !item.deleted
      );
      if (!service) {
        UI.showToast('This service is already removed.', 'error');
        drawServicesGrid(latestDb, business);
        return;
      }

      if (!window.confirm(
        `Remove "${service.name}" from your service catalog? Unused open slots will be removed, active waitlist requests will be closed, and existing appointment history will be preserved.`
      )) return;

      const relatedSlotIds = new Set(
        latestDb.slots.filter((slot) => slot.serviceId === id).map((slot) => slot.id)
      );
      const protectedSlotIds = new Set(
        latestDb.bookings
          .filter((booking) => booking.serviceId === id)
          .map((booking) => booking.slotId)
          .concat(latestDb.offers.filter((offer) => offer.serviceId === id).map((offer) => offer.slotId))
      );
      latestDb.slots = latestDb.slots.filter((slot) =>
        !relatedSlotIds.has(slot.id) || slot.status !== 'OPEN' || protectedSlotIds.has(slot.id)
      );

      latestDb.waitlist.forEach((entry) => {
        if (entry.serviceId === id && entry.status === 'WAITING') entry.status = 'CANCELLED';
      });

      const hasHistory = latestDb.bookings.some((booking) => booking.serviceId === id) ||
        latestDb.offers.some((offer) => offer.serviceId === id) ||
        latestDb.waitlist.some((entry) => entry.serviceId === id) ||
        latestDb.slots.some((slot) => slot.serviceId === id);
      if (hasHistory) {
        service.active = false;
        service.deleted = true;
        service.deletedAt = new Date().toISOString();
      } else {
        latestDb.services = latestDb.services.filter((item) => item.id !== id);
      }

      const cloudConfigured = FirebaseBridge.init();
      const cloudSaved = await MockBackend.save(latestDb);
      drawServicesGrid(latestDb, business);
      if (cloudConfigured && !cloudSaved) {
        UI.showToast('Service removed on this device, but the change could not sync to customer portals.', 'error');
      } else {
        UI.showToast('Service removed from your active catalog. Appointment history is preserved.');
      }
    });
  });
}

/* ==========================================================================
4. WAITING-LIST & LIVE OFFERS MONITOR
   ========================================================================== */
function renderWaitlistPage(db, business) {
  if (!business) return;

  const waitlistBody = document.getElementById('bizWaitlistBody');
  const offersBody = document.getElementById('bizOffersBody');

  if (waitlistBody) {
    const rows = db.waitlist.filter((w) => w.businessId === business.id);
    waitlistBody.innerHTML = rows.length
      ? rows
          .map((w) => {
            const customer = db.users.find((u) => u.id === w.customerId);
            const service = db.services.find((s) => s.id === w.serviceId);
            return `
              <tr>
                <td><strong>${UI.escapeHtml(customer?.fullName || 'Customer')}</strong></td>
                <td>${UI.escapeHtml(service?.name || 'Service')}</td>
                <td class="mono-num">${w.preferredDate} (${w.timeStart}–${w.timeEnd})</td>
                <td class="mono-num"><strong>${w.priorityScore}%</strong></td>
                <td><span class="badge ${w.status === 'OFFERED' ? 'badge-lime' : 'badge-neutral'}">${w.status}</span></td>
              </tr>
            `;
          })
          .join('')
      : '<tr><td colspan="5" class="empty-state">No patients on your waiting list yet.</td></tr>';
  }

  if (offersBody) {
    const offers = db.offers.filter((o) => o.businessId === business.id);
    offersBody.innerHTML = offers.length
      ? offers
          .map((o) => {
            const customer = db.users.find((u) => u.id === o.customerId);
            const slot = db.slots.find((s) => s.id === o.slotId);
            return `
              <tr>
                <td><strong>${UI.escapeHtml(customer?.fullName || 'Customer')}</strong></td>
                <td class="mono-num">${slot ? `${slot.slotDate} · ${slot.startTime}` : '—'}</td>
                <td><span class="badge ${o.status === 'ACCEPTED' ? 'badge-lime' : 'badge-coral'}">${o.status}</span></td>
                <td class="mono-num">${o.status === 'PENDING' ? UI.formatCountdown(o.expiresAt) : 'Completed'}</td>
              </tr>
            `;
          })
          .join('')
      : '<tr><td colspan="4" class="empty-state">No recovery offers dispatched yet.</td></tr>';
  }
}

/* ==========================================================================
5. BUSINESS PROFILE SETTINGS
   ========================================================================== */
function renderProfilePage(db, business) {
  const form = document.getElementById('bizProfileForm');
  if (!form || !business) return;

  document.getElementById('profBizName').value = business.name;
  document.getElementById('profCategory').value = business.category;
  document.getElementById('profCity').value = business.city;
  document.getElementById('profAddress').value = business.address;
  document.getElementById('profUpiId').value = business.upiId || '';
  document.getElementById('profLicense').value = business.licenseNumber;

  if (!form.dataset.bound) {
    form.dataset.bound = 'true';
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const latestDb = MockBackend.init();
      const targetBiz = latestDb.businesses.find((b) => b.id === business.id);
      if (!targetBiz) return;

      targetBiz.name = document.getElementById('profBizName').value.trim();
      targetBiz.category = document.getElementById('profCategory').value;
      targetBiz.city = document.getElementById('profCity').value.trim();
      targetBiz.address = document.getElementById('profAddress').value.trim();
      targetBiz.upiId = document.getElementById('profUpiId').value.trim();
      const cloudConfigured = FirebaseBridge.init();
      const cloudSaved = await MockBackend.save(latestDb);
      if (cloudConfigured && !cloudSaved) {
        UI.showToast('Profile saved in this browser, but could not sync to other devices. Check your connection and try again.', 'error');
      } else if (cloudConfigured) {
        UI.showToast('Business profile updated and synced to patient and admin portals.');
      } else {
        UI.showToast('Business profile updated in this browser. Cloud sync is unavailable.', 'error');
      }
    });
  }
}

function renderSlotStatusBadge(status) {
  const map = {
    OPEN: '<span class="badge badge-neutral">OPEN</span>',
    BOOKED: '<span class="badge badge-navy">BOOKED</span>',
    RECOVERING: '<span class="badge badge-coral"><span class="status-dot"></span>RECOVERING</span>',
    RECOVERED: '<span class="badge badge-lime"><span class="status-dot"></span>RECOVERED</span>'
  };
  return map[status] || `<span class="badge badge-neutral">${status}</span>`;
}