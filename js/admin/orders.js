// ==========================================================================
// RENDER: ORDERS TABLE
// ==========================================================================
function buildWaTicketLink(order) {
    const cleanPhone = String(order.kontak_wa || '').replace(/[^0-9]/g, '');
    const waNumber = cleanPhone.startsWith('0') ? '62' + cleanPhone.slice(1) : cleanPhone;
    const ticketUrl = `${window.location.origin}/payment.html?token=${encodeURIComponent(order.access_token)}`;
    const msg = `Halo *${order.nama_pemesan}*! Pembayaran tiket *Tumbuk Siswa Vol. 5* (Invoice: *${order.invoice_code}*, ${order.jumlah_tiket} Tiket) sudah *LUNAS*.\n\nSimpan & buka E-Ticket QR kamu di link ini untuk masuk gate:\n${ticketUrl}`;
    return `https://wa.me/${waNumber}?text=${encodeURIComponent(msg)}`;
}

function renderOrdersTable(filterQuery = "", statusFilter = "ALL", volFilter = "vol5") {
    const tbody = document.querySelector('#orderTable tbody');
    if (!tbody) return;
    tbody.innerHTML = "";

    const filtered = appState.pesanan.filter(o => {
        const orderVol = o.event_vol || 'vol5';
        const matchVol = volFilter === "ALL" || orderVol === volFilter;
        const matchText = String(o.invoice_code).toLowerCase().includes(filterQuery.toLowerCase())
            || String(o.nama_pemesan).toLowerCase().includes(filterQuery.toLowerCase());
        const matchStatus = statusFilter === "ALL"
            || (statusFilter === "PAID" && o.payment_status === "PAID")
            || (statusFilter === "WAITING" && o.payment_status === "WAITING");
        return matchVol && matchText && matchStatus;
    });

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td class="x-text-align-center-padding-24px" colspan="7">Tidak ada data ditemukan.</td></tr>`;
        return;
    }

    filtered.forEach(o => {
        const isLunas = o.payment_status === "PAID";
        const isExpired = o.payment_status === "EXPIRED";
        const holders = o.ticket_holders || [];

        let statusBadge = `<span class="badge badge-warning">WAITING</span>`;
        if (isLunas) statusBadge = `<span class="badge badge-success">LUNAS / PAID</span>`;
        else if (isExpired) statusBadge = `<span class="badge badge-danger">EXPIRED</span>`;

        const hasValidWa = o.kontak_wa && o.kontak_wa !== '-' && o.kontak_wa.length >= 8;
        const sendWaBtn = (isLunas && o.access_token && hasValidWa)
            ? `<a href="${buildWaTicketLink(o)}" target="_blank" class="btn-action-icon x-color-25d366" title="Kirim Link E-Ticket ke WA"><i class="fa-brands fa-whatsapp"></i></a>`
            : '';

        const waColumnHtml = hasValidWa
            ? `<a href="https://wa.me/${encodeURIComponent(o.kontak_wa)}" target="_blank" class="text-info x-text-decoration-none"><i class="fa-brands fa-whatsapp"></i> +${escapeHtml(o.kontak_wa)}</a>`
            : `<span class="x-color-666">OTS Gate</span>`;

        const voucherInfo = o.voucher_code
            ? `<div class="x-font-size-10px-color-var-warning"><i class="fa-solid fa-tag"></i> ${escapeHtml(o.voucher_code)} (-Rp ${Number(o.diskon_nominal || 0).toLocaleString('id-ID')})</div>`
            : '';

        const trMain = document.createElement('tr');
        trMain.className = "order-main-row";
        trMain.innerHTML = `
            <td>
                <button class="btn-expand-row x-background-none-border-none" data-order-id="${escapeHtml(o.id)}" title="Lihat tiket holder">
                    <i class="fa-solid fa-chevron-right"></i>
                </button>
            </td>
            <td><code>${escapeHtml(o.invoice_code)}</code></td>
            <td><strong>${escapeHtml(o.nama_pemesan)}</strong> <small class="text-muted">(${o.jumlah_tiket} Tiket)</small>${voucherInfo}</td>
            <td>${waColumnHtml}</td>
            <td><span class="badge badge-info">${escapeHtml(String(o.tier_key).toUpperCase())}</span></td>
            <td>${statusBadge}</td>
            <td>
                <button class="btn-action-icon x-color-var-success" title="Edit / Konfirmasi Bayar" data-order-id="${escapeHtml(o.id)}" data-nama="${escapeHtml(o.nama_pemesan)}" data-wa="${escapeHtml(o.kontak_wa)}" data-action="openEditOrder"><i class="fa-solid fa-user-pen"></i></button>
                ${sendWaBtn}
                <button class="btn-action-icon x-color-fff" title="Print E-Ticket" data-action="printTicketCyberpunk" data-id="${escapeHtml(o.id)}"><i class="fa-solid fa-print"></i></button>
            </td>
        `;
        tbody.appendChild(trMain);

        const trExpand = document.createElement('tr');
        trExpand.className = "order-expand-row";
        trExpand.id = `expand-${o.id}`;
        setDisplay(trExpand, "none");

        let holdersHtml = "";
        if (holders.length === 0) {
            holdersHtml = `<td class="x-padding-12px-24px-color-555" colspan="7">Belum ada tiket holder terdaftar.</td>`;
        } else {
            const listItems = holders.map((t, idx) => {
                const checkinBadge = t.checked_in
                    ? `<span class="x-color-00ff66-font-size-11px">✓ MASUK ${t.checked_in_at ? new Date(t.checked_in_at).toLocaleTimeString('id-ID') : ''}</span>`
                    : `<span class="x-color-666-font-size-11px">Belum Check-In</span>`;
                return `
                    <div class="x-display-flex-align-items-center-2">
                        <span class="x-font-size-11px-color-444">${idx + 1}</span>
                        <code class="x-font-size-11px-color-888-2">${escapeHtml(t.qr_code || 'MENUNGGU PEMBAYARAN')}</code>
                        <span class="x-font-size-13px-color-ccc">${escapeHtml(t.nama_pengunjung)}</span>
                        ${checkinBadge}
                    </div>
                `;
            }).join('');
            holdersHtml = `
                <td class="x-padding-12px-24px-16px-background-rg" colspan="7">
                    <div class="x-font-size-10px-color-555">// TIKET HOLDER LIST</div>
                    ${listItems}
                </td>
            `;
        }
        trExpand.innerHTML = holdersHtml;
        tbody.appendChild(trExpand);
    });

    tbody.querySelectorAll('.btn-expand-row').forEach(btn => {
        btn.addEventListener('click', () => {
            const orderId = btn.getAttribute('data-order-id');
            const expandRow = document.getElementById(`expand-${orderId}`);
            const icon = btn.querySelector('i');
            if (!expandRow) return;
            if (expandRow.classList.contains("is-hidden") || expandRow.style.display === "none") {
                setDisplay(expandRow, "");
                icon.className = "fa-solid fa-chevron-down";
                btn.style.color = "#ff003c";
            } else {
                setDisplay(expandRow, "none");
                icon.className = "fa-solid fa-chevron-right";
                btn.style.color = "#666";
            }
        });
    });
}
