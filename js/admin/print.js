// ==========================================================================
// PRINT TIKET — QR RENDERED LOKAL DI BROWSER (UNTUK ONLINE & OTS)
// ==========================================================================
function openCyberpunkPrintWindow({ invoice_code, nama_pemesan, tier_label, total_harga, holders }) {
    const validHolders = (holders || []).filter(h => h.qr_code);
    if (validHolders.length === 0) {
        showToast("QR tiket belum tersedia.", "warning");
        return;
    }

    let tiketHtml = "";
    validHolders.forEach((tiket, idx) => {
        const safeNama = escapeHtml(String(tiket.nama_pengunjung || 'PENONTON').trim().toUpperCase());
        const safeTier = escapeHtml(String(tier_label || '').toUpperCase());
        const safeInvoice = escapeHtml(invoice_code);
        const safeQrCode = escapeHtml(tiket.qr_code);

        tiketHtml += `
        <div class="h-ticket-card x-page-break-after-always">
            <div class="h-hud-corner h-tl"></div>
            <div class="h-hud-corner h-tr"></div>
            <div class="h-hud-corner h-bl"></div>
            <div class="h-hud-corner h-br"></div>
            <div class="h-left-panel">
                <div class="h-brand-row">
                    <div class="h-logo-txt">TUMBUK<span class="x-color-cd0100">SISWA</span></div>
                    <div class="h-event-tag">VOL. ${APP_CONFIG.volume} / ${APP_CONFIG.eventYear}</div>
                </div>
                <div class="h-info-box">
                    <div class="h-mini-lbl">// COMPETITOR_NAME</div>
                    <div class="h-main-val h-name-txt">${safeNama}</div>
                </div>
                <div class="h-flex-row">
                    <div class="h-info-box">
                        <div class="h-mini-lbl">// TICKET_TIER</div>
                        <div class="h-main-val h-tier-txt">${safeTier}</div>
                    </div>
                    <div class="h-info-box">
                        <div class="h-mini-lbl">// INVOICE_REF</div>
                        <div class="h-main-val x-font-family-share-tech-mono-monospac">${safeInvoice}</div>
                    </div>
                </div>
                <div class="h-footer-lbl">
                    [SECURITY NOTE] ACCESS PASS ACTIVE. UNIQUE ID MATRIX ALLOWS FOR SINGLE SCAN ENTRY VALIDATION AT THE MAIN GATE.
                </div>
            </div>
            <div class="h-right-panel">
                <div class="h-vertical-tag">GATE PASS</div>
                <div class="h-qr-border">
                    <div class="h-qr-box" id="qr-render-${idx}" data-qr="${safeQrCode}"></div>
                </div>
                <div class="h-qr-code-str">${safeQrCode}</div>
            </div>
        </div>`;
    });

    const printWindow = window.open('', '_blank', 'width=800,height=600');
    printWindow.document.write(`<!DOCTYPE html><html><head>
        <title>Tiket — ${escapeHtml(invoice_code)}</title>
        <link href="https://fonts.googleapis.com/css2?family=Orbitron:wght@700;900&family=Share+Tech+Mono&display=swap" rel="stylesheet">
        <script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"><\/script>
        <link rel="stylesheet" href="${new URL('css/print/ticket-print.css', location.href)}">
        <link rel="stylesheet" href="${new URL('css/components/utilities.css', location.href)}">
    </head><body>
        <div class="print-header">
            <h2>✓ CETAK TIKET — ${escapeHtml(invoice_code)}</h2>
            <p>${escapeHtml(nama_pemesan)} &bull; ${escapeHtml(String(tier_label).toUpperCase())} &bull; ${validHolders.length} Tiket &bull; Rp ${Number(total_harga || 0).toLocaleString('id-ID')}</p>
        </div>
        <button class="print-btn" data-print>// CETAK / SAVE PDF</button>
        ${tiketHtml}
        <script src="${new URL('js/pages/ticket-print.js', location.href)}"><\/script>
    </body></html>`);
    printWindow.document.close();
}

function printTicketCyberpunk(orderId) {
    const order = appState.pesanan.find(o => o.id === orderId);
    if (!order) return;

    const holders = order.ticket_holders || [];
    const validHolders = holders.filter(h => h.qr_code);
    if (validHolders.length === 0) {
        showToast("QR tiket belum tersedia. Set order ke LUNAS terlebih dahulu.", "warning");
        return;
    }

    const tierObj = (appState.pricing || []).find(t => t.tier_key === order.tier_key);
    const tierLabel = tierObj ? tierObj.nama_tampil : String(order.tier_key);

    openCyberpunkPrintWindow({
        invoice_code: order.invoice_code,
        nama_pemesan: order.nama_pemesan,
        tier_label: tierLabel,
        total_harga: order.total_harga,
        holders: validHolders
    });
}
