// ==========================================================================
// RENDER: SEMUA MODULE
// ==========================================================================
function renderAllModules() {
    renderDashboardStats();
    renderNotifications();
    renderFightCardPreview();
    renderActivityLogs();
    renderFightersTable();
    renderMatchesTable();
    triggerOrderFilter();
    renderPricingCards();
    renderVouchersTable(document.getElementById('searchVoucher')?.value || '');
    renderOtsTierOptions();
    fetchOtsStats();
}

// ==========================================================================
// RENDER: DASHBOARD STATS (FOKUS VOL. 5)
// ==========================================================================
function renderDashboardStats() {
    const statRevenue = document.getElementById('statRevenue');
    const statTickets = document.getElementById('statTickets');
    const statVerifiedTickets = document.getElementById('statVerifiedTickets');
    const statFighters = document.getElementById('statFighters');

    const vol5Orders = appState.pesanan.filter(o => (o.event_vol || 'vol5') === 'vol5');

    if (statRevenue) {
        const totalRevenue = vol5Orders
            .filter(o => o.payment_status === "PAID")
            .reduce((sum, o) => sum + (o.total_harga || 0), 0);
        statRevenue.innerText = `Rp ${totalRevenue.toLocaleString('id-ID')}`;
    }

    if (statTickets) {
        const totalTiketTerjual = vol5Orders
            .filter(o => o.payment_status === "PAID")
            .reduce((sum, o) => sum + (o.jumlah_tiket || 0), 0);
        statTickets.innerText = `${totalTiketTerjual} Terjual`;
    }

    if (statVerifiedTickets) {
        statVerifiedTickets.innerText = `${appState.total_hadir} Terverif`;
    }

    if (statFighters) {
        statFighters.innerText = appState.fighters.length;
    }
}

// ==========================================================================
// RENDER: NOTIFIKASI BELL — pesanan WAITING Vol. 5
// ==========================================================================
function renderNotifications() {
    const container = document.getElementById('notifContainer');
    const badge = document.getElementById('notifBadgeCount');
    if (!container) return;

    const waiting = appState.pesanan.filter(
        o => (o.event_vol || 'vol5') === 'vol5' && o.payment_status === "WAITING"
    );

    if (badge) {
        if (waiting.length > 0) {
            setDisplay(badge, 'flex');
            badge.innerText = waiting.length > 9 ? '9+' : waiting.length;
        } else {
            setDisplay(badge, 'none');
        }
    }

    if (waiting.length === 0) {
        container.innerHTML = `<p class="x-font-size-12px-color-555-3">Tidak ada pesanan Vol. 5 yang menunggu konfirmasi.</p>`;
        return;
    }

    container.innerHTML = "";
    waiting.slice(0, 8).forEach(o => {
        const item = document.createElement('div');
        item.className = "notif-item";
        item.classList.add('x-padding-10px-16px-border-bottom-1px');
        item.onmouseenter = () => item.style.background = "rgba(255,0,60,0.06)";
        item.onmouseleave = () => item.style.background = "transparent";
        item.innerHTML = `
            <div class="x-font-size-13px-font-weight-600">${escapeHtml(o.nama_pemesan)}</div>
            <div class="x-font-size-11px-color-666">
                <code class="x-color-ff003c">${escapeHtml(o.invoice_code)}</code> &bull; ${o.jumlah_tiket} tiket &bull; Rp ${Number(o.total_harga || 0).toLocaleString('id-ID')}
            </div>
        `;
        item.addEventListener('click', () => {
            openEditOrder(o.id, o.nama_pemesan, o.kontak_wa);
            document.getElementById('notifDropdown').classList.remove('show');
        });
        container.appendChild(item);
    });

    if (waiting.length > 8) {
        const more = document.createElement('div');
        more.classList.add('x-padding-10px-16px-font-size-11px');
        more.innerText = `+${waiting.length - 8} pesanan lainnya`;
        container.appendChild(more);
    }
}

// ==========================================================================
// RENDER: FIGHT CARD PREVIEW
// ==========================================================================
function renderFightCardPreview() {
    const container = document.getElementById('fightCardPreview');
    if (!container) return;
    container.innerHTML = "";
    if (appState.matches.length === 0) {
        container.innerHTML = "<p class='text-muted text-center' style='padding:20px;'>Belum ada agenda pertandingan.</p>";
        return;
    }
    appState.matches.forEach(m => {
        const fBlue = m.blue || {};
        const fRed = m.red || {};
        let badgeClass = m.status === "LIVE" ? "badge-danger" : (m.status === "FINISHED" ? "badge-success" : "badge-warning");
        const row = document.createElement('div');
        row.className = "preview-match-row";
        row.innerHTML = `
            <div class="fighter-mini-profile">
                <img src="${safeImageUrl(fBlue.photo_url)}" class="avatar-mini">
                <div>
                    <div class="name-mini">${escapeHtml(fBlue.nama || '-')}</div>
                    <div class="school-mini">${escapeHtml(fBlue.gym || 'Corner Biru')}</div>
                </div>
            </div>
            <div class="vs-badge-box">
                <span class="vs-text">VS</span>
                <div class="match-meta-info">${escapeHtml(m.weight_class || 'Catchweight')}</div>
                <span class="badge ${badgeClass} x-margin-top-6px">${escapeHtml(m.status || 'PENDING')}</span>
            </div>
            <div class="fighter-mini-profile text-right">
                <img src="${safeImageUrl(fRed.photo_url)}" class="avatar-mini">
                <div>
                    <div class="name-mini">${escapeHtml(fRed.nama || '-')}</div>
                    <div class="school-mini">${escapeHtml(fRed.gym || 'Corner Merah')}</div>
                </div>
            </div>
        `;
        container.appendChild(row);
    });
}

// ==========================================================================
// RENDER: ACTIVITY LOGS
// ==========================================================================
function renderActivityLogs() {
    const container = document.getElementById('activityLogList');
    if (!container) return;
    container.innerHTML = "";
    if (appState.logs.length === 0) {
        container.innerHTML = "<p class='text-muted' style='font-size:12px;'>Log riwayat kosong.</p>";
        return;
    }
    appState.logs.forEach(log => {
        const item = document.createElement('div');
        item.className = `log-item ${log.type === 'error' ? 'warning' : 'info'}`;
        item.innerHTML = `<div class="log-bullet"></div><p class="log-text">${escapeHtml(log.teks)}</p><span class="log-time">${escapeHtml(log.waktu)}</span>`;
        container.appendChild(item);
    });
}

// ==========================================================================
// RENDER: FIGHTERS TABLE
// ==========================================================================
function renderFightersTable(filterQuery = "") {
    const tbody = document.querySelector('#fighterTable tbody');
    if (!tbody) return;
    tbody.innerHTML = "";
    const filtered = appState.fighters.filter(f => String(f.nama || '').toLowerCase().includes(filterQuery.toLowerCase()));
    filtered.forEach(f => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>
                <div class="identity-cell">
                    <img src="${safeImageUrl(f.photo_url)}">
                    <div class="identity-meta">
                        <h4>${escapeHtml(f.nama)}</h4>
                        <p>"${escapeHtml(f.nickname || 'No Nickname')}"</p>
                    </div>
                </div>
            </td>
            <td>${escapeHtml(f.gym || '-')}</td>
            <td><strong>${escapeHtml(f.height || '-')} cm</strong></td>
            <td><strong>${escapeHtml(f.weight || '-')} kg</strong></td>
            <td>
                <button class="btn-action-icon edit-trigger" data-action="openEditFighter" data-id="${escapeHtml(f.id)}"><i class="fa-solid fa-pen-to-square"></i></button>
                <button class="btn-action-icon delete-trigger" data-action="triggerDeleteConfirm" data-type="fighter" data-id="${escapeHtml(f.id)}"><i class="fa-solid fa-trash-can"></i></button>
            </td>
        `;
        tbody.appendChild(tr);
    });
    updateMatchFormSelectOptions();
}

// ==========================================================================
// RENDER: MATCHES TABLE
// ==========================================================================
function renderMatchesTable(filterQuery = "") {
    const tbody = document.querySelector('#matchTable tbody');
    if (!tbody) return;
    tbody.innerHTML = "";
    appState.matches.forEach(m => {
        const namaBlue = m.blue ? m.blue.nama : '-';
        const namaRed = m.red ? m.red.nama : '-';
        if (filterQuery && !namaRed.toLowerCase().includes(filterQuery.toLowerCase()) && !namaBlue.toLowerCase().includes(filterQuery.toLowerCase())) return;
        let statusBadge = m.status === "LIVE"
            ? `<span class="badge badge-danger">LIVE</span>`
            : (m.status === "FINISHED"
                ? `<span class="badge badge-success">SELESAI</span>`
                : `<span class="badge badge-warning">PENDING</span>`);
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><strong>${escapeHtml(m.title || 'Regular Fight')}</strong></td>
            <td class="text-info">${escapeHtml(namaBlue)}</td>
            <td class="text-danger">${escapeHtml(namaRed)}</td>
            <td>${escapeHtml(m.weight_class || '-')}</td>
            <td>${statusBadge}</td>
            <td>
                <button class="btn-action-icon edit-trigger" data-action="openEditMatch" data-id="${escapeHtml(m.id)}"><i class="fa-solid fa-pen-to-square"></i></button>
                <button class="btn-action-icon delete-trigger" data-action="triggerDeleteConfirm" data-type="match" data-id="${escapeHtml(m.id)}"><i class="fa-solid fa-trash-can"></i></button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}
