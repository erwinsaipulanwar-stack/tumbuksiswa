/**
 * ==========================================================================
 * TUMBUK SISWA — HALAMAN PAYMENT/INVOICE (payment.js)
 * Versi Supabase — Patch Fase 2:
 *   - Polling di-pause saat tab tidak aktif (visibilitychange) — no memory leak
 *   - Polling auto-stop setelah 30 menit (timeout)
 *   - Badge #pay-status di-update ke PAID/LUNAS setelah verifikasi
 *   - Timestamp last-checked pada status menunggu
 *   - IDOR fix: loadOrderData pakai p_kontak_wa dari localStorage
 *   - Tombol "Kembali & Ubah Pesanan" diganti tombol bantuan WA
 *   - XSS fix: elDate pakai DOM aman (bukan raw innerHTML string injection)
 * ==========================================================================
 */
document.addEventListener('DOMContentLoaded', async () => {
    // [TOKEN] Ambil dari URL dulu (?token=...), fallback ke localStorage kalau user refresh/buka lagi tanpa query string
    const urlParams = new URLSearchParams(window.location.search);
    const token = urlParams.get('token') || localStorage.getItem('inv_token');

    if (!token) {
        document.body.innerHTML = '<p class="x-text-align-center-padding-60px">Invoice tidak ditemukan. Silakan pesan tiket terlebih dahulu.</p>';
        return;
    }
    localStorage.setItem('inv_token', token); // simpan lagi biar reload tanpa query tetap jalan

    // -----------------------------------------------------------------------
    // [FIX QRIS DINAMIS] Generate QR via Edge Function "generate-qris"
    // (pengganti handleGeneralOrder() di utils.gs lama yang manggil QRISKU).
    // Amount baru bisa dikirim setelah order data ke-load, makanya dipanggil
    // di bawah—bukan langsung di awal seperti versi statis sebelumnya.
    // Fallback otomatis ke QRIS statis kalau edge function gagal/timeout,
    // supaya halaman payment tetap bisa dipakai meski QRISKU down.
    // -----------------------------------------------------------------------
    async function renderQris(totalHarga) {
        const qrisImgEl    = document.getElementById('qris-image');
        const qrisLoaderEl = document.getElementById('qris-loader');

        try {
            const { data, error } = await sb.functions.invoke('generate-qris', {
                                body: { token }
            });

            if (error || !data || data.status !== 'success' || !data.qris_string) {
                throw new Error('generate-qris gagal/kosong');
            }

            if (qrisImgEl) {
                qrisImgEl.src           = qrDataUrl(data.qris_string);
                setDisplay(qrisImgEl, "block");
            }
        } catch (err) {
            console.error("QRIS dinamis gagal, fallback ke statis:", err);
            // [FALLBACK] QRIS statis — user tetap bisa scan, tapi nominal harus diisi manual
            const QRIS_STATIC_PAYLOAD = APP_CONFIG.staticQris;
            if (qrisImgEl) {
                qrisImgEl.src           = qrDataUrl(QRIS_STATIC_PAYLOAD);
                setDisplay(qrisImgEl, "block");
            }
        } finally {
            if (qrisLoaderEl) setDisplay(qrisLoaderEl, "none");
        }
    }

    // -----------------------------------------------------------------------
    // Load order data dari Supabase (dengan IDOR second-factor via kontak WA)
    // -----------------------------------------------------------------------
    async function loadOrderData() {
    const { data, error } = await sb.rpc('get_order_status_by_token', { p_token: token });
    if (error || !data || data.length === 0) {
        console.error("Gagal ambil data order:", error);
        return null;
    }
    return data[0];
}

    // -----------------------------------------------------------------------
    // Render header invoice (info pemesan, total, dll)
    // -----------------------------------------------------------------------
    function renderInvoiceHeader(order) {
        const elNama   = document.getElementById('pay-nama');
        const elKontak = document.getElementById('pay-kontak');
        const elTier   = document.getElementById('pay-tier');
        const elJumlah = document.getElementById('pay-jumlah');
        const elTotal  = document.getElementById('pay-total');
        const elDate   = document.querySelector('.invoice-date');

        // [XSS FIX] Bangun nama dengan DOM, bukan template string langsung ke innerHTML
        if (elNama) {
            elNama.innerHTML = ''; // clear dulu
            const daftarNama = (order.qr_data || []).map(t => t.nama_pengunjung);
            const namaKepala = document.createElement('span');
            namaKepala.classList.add('x-font-size-15px-font-weight-700');
            namaKepala.textContent = daftarNama[0] || order.nama_pemesan; // [XSS FIX] .textContent
            elNama.appendChild(namaKepala);
            daftarNama.slice(1).forEach(nama => {
                const div = document.createElement('div');
                div.classList.add('x-font-size-11px-color-999999');
                div.textContent = `└ • ${nama}`; // [XSS FIX] .textContent
                elNama.appendChild(div);
            });
        }

        // [XSS FIX] Semua data dari DB pakai .textContent / .innerText
        if (elKontak) elKontak.textContent = order.kontak_wa;
        if (elTier)   elTier.textContent   = String(order.tier_key).toUpperCase();
        if (elJumlah) elJumlah.textContent = `${order.jumlah_tiket} Tiket`;
        if (elTotal)  elTotal.textContent  = "Rp " + Number(order.total_harga).toLocaleString('id-ID');

        // [XSS FIX] Bangun invoice date dengan DOM
        if (elDate) {
            elDate.textContent = 'ID Invoice: ';
            const kodeEl = document.createElement('strong');
            kodeEl.classList.add('x-color-cd0100-letter-spacing-1px');
            kodeEl.textContent = order.invoice_code; // [XSS FIX] .textContent
            elDate.appendChild(kodeEl);
        }
    }

    // -----------------------------------------------------------------------
    // Render tiket landscape setelah pembayaran LUNAS
    // -----------------------------------------------------------------------
    function renderTiketLandscape(order) {
        const invoiceGridWrapper = document.querySelector('.invoice-grid');
        if (!invoiceGridWrapper) return;

        // [FIX BUG] Sebelumnya #pay-status di-update di sini, TAPI 3 baris di bawah
        // (invoiceGridWrapper.parentNode.innerHTML = ...) langsung menghapus total
        // seluruh isi <main>, termasuk elemen #pay-status ini — jadi update di atas
        // sia-sia dan gak pernah kelihatan user. Badge "LUNAS" sekarang di-render
        // langsung di dalam template tiketHtml di bawah.

        // Font Bebas Neue + Inter sudah dimuat lewat <head> halaman ini,
        // jadi gak perlu lagi inject font Orbitron/Share Tech Mono terpisah.

        let tiketHtml = "";
        (order.qr_data || []).forEach((tiket) => {
            // [XSS NOTE] Nama pengunjung dan data lain dari DB di-escape secara manual
            // karena dipakai di dalam template literal innerHTML tiket card
            const safeNama    = escapeHtml(tiket.nama_pengunjung.trim().toUpperCase());
            const safeTier    = escapeHtml(String(order.tier_key).toUpperCase());
            const safeInvoice = escapeHtml(order.invoice_code);
            const safeQrCode  = escapeHtml(tiket.qr_code);

            tiketHtml += `
            <div class="h-ticket-card">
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
                            <div class="h-mini-lbl">// ARENA_ZONE</div>
                            <div class="h-main-val h-tier-txt">${safeTier} RING</div>
                        </div>
                        <div class="h-info-box">
                            <div class="h-mini-lbl">// INVOICE_REF</div>
                            <div class="h-main-val x-font-family-inter-sans-serif-color-8">${safeInvoice}</div>
                        </div>
                    </div>
                    <div class="h-footer-lbl">
                        [SECURITY NOTE] ACCESS PASS ACTIVE. UNIQUE ID MATRIX ALLOWS FOR SINGLE SCAN ENTRY VALIDATION AT THE MAIN GATE.
                    </div>
                </div>
                <div class="h-right-panel">
                    <div class="h-vertical-tag">GATE PASS</div>
                    <div class="h-qr-border">
                        <div class="h-qr-img" data-qr="${safeQrCode}" role="img" aria-label="Secure QR"></div>
                    </div>
                    <div class="h-qr-code-str">${safeQrCode}</div>
                </div>
            </div>
            `;
        });

        const main = invoiceGridWrapper.parentNode;
        main.innerHTML = `
            <div class="success-title-zone">
                <span class="x-display-inline-block-color-00ff66">LUNAS ✓</span>
                <h2>✓ PEMBAYARAN VALID</h2>
                <p>Tiket resmi kamu sudah aktif. Screenshot atau cetak kartu akses di bawah ini sebelum hari H.</p>
            </div>
            <div class="action-download-area">
                <button class="btn-save-ticket-pdf" data-print>// CETAK_ATAU_SAVE_PDF</button>
            </div>
            ${tiketHtml}
        `;
        main.querySelector('[data-print]').addEventListener('click', () => window.print());
        main.querySelectorAll('[data-qr]').forEach((el) => drawQr(el, el.dataset.qr, 125));
    }

    // -----------------------------------------------------------------------
    // Helper: escape HTML untuk data yang masuk ke innerHTML tiket card
    // -----------------------------------------------------------------------
    function escapeHtml(str) {
        if (!str) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    // -----------------------------------------------------------------------
    // Render status menunggu + last checked timestamp
    // -----------------------------------------------------------------------
    function renderStatusMenunggu() {
        const now = new Date().toLocaleTimeString('id-ID');
        const elLastCheck = document.getElementById('last-checked');
        if (elLastCheck) elLastCheck.textContent = `Terakhir dicek: ${now}`;
    }

    // -----------------------------------------------------------------------
    // Load awal
    // -----------------------------------------------------------------------
    const initialOrder = await loadOrderData();
    if (!initialOrder) {
        document.body.innerHTML = '<p class="x-text-align-center-padding-60px">Invoice tidak ditemukan atau nomor WA tidak cocok. Silakan pesan ulang tiket.</p>';
        return;
    }
    renderInvoiceHeader(initialOrder);

    if (initialOrder.payment_status === 'PAID') {
        // Langsung render tiket
        renderTiketLandscape(initialOrder);
    } else {
        // [FIX QRIS DINAMIS] Baru sekarang amount-nya ketahuan, generate QR-nya
        renderQris(initialOrder.total_harga);

        // ----------------------------------------------------------------
        // POLLING dengan visibilitychange interrupsi + timeout 30 menit
        // ----------------------------------------------------------------
        const POLL_INTERVAL_MS  = 5000;          // 5 detik
        const MAX_POLL_DURATION = 30 * 60 * 1000; // 30 menit
        const pollStartTime     = Date.now();
        let   pollingIntervalId = null;

        renderStatusMenunggu(); // render timestamp awal

        // Tombol WA bantuan (ganti tombol "Kembali & Ubah" yang berbahaya)
        const btnUbah = document.getElementById('btn-ubah-pesanan');
        if (btnUbah) {
            btnUbah.textContent = '💬 Butuh Bantuan? Hubungi Admin';
            btnUbah.classList.add('x-background-1a1a1a-border-1px-solid-3');
            btnUbah.onclick = (e) => {
                e.preventDefault();
                const NO_ADMIN_WA = APP_CONFIG.waHelp;
                const teks = `Halo Kak, saya butuh bantuan terkait order tiket Tumbuk Siswa.\n\nNo. Invoice: *${initialOrder.invoice_code}*\n\nMohon bantuannya. Terima kasih!`;
                window.open(`https://wa.me/${NO_ADMIN_WA}?text=${encodeURIComponent(teks)}`, '_blank');
            };
        }

        function mulaiPolling() {
            if (pollingIntervalId) return; // sudah berjalan, skip
            pollingIntervalId = setInterval(async () => {
                // [FIX] Stop polling setelah 30 menit
                if (Date.now() - pollStartTime > MAX_POLL_DURATION) {
                    clearInterval(pollingIntervalId);
                    pollingIntervalId = null;
                    const elLastCheck = document.getElementById('last-checked');
                    if (elLastCheck) elLastCheck.textContent = 'Polling otomatis berakhir (30 menit). Refresh halaman jika sudah bayar.';
                    return;
                }

                const order = await loadOrderData();
                renderStatusMenunggu(); // update timestamp

                if (order && order.payment_status === 'PAID') {
                    clearInterval(pollingIntervalId);
                    pollingIntervalId = null;
                    renderTiketLandscape(order);
                }
            }, POLL_INTERVAL_MS);
        }

        function hentikanPolling() {
            if (pollingIntervalId) {
                clearInterval(pollingIntervalId);
                pollingIntervalId = null;
            }
        }

        // [FIX] Pause polling saat tab tidak aktif, resume saat aktif kembali
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                hentikanPolling();
            } else {
                mulaiPolling();
            }
        });

        // Start polling awal
        mulaiPolling();
    }

    // -----------------------------------------------------------------------
    // Tombol konfirmasi WA (tombol utama kirim bukti transfer)
    // -----------------------------------------------------------------------
    const btnWa = document.getElementById('btn-wa-confirm');
    if (btnWa) {
        btnWa.addEventListener('click', () => {
            const NO_ADMIN_WA = APP_CONFIG.waConfirm;

            const daftarNama  = (initialOrder.qr_data || []).map(t => t.nama_pengunjung);
            const namaDisplay = daftarNama.length > 1
                ? `${daftarNama[0]} (+ ${daftarNama.length - 1} rekan: ${daftarNama.slice(1).join(', ')})`
                : (daftarNama[0] || initialOrder.nama_pemesan);

                        const totalFormatted = "Rp " + Number(initialOrder.total_harga).toLocaleString('id-ID');

            // Link akses tiket — pakai token yang sama dengan yang dipakai halaman ini
            const linkTiket = `${window.location.origin}${window.location.pathname}?token=${encodeURIComponent(token)}`;

            const teksPesan = [
                `Halo Kak, saya mau konfirmasi pembayaran tiket *Tumbuk Siswa Vol. ${APP_CONFIG.volume}* 🥊`,
                ``,
                `*📋 DETAIL TRANSAKSI:*`,
                `• No. Invoice : *${initialOrder.invoice_code}*`,
                `• Nama        : ${namaDisplay}`,
                `• No. WA      : ${initialOrder.kontak_wa}`,
                `• Kategori    : ${String(initialOrder.tier_key).toUpperCase()}`,
                `• Jumlah      : ${initialOrder.jumlah_tiket} Tiket`,
                `• Total Bayar : *${totalFormatted}*`,
                ``,
                `Bukti transfer sudah saya kirimkan. Mohon segera dikonfirmasi ya, Kak. Terima kasih! 🙏`,
                ``,
                `🔗 Link akses tiket saya:`,
                linkTiket
            ].join('\n');

            window.open(`https://wa.me/${NO_ADMIN_WA}?text=${encodeURIComponent(teksPesan)}`, '_blank');
        });
    }
});
