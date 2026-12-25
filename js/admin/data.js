document.addEventListener("DOMContentLoaded", async () => {
    initLoginForm();
    const isLoggedIn = await initAuthGate();
    if (!isLoggedIn) return;
    await launchDashboardUtilities();
});

// ==========================================================================
// SKELETON
// ==========================================================================
function toggleSkeleton(show) {
    const loader = document.getElementById('skeletonLoader');
    const content = document.getElementById('realContent');
    if (!loader || !content) return;
    if (show) {
        loader.classList.remove('hidden');
        content.classList.add('hidden');
    } else {
        loader.classList.add('hidden');
        content.classList.remove('hidden');
    }
}

// ==========================================================================
// DATA FETCHING
// ==========================================================================
async function fetchOtsAvailabilityOnly() {
    try {
        const { data, error } = await sb.rpc('get_tier_availability');
        if (error) throw error;
        appState.pricing = data || [];
        renderOtsTierOptions();
        await fetchOtsStats();
    } catch (err) {
        console.error(err);
        showToast("Gagal memuat tarif Tiket OTS.", "danger");
    }
}

async function fetchOtsStats() {
    const penontonEl = document.getElementById('otsStatPenonton');
    const transaksiEl = document.getElementById('otsStatTransaksi');
    const cashEl = document.getElementById('otsStatCash');
    const qrisEl = document.getElementById('otsStatQris');
    const totalUangEl = document.getElementById('otsStatTotalUang');
    const recentListEl = document.getElementById('otsRecentList');
    if (!penontonEl) return;

    try {
        const { data, error } = await sb.rpc('get_ots_rekap_stats');
        if (error) throw error;

        const stats = data || {};
        penontonEl.textContent = `${Number(stats.total_penonton || 0)} Orang`;
        if (transaksiEl) transaksiEl.textContent = `${Number(stats.total_transaksi || 0)} Transaksi`;
        if (cashEl) cashEl.textContent = `Rp ${Number(stats.total_cash || 0).toLocaleString('id-ID')}`;
        if (qrisEl) qrisEl.textContent = `Rp ${Number(stats.total_qris || 0).toLocaleString('id-ID')}`;
        if (totalUangEl) totalUangEl.textContent = `Rp ${Number(stats.total_uang || 0).toLocaleString('id-ID')}`;

        if (recentListEl) {
            const recents = Array.isArray(stats.recent_orders) ? stats.recent_orders : [];
            if (recents.length === 0) {
                recentListEl.innerHTML = `<p class="x-font-size-12px-color-555-2">Belum ada transaksi OTS.</p>`;
            } else {
                recentListEl.innerHTML = '';
                recents.forEach(item => {
                    const isQris = String(item.metode || '').toUpperCase() === 'QRIS';
                    const badgeStyle = isQris
                        ? 'background:rgba(56,189,248,0.15); color:#38bdf8;'
                        : 'background:rgba(0,255,102,0.15); color:#00ff66;';
                    const row = document.createElement('div');
                    row.classList.add('x-display-flex-justify-content-space-b');
                    row.innerHTML = `
                        <div>
                            <div class="x-display-flex-align-items-center">
                                <code class="x-font-size-12px-color-ff003c">${escapeHtml(item.invoice_code)}</code>
                                <span style="font-size:10px; font-weight:700; padding:2px 6px; border-radius:4px; ${badgeStyle}">${isQris ? 'QRIS' : 'CASH'}</span>
                            </div>
                            <div class="x-font-size-11px-color-888">
                                ${Number(item.jumlah_tiket)} Org &bull; Rp ${Number(item.total_harga || 0).toLocaleString('id-ID')}
                            </div>
                        </div>
                        <button type="button" class="btn-action-icon btn-reprint-ots x-color-fff" title="Cetak Ulang Tiket">
                            <i class="fa-solid fa-print"></i>
                        </button>
                    `;
                    const reprintBtn = row.querySelector('.btn-reprint-ots');
                    if (reprintBtn) {
                        reprintBtn.addEventListener('click', () => {
                            openCyberpunkPrintWindow({
                                invoice_code: item.invoice_code,
                                nama_pemesan: 'PENONTON OTS',
                                tier_label: 'TIKET OTS',
                                total_harga: item.total_harga,
                                holders: item.tickets || []
                            });
                        });
                    }
                    recentListEl.appendChild(row);
                });
            }
        }
    } catch (err) {
        console.error('Gagal memuat rekap OTS:', err);
        if (recentListEl) {
            recentListEl.innerHTML = `<p class="x-font-size-12px-color-ff6b6b">Gagal memuat status OTS.</p>`;
        }
    }
}

async function fetchDataFromSupabase(silent = false) {
    if (!isOwnerRole()) {
        await fetchOtsAvailabilityOnly();
        return;
    }
    if (!silent) toggleSkeleton(true);
    try {
        const [fightersRes, matchesRes, ordersRes, pricingRes, logsRes, vouchersRes] = await Promise.all([
            sb.from('fighters').select('*').order('created_at', { ascending: false }),
            sb.from('matches').select(`
                id, title, weight_class, status, result, match_order,
                fighter_blue, fighter_red,
                blue:fighter_blue ( id, nama, gym, photo_url ),
                red:fighter_red  ( id, nama, gym, photo_url )
            `).order('match_order', { ascending: true }),
            sb.from('orders').select(`
                id, invoice_code, access_token, event_vol, nama_pemesan, kontak_wa, tier_key,
                jumlah_tiket, harga_satuan, subtotal_harga, diskon_nominal, voucher_code, total_harga,
                payment_status, created_at,
                ticket_holders ( id, nama_pengunjung, qr_code, checked_in, checked_in_at )
            `).order('created_at', { ascending: false }),
            sb.rpc('get_tier_availability'),
            sb.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(50),
            sb.from('vouchers').select('*').order('created_at', { ascending: false })
        ]);

        if (fightersRes.error) throw fightersRes.error;
        if (matchesRes.error) throw matchesRes.error;
        if (ordersRes.error) throw ordersRes.error;
        if (pricingRes.error) throw pricingRes.error;
        if (logsRes.error) throw logsRes.error;
        if (vouchersRes.error) throw vouchersRes.error;

        appState.fighters = fightersRes.data || [];
        appState.matches = matchesRes.data || [];
        appState.pesanan = ordersRes.data || [];
        appState.pricing = pricingRes.data || [];
        appState.vouchers = vouchersRes.data || [];
        appState.logs = (logsRes.data || []).map(l => ({
            teks: l.log_text,
            type: l.log_type,
            waktu: new Date(l.created_at).toLocaleString('id-ID')
        }));

        const vol5Orders = appState.pesanan.filter(o => (o.event_vol || 'vol5') === 'vol5');
        appState.total_hadir = vol5Orders.reduce((sum, o) => {
            return sum + (o.ticket_holders || []).filter(t => t.checked_in).length;
        }, 0);

        renderAllModules();
    } catch (err) {
        console.error(err);
        showToast("Gagal memuat data dari Supabase!", "danger");
    } finally {
        if (!silent) toggleSkeleton(false);
    }
}

// ==========================================================================
// REALTIME SYNC (KHUSUS OWNER)
// ==========================================================================
let realtimeDebounceTimer = null;
function triggerRealtimeRefresh() {
    if (!isOwnerRole()) return;
    clearTimeout(realtimeDebounceTimer);
    realtimeDebounceTimer = setTimeout(() => {
        fetchDataFromSupabase(true);
    }, 800);
}

function subscribeRealtimeAdmin() {
    if (!isOwnerRole()) return;
    sb.channel('admin-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, triggerRealtimeRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'ticket_holders' }, triggerRealtimeRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'matches' }, triggerRealtimeRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'fighters' }, triggerRealtimeRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'activity_logs' }, triggerRealtimeRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'pricing_tiers' }, triggerRealtimeRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'vouchers' }, triggerRealtimeRefresh)
        .subscribe();
}

// ==========================================================================
// TOAST & LOG
// ==========================================================================
function showToast(message, type = "success") {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast-item ${type}`;
    let icon = "fa-check-circle";
    if (type === "danger") icon = "fa-exclamation-triangle";
    if (type === "warning") icon = "fa-bell";
    toast.innerHTML = `<i class="fa-solid ${icon}"></i> <span>${escapeHtml(message)}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = "0";
        toast.style.transform = "translateX(50px)";
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}

async function logActivity(text) {
    if (!isOwnerRole()) return;
    try {
        const { error } = await sb.rpc('log_admin_activity', { p_action: text });
        if (error) throw error;
    } catch (e) {
        console.warn("Gagal mencatat log aktivitas:", e);
    }
}
