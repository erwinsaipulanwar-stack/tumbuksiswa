/**
 * ==========================================================================
 * TUMBUK SISWA VOL. 5 — ADMIN & GATE SCANNER ENGINE
 *  - Role isolation:
 *      * 'owner'/'admin' -> Akses penuh seluruh modul & 4 tier pricing
 *      * 'ticketing'     -> Hanya akses Gate Scanner (#section-verify) & Kasir Tiket OTS (#section-ots)
 *  - Dedicated OTS tier ('ots') dikontrol harga, kapasitas, & statusnya oleh Owner
 *  - Server-side HMAC QR generation & Atomic Gate Check-In
 *  - Manajemen Voucher Diskon (Owner only)
 * ==========================================================================
 */

let html5QrcodeScanner = null;
let isScanningActive = false;
let verifiedSessionCount = 0;
let currentStaffRole = null;
let lastOtsPrintPayload = null;

// Opsional: isi string QRIS statis Tumsis (diawali 000201...) sebagai backup offline jika Edge Function error
const FALLBACK_STATIC_QRIS = "00020101021126570011ID.DANA.WWW011893600915302440156402090244015640303UMI51440014ID.CO.QRIS.WWW0215ID10265173474270303UMI5204581353033605802ID5917Erwin berkah jaya6011Kab. Bekasi6105177116304BE03";

let appState = {
    pesanan: [],
    fighters: [],
    matches: [],
    logs: [],
    pricing: [],
    vouchers: [],
    total_hadir: 0
};

let globalTargetType = null;
let globalTargetId = null;

// ==========================================================================
// SECURITY HELPERS
// ==========================================================================
function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function safeImageUrl(url, fallback = 'https://via.placeholder.com/100') {
    if (!url || typeof url !== 'string') return fallback;
    const trimmed = url.trim();
    if (trimmed.startsWith('https://') || trimmed.startsWith('assets/')) {
        return escapeHtml(trimmed);
    }
    return fallback;
}

function isOwnerRole() {
    return currentStaffRole === 'owner' || currentStaffRole === 'admin';
}

// ==========================================================================
// KONVERTER QRIS STATIS -> QRIS DINAMIS (EMVCo TLV + CRC-16)
// ==========================================================================
function computeCrc16Ccitt(str) {
    let crc = 0xFFFF;
    for (let i = 0; i < str.length; i++) {
        crc ^= str.charCodeAt(i) << 8;
        for (let j = 0; j < 8; j++) {
            crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
            crc &= 0xFFFF;
        }
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
}

function buildDynamicQrisString(staticQris, amount) {
    const clean = String(staticQris || '').trim();
    if (!clean.startsWith('000201')) return '';

    const amountStr = String(Math.round(Number(amount) || 0));
    let idx = 0;
    const tlvs = [];

    while (idx + 4 <= clean.length) {
        const tag = clean.slice(idx, idx + 2);
        const len = parseInt(clean.slice(idx + 2, idx + 4), 10);
        if (isNaN(len) || idx + 4 + len > clean.length) break;
        const val = clean.slice(idx + 4, idx + 4 + len);
        idx += 4 + len;

        if (tag === '63' || tag === '54') continue;
        if (tag === '01') {
            tlvs.push({ tag: '01', val: '12' });
        } else {
            tlvs.push({ tag, val });
        }
        if (tag === '53' && Number(amountStr) > 0) {
            tlvs.push({ tag: '54', val: amountStr });
        }
    }

    const body = tlvs
        .map(t => `${t.tag}${String(t.val.length).padStart(2, '0')}${t.val}`)
        .join('') + '6304';

    return body + computeCrc16Ccitt(body);
}

// ==========================================================================
// AUTH & ROLE ISOLATION
// ==========================================================================
async function initAuthGate() {
    const { data: { session } } = await sb.auth.getSession();
    const loginScreen = document.getElementById('loginScreen');
    const dashboardLayout = document.querySelector('.admin-layout');

    if (!session) {
        if (loginScreen) loginScreen.style.display = 'flex';
        if (dashboardLayout) dashboardLayout.style.display = 'none';
        return false;
    }

    const { data: role, error } = await sb.rpc('get_my_staff_role');
    if (error || !role || !['owner', 'admin', 'ticketing'].includes(role)) {
        await sb.auth.signOut();
        if (loginScreen) loginScreen.style.display = 'flex';
        if (dashboardLayout) dashboardLayout.style.display = 'none';
        showToast("Akses ditolak: akun tidak terdaftar di staff_roles.", "danger");
        return false;
    }

    currentStaffRole = role;
    if (loginScreen) loginScreen.style.display = 'none';
    if (dashboardLayout) dashboardLayout.style.display = '';
    return true;
}

async function handleLogin(email, password) {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
        showToast("Login gagal: " + error.message, "danger");
        return false;
    }

    const { data: role, error: roleErr } = await sb.rpc('get_my_staff_role');
    if (roleErr || !role || !['owner', 'admin', 'ticketing'].includes(role)) {
        await sb.auth.signOut();
        showToast("Akses ditolak: akun ini bukan staff terdaftar.", "danger");
        return false;
    }

    currentStaffRole = role;
    showToast(`Login berhasil (${role.toUpperCase()})!`, "success");
    return true;
}

async function handleLogout() {
    stopKameraScanner();
    await sb.auth.signOut();
    window.location.reload();
}

function applyRoleUIRestrictions() {
    const userNameEl = document.getElementById('topbarUserName');
    const userRoleEl = document.getElementById('topbarUserRole');
    const notifWrapper = document.getElementById('topbarNotifWrapper');

    if (isOwnerRole()) {
        if (userNameEl) userNameEl.innerText = 'CEO-TUMSIS';
        if (userRoleEl) userRoleEl.innerText = 'OWNER ACCESS';
        if (notifWrapper) notifWrapper.style.display = '';
        document.querySelectorAll('[data-owner-only="true"]').forEach(el => {
            el.style.display = '';
        });
        return;
    }

    // MODE KHUSUS PETUGAS TICKETING (GATE SCANNER + TIKET OTS)
    if (userNameEl) userNameEl.innerText = 'GATE-STAFF';
    if (userRoleEl) userRoleEl.innerText = 'TICKETING & OTS';
    if (notifWrapper) notifWrapper.style.display = 'none';

    document.querySelectorAll('[data-owner-only="true"]').forEach(el => {
        el.style.display = 'none';
    });

    ['dashboard', 'fighters', 'matches', 'tickets', 'pricing', 'vouchers'].forEach(secName => {
        const secEl = document.getElementById(`section-${secName}`);
        if (secEl) {
            secEl.classList.remove('active');
            secEl.style.display = 'none';
        }
    });

    // Default aktif ke Gate Scanner (#section-verify)
    document.querySelectorAll('.menu-item').forEach(m => m.classList.remove('active'));
    const verifyMenu = document.querySelector('.menu-item[data-section="verify"]');
    if (verifyMenu) verifyMenu.classList.add('active');

    const verifySection = document.getElementById('section-verify');
    if (verifySection) verifySection.classList.add('active');

    const pageTitle = document.getElementById('pageTitle');
    if (pageTitle) pageTitle.innerText = 'Verify & Print';

    jalankanKameraScanner();
}

function initLoginForm() {
    const loginForm = document.getElementById('loginForm');
    if (!loginForm) return;
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('loginEmail').value.trim();
        const password = document.getElementById('loginPassword').value;
        const btn = loginForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        btn.innerText = "Memproses...";
        const success = await handleLogin(email, password);
        if (success) {
            document.getElementById('loginScreen').style.display = 'none';
            document.querySelector('.admin-layout').style.display = '';
            await launchDashboardUtilities();
        } else {
            btn.disabled = false;
            btn.innerHTML = '<span>ESTABLISH CONNECTION</span><i class="fa-solid fa-terminal"></i>';
        }
    });
}

// ==========================================================================
// LAUNCHER
// ==========================================================================
async function launchDashboardUtilities() {
    initNavigation();
    initDropdowns();
    initScannerUIHandlers();
    initOtsForm();

    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) logoutBtn.addEventListener('click', handleLogout);

    applyRoleUIRestrictions();

    if (isOwnerRole()) {
        initSearchEngines();
        initModalSystem();
        initFormHandlers();
        await fetchDataFromSupabase();
        subscribeRealtimeAdmin();
    } else {
        await fetchOtsAvailabilityOnly();
    }
}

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
                recentListEl.innerHTML = `<p style="font-size:12px; color:#555; margin:0;">Belum ada transaksi OTS.</p>`;
            } else {
                recentListEl.innerHTML = '';
                recents.forEach(item => {
                    const isQris = String(item.metode || '').toUpperCase() === 'QRIS';
                    const badgeStyle = isQris
                        ? 'background:rgba(56,189,248,0.15); color:#38bdf8;'
                        : 'background:rgba(0,255,102,0.15); color:#00ff66;';
                    const row = document.createElement('div');
                    row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:10px 12px; border-radius:8px; background:rgba(0,0,0,0.25); border:1px solid rgba(255,255,255,0.05); gap:8px;';
                    row.innerHTML = `
                        <div>
                            <div style="display:flex; align-items:center; gap:6px;">
                                <code style="font-size:12px; color:#ff003c;">${escapeHtml(item.invoice_code)}</code>
                                <span style="font-size:10px; font-weight:700; padding:2px 6px; border-radius:4px; ${badgeStyle}">${isQris ? 'QRIS' : 'CASH'}</span>
                            </div>
                            <div style="font-size:11px; color:#888; margin-top:3px;">
                                ${Number(item.jumlah_tiket)} Org &bull; Rp ${Number(item.total_harga || 0).toLocaleString('id-ID')}
                            </div>
                        </div>
                        <button type="button" class="btn-action-icon btn-reprint-ots" title="Cetak Ulang Tiket" style="color:#fff;">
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
            recentListEl.innerHTML = `<p style="font-size:12px; color:#ff6b6b; margin:0;">Gagal memuat status OTS.</p>`;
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
            badge.style.display = 'flex';
            badge.innerText = waiting.length > 9 ? '9+' : waiting.length;
        } else {
            badge.style.display = 'none';
        }
    }

    if (waiting.length === 0) {
        container.innerHTML = `<p style="font-size:12px; color:#555; padding:12px 16px;">Tidak ada pesanan Vol. 5 yang menunggu konfirmasi.</p>`;
        return;
    }

    container.innerHTML = "";
    waiting.slice(0, 8).forEach(o => {
        const item = document.createElement('div');
        item.className = "notif-item";
        item.style.cssText = "padding:10px 16px; border-bottom:1px solid rgba(255,255,255,0.05); cursor:pointer; transition:background 0.2s;";
        item.onmouseenter = () => item.style.background = "rgba(255,0,60,0.06)";
        item.onmouseleave = () => item.style.background = "transparent";
        item.innerHTML = `
            <div style="font-size:13px; font-weight:600; color:#fff;">${escapeHtml(o.nama_pemesan)}</div>
            <div style="font-size:11px; color:#666; margin-top:2px;">
                <code style="color:#ff003c;">${escapeHtml(o.invoice_code)}</code> &bull; ${o.jumlah_tiket} tiket &bull; Rp ${Number(o.total_harga || 0).toLocaleString('id-ID')}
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
        more.style.cssText = "padding:10px 16px; font-size:11px; color:#666; text-align:center;";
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
                <span class="badge ${badgeClass}" style="margin-top:6px;">${escapeHtml(m.status || 'PENDING')}</span>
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
                <button class="btn-action-icon edit-trigger" onclick="openEditFighter('${escapeHtml(f.id)}')"><i class="fa-solid fa-pen-to-square"></i></button>
                <button class="btn-action-icon delete-trigger" onclick="triggerDeleteConfirm('fighter', '${escapeHtml(f.id)}')"><i class="fa-solid fa-trash-can"></i></button>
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
                <button class="btn-action-icon edit-trigger" onclick="openEditMatch('${escapeHtml(m.id)}')"><i class="fa-solid fa-pen-to-square"></i></button>
                <button class="btn-action-icon delete-trigger" onclick="triggerDeleteConfirm('match', '${escapeHtml(m.id)}')"><i class="fa-solid fa-trash-can"></i></button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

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
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:24px; color:#555;">Tidak ada data ditemukan.</td></tr>`;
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
            ? `<a href="${buildWaTicketLink(o)}" target="_blank" class="btn-action-icon" title="Kirim Link E-Ticket ke WA" style="color:#25D366;"><i class="fa-brands fa-whatsapp"></i></a>`
            : '';

        const waColumnHtml = hasValidWa
            ? `<a href="https://wa.me/${encodeURIComponent(o.kontak_wa)}" target="_blank" class="text-info" style="text-decoration:none;"><i class="fa-brands fa-whatsapp"></i> +${escapeHtml(o.kontak_wa)}</a>`
            : `<span style="color:#666;">OTS Gate</span>`;

        const voucherInfo = o.voucher_code
            ? `<div style="font-size:10px; color:var(--warning); margin-top:3px;"><i class="fa-solid fa-tag"></i> ${escapeHtml(o.voucher_code)} (-Rp ${Number(o.diskon_nominal || 0).toLocaleString('id-ID')})</div>`
            : '';

        const trMain = document.createElement('tr');
        trMain.className = "order-main-row";
        trMain.innerHTML = `
            <td>
                <button class="btn-expand-row" data-order-id="${escapeHtml(o.id)}" title="Lihat tiket holder" style="background:none;border:none;cursor:pointer;color:#666;font-size:14px;padding:4px 8px;border-radius:4px;transition:color 0.2s;">
                    <i class="fa-solid fa-chevron-right"></i>
                </button>
            </td>
            <td><code>${escapeHtml(o.invoice_code)}</code></td>
            <td><strong>${escapeHtml(o.nama_pemesan)}</strong> <small class="text-muted">(${o.jumlah_tiket} Tiket)</small>${voucherInfo}</td>
            <td>${waColumnHtml}</td>
            <td><span class="badge badge-info">${escapeHtml(String(o.tier_key).toUpperCase())}</span></td>
            <td>${statusBadge}</td>
            <td>
                <button class="btn-action-icon" title="Edit / Konfirmasi Bayar" style="color:var(--success);" data-order-id="${escapeHtml(o.id)}" data-nama="${escapeHtml(o.nama_pemesan)}" data-wa="${escapeHtml(o.kontak_wa)}" onclick="openEditOrder(this.dataset.orderId, this.dataset.nama, this.dataset.wa)"><i class="fa-solid fa-user-pen"></i></button>
                ${sendWaBtn}
                <button class="btn-action-icon" title="Print E-Ticket" style="color:#fff;" onclick="printTicketCyberpunk('${escapeHtml(o.id)}')"><i class="fa-solid fa-print"></i></button>
            </td>
        `;
        tbody.appendChild(trMain);

        const trExpand = document.createElement('tr');
        trExpand.className = "order-expand-row";
        trExpand.id = `expand-${o.id}`;
        trExpand.style.display = "none";

        let holdersHtml = "";
        if (holders.length === 0) {
            holdersHtml = `<td colspan="7" style="padding:12px 24px; color:#555; font-size:12px; font-style:italic;">Belum ada tiket holder terdaftar.</td>`;
        } else {
            const listItems = holders.map((t, idx) => {
                const checkinBadge = t.checked_in
                    ? `<span style="color:#00ff66; font-size:11px; font-weight:700;">✓ MASUK ${t.checked_in_at ? new Date(t.checked_in_at).toLocaleTimeString('id-ID') : ''}</span>`
                    : `<span style="color:#666; font-size:11px;">Belum Check-In</span>`;
                return `
                    <div style="display:flex; align-items:center; gap:12px; padding:8px 0; border-bottom:1px solid rgba(255,255,255,0.04);">
                        <span style="font-size:11px; color:#444; width:20px; text-align:center;">${idx + 1}</span>
                        <code style="font-size:11px; color:#888; flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(t.qr_code || 'MENUNGGU PEMBAYARAN')}</code>
                        <span style="font-size:13px; color:#ccc; flex:1.5;">${escapeHtml(t.nama_pengunjung)}</span>
                        ${checkinBadge}
                    </div>
                `;
            }).join('');
            holdersHtml = `
                <td colspan="7" style="padding:12px 24px 16px; background:rgba(0,0,0,0.2);">
                    <div style="font-size:10px; color:#555; font-weight:700; letter-spacing:1px; text-transform:uppercase; margin-bottom:8px;">// TIKET HOLDER LIST</div>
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
            if (expandRow.style.display === "none") {
                expandRow.style.display = "";
                icon.className = "fa-solid fa-chevron-down";
                btn.style.color = "#ff003c";
            } else {
                expandRow.style.display = "none";
                icon.className = "fa-solid fa-chevron-right";
                btn.style.color = "#666";
            }
        });
    });
}

// ==========================================================================
// RENDER: PRICING CARDS (4 TIER: PRESALE 1, PRESALE 2, GENERAL, & TIKET OTS)
// ==========================================================================
function renderPricingCards() {
    const container = document.getElementById('pricingTierContainer');
    if (!container) return;
    container.innerHTML = "";

    const orderMap = { tribun: 1, ringside: 2, vvip: 3, ots: 4 };
    const sortedTiers = [...appState.pricing].sort(
        (a, b) => (orderMap[a.tier_key] || 99) - (orderMap[b.tier_key] || 99)
    );

    sortedTiers.forEach(tier => {
        const isActive = Boolean(tier.is_active);
        const isOts = tier.tier_key === 'ots';
        const statusPill = isActive
            ? `<span class="badge badge-success" style="margin-bottom:8px; display:inline-block;">PENJUALAN DIBUKA</span>`
            : `<span class="badge badge-danger" style="margin-bottom:8px; display:inline-block;">TERKUNCI / DITUTUP</span>`;
        const channelNote = isOts
            ? `<span class="badge badge-warning" style="margin-bottom:8px; margin-left:6px; display:inline-block;">KHUSUS KASIR GATE</span>`
            : '';

        const card = document.createElement('div');
        card.className = `tier-card ${tier.tier_key === 'vvip' || isOts ? 'VIP' : ''}`;
        card.innerHTML = `
            <div>${statusPill}${channelNote}</div>
            <div class="tier-name">${escapeHtml(tier.nama_tampil).toUpperCase()}</div>
            <div class="tier-price">Rp ${Number(tier.harga).toLocaleString('id-ID')}</div>
            <ul class="tier-meta-list">
                <li>Sisa Kuota Terbuka <span>${tier.sisa_kuota} / ${tier.kapasitas} Kursi</span></li>
            </ul>
            <form class="modern-form pricing-edit-form" data-tier="${escapeHtml(tier.tier_key)}">
                <div class="form-group">
                    <label for="namaInput-${escapeHtml(tier.tier_key)}">Nama Gelombang / Tier</label>
                    <input type="text" id="namaInput-${escapeHtml(tier.tier_key)}" value="${escapeHtml(tier.nama_tampil)}" required>
                </div>
                <div class="form-group">
                    <label for="hargaInput-${escapeHtml(tier.tier_key)}">Harga Tiket (Rp)</label>
                    <input type="number" id="hargaInput-${escapeHtml(tier.tier_key)}" min="0" step="1000" value="${tier.harga}" required>
                </div>
                <div class="form-group">
                    <label for="kapInput-${escapeHtml(tier.tier_key)}">Total Kapasitas Kursi</label>
                    <input type="number" id="kapInput-${escapeHtml(tier.tier_key)}" min="1" step="1" value="${tier.kapasitas}" required>
                </div>
                <div class="form-group" style="display:flex; align-items:center; justify-content:space-between; background:rgba(255,255,255,0.03); padding:10px 12px; border-radius:8px; border:1px solid var(--border-color);">
                    <label for="activeInput-${escapeHtml(tier.tier_key)}" style="margin:0; cursor:pointer;">Buka Penjualan Tier Ini</label>
                    <input type="checkbox" id="activeInput-${escapeHtml(tier.tier_key)}" ${isActive ? 'checked' : ''} style="width:18px; height:18px; accent-color:#CD0100; cursor:pointer;">
                </div>
                <button type="submit" class="btn btn-primary btn-full">
                    <i class="fa-solid fa-floppy-disk"></i> Simpan ${escapeHtml(tier.nama_tampil).toUpperCase()}
                </button>
            </form>
        `;
        container.appendChild(card);
    });

    container.querySelectorAll('.pricing-edit-form').forEach(form => {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const tierKey = form.getAttribute('data-tier');
            const hargaBaru = parseInt(document.getElementById(`hargaInput-${tierKey}`).value) || 0;
            const namaBaru = document.getElementById(`namaInput-${tierKey}`).value.trim();
            const kapBaru = parseInt(document.getElementById(`kapInput-${tierKey}`).value) || 1;
            const activeBaru = document.getElementById(`activeInput-${tierKey}`).checked;

            toggleSkeleton(true);
            const { error } = await sb.from('pricing_tiers')
                .update({
                    nama_tampil: namaBaru,
                    harga: hargaBaru,
                    kapasitas: kapBaru,
                    is_active: activeBaru,
                    updated_at: new Date().toISOString()
                })
                .eq('tier_key', tierKey);

            if (error) {
                showToast(`Gagal update tier: ${error.message}`, "danger");
            } else {
                showToast(`Tier ${namaBaru.toUpperCase()} (${activeBaru ? 'AKTIF' : 'DITUTUP'}) berhasil disimpan!`, "success");
                await logActivity(`Update pricing tier ${tierKey}: ${namaBaru}, Rp ${hargaBaru}, kuota ${kapBaru}, aktif=${activeBaru}`);
                await fetchDataFromSupabase();
            }
            toggleSkeleton(false);
        });
    });
}

// ==========================================================================
// RENDER: VOUCHER DISKON (KHUSUS OWNER)
// ==========================================================================
function toLocalDatetimeInput(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function syncVoucherTypeUI() {
    const typeEl = document.getElementById('voucherType');
    const maxGroup = document.getElementById('voucherMaxDiscountGroup');
    const valEl = document.getElementById('voucherValue');
    if (!typeEl || !maxGroup || !valEl) return;

    const isPercent = typeEl.value === 'PERCENT';
    maxGroup.style.display = isPercent ? 'flex' : 'none';
    valEl.max = isPercent ? '100' : '';
    if (!isPercent) {
        const maxEl = document.getElementById('voucherMaxDiscount');
        if (maxEl) maxEl.value = '';
    }
}

function renderVouchersTable(filterQuery = '') {
    const tbody = document.querySelector('#voucherTable tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const q = filterQuery.trim().toLowerCase();
    const filtered = (appState.vouchers || []).filter(v =>
        String(v.kode || '').toLowerCase().includes(q)
    );

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:24px; color:#555;">Belum ada voucher diskon.</td></tr>`;
        return;
    }

    filtered.forEach(v => {
        const isExpired = v.berlaku_sampai && new Date(v.berlaku_sampai) < new Date();
        const isFull = Number(v.terpakai) >= Number(v.kuota);

        let statusBadge = `<span class="badge badge-success">AKTIF</span>`;
        if (!v.is_active) statusBadge = `<span class="badge badge-danger">NONAKTIF</span>`;
        else if (isExpired) statusBadge = `<span class="badge badge-warning">EXPIRED</span>`;
        else if (isFull) statusBadge = `<span class="badge badge-warning">HABIS</span>`;

        const potonganText = v.tipe_diskon === 'PERCENT'
            ? `${Number(v.nilai_diskon)}%${v.max_diskon ? ` (maks Rp ${Number(v.max_diskon).toLocaleString('id-ID')})` : ''}`
            : `Rp ${Number(v.nilai_diskon).toLocaleString('id-ID')}`;

        const syaratList = [];
        if (Number(v.min_pembelian) > 0) {
            syaratList.push(`Min. Rp ${Number(v.min_pembelian).toLocaleString('id-ID')}`);
        }
        if (v.tier_khusus) {
            const tierObj = (appState.pricing || []).find(t => t.tier_key === v.tier_khusus);
            syaratList.push(tierObj ? tierObj.nama_tampil : String(v.tier_khusus).toUpperCase());
        }
        const syaratText = syaratList.length > 0 ? syaratList.join(' • ') : 'Semua order publik';
        const expText = v.berlaku_sampai ? new Date(v.berlaku_sampai).toLocaleString('id-ID') : 'Tanpa batas';

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><code>${escapeHtml(v.kode)}</code></td>
            <td><strong>${escapeHtml(potonganText)}</strong></td>
            <td>${escapeHtml(syaratText)}</td>
            <td>${Number(v.terpakai)} / ${Number(v.kuota)}</td>
            <td>${escapeHtml(expText)}</td>
            <td>${statusBadge}</td>
            <td>
                <button class="btn-action-icon edit-trigger" onclick="openEditVoucher('${escapeHtml(v.id)}')"><i class="fa-solid fa-pen-to-square"></i></button>
                <button class="btn-action-icon delete-trigger" onclick="triggerDeleteConfirm('voucher', '${escapeHtml(v.id)}')"><i class="fa-solid fa-trash-can"></i></button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

// ==========================================================================
// TIKET OTS (KHUSUS KATEGORI BARU 'ots' — AKSES OWNER & TICKETING)
// ==========================================================================
function renderOtsTierOptions() {
    const select = document.getElementById('otsTierSelect');
    const alertBox = document.getElementById('otsStatusAlert');
    const btnSubmit = document.getElementById('btnSubmitOts');
    const totalText = document.getElementById('otsTotalText');
    const jumlahInput = document.getElementById('otsJumlahInput');
    if (!select) return;

    const otsTier = (appState.pricing || []).find(t => t.tier_key === 'ots');
    select.innerHTML = '';

    if (!otsTier) {
        select.innerHTML = '<option value="">Kategori OTS belum tersedia di database</option>';
        if (btnSubmit) btnSubmit.disabled = true;
        return;
    }

    const opt = document.createElement('option');
    opt.value = 'ots';
    opt.textContent = `${otsTier.nama_tampil} — Rp ${Number(otsTier.harga).toLocaleString('id-ID')} (Sisa ${otsTier.sisa_kuota} / ${otsTier.kapasitas})`;
    select.appendChild(opt);
    select.value = 'ots';

    const jml = parseInt(jumlahInput?.value) || 1;
    if (totalText) {
        totalText.textContent = `Rp ${(Number(otsTier.harga) * jml).toLocaleString('id-ID')}`;
    }

    if (!otsTier.is_active) {
        if (alertBox) {
            alertBox.style.display = 'block';
            alertBox.textContent = '⚠️ Penjualan Tiket OTS sedang DITUTUP. Minta Owner mengaktifkannya di menu Ticket Pricing.';
        }
        if (btnSubmit) btnSubmit.disabled = true;
    } else if (Number(otsTier.sisa_kuota) <= 0) {
        if (alertBox) {
            alertBox.style.display = 'block';
            alertBox.textContent = '⚠️ Kuota Tiket OTS sudah HABIS.';
        }
        if (btnSubmit) btnSubmit.disabled = true;
    } else {
        if (alertBox) alertBox.style.display = 'none';
        if (btnSubmit) btnSubmit.disabled = false;
    }
}

function initOtsForm() {
    const btnRefreshOtsStats = document.getElementById('btnRefreshOtsStats');
    if (btnRefreshOtsStats) {
        btnRefreshOtsStats.addEventListener('click', () => fetchOtsStats());
    }
    const btnToggleOtsVisibility = document.getElementById('btnToggleOtsVisibility');
    const otsStatsBody = document.getElementById('otsStatsBody');
    const otsStatsHiddenNote = document.getElementById('otsStatsHiddenNote');

    function applyOtsVisibility(isHidden) {
        if (!otsStatsBody || !btnToggleOtsVisibility) return;
        otsStatsBody.style.display = isHidden ? 'none' : 'block';
        if (otsStatsHiddenNote) otsStatsHiddenNote.style.display = isHidden ? 'block' : 'none';
        btnToggleOtsVisibility.innerHTML = isHidden
            ? '<i class="fa-solid fa-eye-slash"></i>'
            : '<i class="fa-solid fa-eye"></i>';
        btnToggleOtsVisibility.title = isHidden ? 'Tampilkan Status OTS' : 'Sembunyikan Status OTS';
    }

    if (btnToggleOtsVisibility && otsStatsBody) {
        let isOtsHidden = localStorage.getItem('tumsis_ots_stats_hidden') === 'true';
        applyOtsVisibility(isOtsHidden);

        btnToggleOtsVisibility.addEventListener('click', () => {
            isOtsHidden = !isOtsHidden;
            localStorage.setItem('tumsis_ots_stats_hidden', String(isOtsHidden));
            applyOtsVisibility(isOtsHidden);
        });
    }
    const otsForm = document.getElementById('otsForm');
    const btnSubmitOts = document.getElementById('btnSubmitOts');
    const otsResultBox = document.getElementById('otsResultBox');
    const otsResultInv = document.getElementById('otsResultInvoice');
    const btnPrintOts = document.getElementById('btnPrintOts');
    const otsJumlahInput = document.getElementById('otsJumlahInput');
    const otsTierSelect = document.getElementById('otsTierSelect');
    const otsTotalText = document.getElementById('otsTotalText');
    const otsQrisBox = document.getElementById('otsQrisBox');
    const otsQrisCanvas = document.getElementById('otsQrisCanvas');
    const otsQrisImage = document.getElementById('otsQrisImage');
    const otsQrisLoader = document.getElementById('otsQrisLoader');
    const otsQrisNominal = document.getElementById('otsQrisNominal');

    if (!otsForm) return;

    function hitungTotalOts() {
        const otsTier = (appState.pricing || []).find(t => t.tier_key === 'ots');
        const hargaSatuan = otsTier ? Number(otsTier.harga) : 0;
        const jumlah = parseInt(otsJumlahInput.value) || 0;
        const total = (hargaSatuan > 0 && jumlah > 0) ? hargaSatuan * jumlah : 0;
        if (otsTotalText) otsTotalText.textContent = `Rp ${total.toLocaleString('id-ID')}`;
        return total;
    }

    function renderQrCanvas(qrisPayload) {
        if (!otsQrisCanvas || typeof QRCode === 'undefined') return false;
        otsQrisCanvas.innerHTML = '';
        new QRCode(otsQrisCanvas, {
            text: qrisPayload,
            width: 180,
            height: 180,
            colorDark: '#000000',
            colorLight: '#ffffff',
            correctLevel: QRCode.CorrectLevel.M
        });
        otsQrisCanvas.style.display = 'block';
        otsQrisImage.style.display = 'none';
        otsQrisLoader.style.display = 'none';
        return true;
    }

    async function renderOtsQris() {
        const metode = document.querySelector('input[name="otsMetode"]:checked')?.value;
        const total = hitungTotalOts();

        if (metode !== 'QRIS' || total <= 0) {
            otsQrisBox.style.display = 'none';
            return;
        }

        otsQrisBox.style.display = 'block';
        if (otsQrisCanvas) {
            otsQrisCanvas.innerHTML = '';
            otsQrisCanvas.style.display = 'none';
        }
        otsQrisImage.style.display = 'none';
        otsQrisLoader.style.display = 'block';
        otsQrisLoader.textContent = 'Memuat QRIS...';
        otsQrisNominal.textContent = `Rp ${total.toLocaleString('id-ID')}`;

        try {
            const { data, error } = await sb.functions.invoke('generate-qris', {
                body: { amount: total }
            });

            if (error) {
                throw new Error(error.message || 'Edge function generate-qris gagal dipanggil');
            }

            if (data?.qris_string) {
                renderQrCanvas(data.qris_string);
                return;
            }

            if (data?.qris_base64) {
                const rawSrc = data.qris_base64.startsWith('data:')
                    ? data.qris_base64
                    : `data:image/png;base64,${data.qris_base64}`;
                otsQrisImage.src = rawSrc;
                otsQrisImage.style.display = 'block';
                otsQrisLoader.style.display = 'none';
                return;
            }

            throw new Error(data?.message || 'Response QRIS kosong');
        } catch (err) {
            console.error('QRIS OTS Edge Function error:', err);

            if (FALLBACK_STATIC_QRIS) {
                const dynamicStr = buildDynamicQrisString(FALLBACK_STATIC_QRIS, total);
                if (dynamicStr && renderQrCanvas(dynamicStr)) return;
            }

            otsQrisLoader.textContent = `Gagal memuat QRIS (${err.message}). Gunakan QRIS kasir atau Cash.`;
        }
    }

    otsTierSelect.addEventListener('change', renderOtsQris);
    otsJumlahInput.addEventListener('input', renderOtsQris);
    document.querySelectorAll('input[name="otsMetode"]').forEach(radio => {
        radio.addEventListener('change', renderOtsQris);
    });

    otsForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        const jumlah = parseInt(document.getElementById('otsJumlahInput').value) || 0;
        const metode = document.querySelector('input[name="otsMetode"]:checked')?.value;

        if (jumlah < 1 || jumlah > 20) {
            showToast('Jumlah orang harus 1 sampai 20!', 'danger');
            return;
        }
        if (!metode) {
            showToast('Pilih metode bayar dulu!', 'danger');
            return;
        }

        btnSubmitOts.disabled = true;
        btnSubmitOts.innerText = 'Memproses...';

        try {
            const { data, error } = await sb.rpc('checkout_order_ots', {
                p_tier_key: 'ots',
                p_jumlah_tiket: jumlah,
                p_metode_pembayaran: metode
            });
            if (error) throw error;

            const result = Array.isArray(data) ? data[0] : data;
            lastOtsPrintPayload = {
                invoice_code: result.invoice_code,
                nama_pemesan: 'PENONTON OTS',
                tier_label: result.tier_nama || 'TIKET OTS',
                total_harga: result.total_harga,
                holders: result.tickets || []
            };

            otsResultInv.textContent = result.invoice_code;
            otsResultBox.style.display = 'block';

            if (btnPrintOts) {
                btnPrintOts.onclick = () => openCyberpunkPrintWindow(lastOtsPrintPayload);
            }

            showToast('Tiket OTS berhasil disimpan!', 'success');
            await fetchDataFromSupabase(true);

            otsJumlahInput.value = '1';
            document.querySelector('input[name="otsMetode"][value="CASH"]').checked = true;
            otsQrisBox.style.display = 'none';
            hitungTotalOts();
        } catch (err) {
            console.error(err);
            showToast(`Gagal: ${err.message}`, 'danger');
        } finally {
            btnSubmitOts.disabled = false;
            btnSubmitOts.innerHTML = '<i class="fa-solid fa-check"></i> Catat & Simpan Tiket OTS';
            renderOtsTierOptions();
        }
    });
}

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
        <div class="h-ticket-card" style="page-break-after: always;">
            <div class="h-hud-corner h-tl"></div>
            <div class="h-hud-corner h-tr"></div>
            <div class="h-hud-corner h-bl"></div>
            <div class="h-hud-corner h-br"></div>
            <div class="h-left-panel">
                <div class="h-brand-row">
                    <div class="h-logo-txt">TUMBUK<span style="color:#CD0100;">SISWA</span></div>
                    <div class="h-event-tag">VOL. 5 / 2026</div>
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
                        <div class="h-main-val" style="font-family:'Share Tech Mono',monospace; color:#888; font-size:14px;">${safeInvoice}</div>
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
        <style>
            * { margin:0; padding:0; box-sizing:border-box; }
            body { background:#030303; color:#fff; font-family:'Share Tech Mono',monospace; padding:24px; }
            .print-header { text-align:center; margin-bottom:28px; }
            .print-header h2 { font-family:'Orbitron',sans-serif; font-size:20px; color:#00ff66; letter-spacing:1px; }
            .print-header p  { font-size:12px; color:#666; margin-top:6px; }
            .print-btn { display:block; margin: 0 auto 28px; background:#CD0100; color:#fff; border:none; font-family:'Orbitron',sans-serif; font-size:11px; font-weight:900; padding:12px 28px; cursor:pointer; letter-spacing:2px; border-radius:6px; }
            .h-ticket-card {
                width:100%; max-width:700px; height:310px; margin:0 auto 28px;
                background:#0a0a0a; border:2px solid #1c1c1c; position:relative;
                display:flex; overflow:hidden; box-shadow:0 10px 30px rgba(0,0,0,0.5);
            }
            .h-hud-corner { position:absolute; width:12px; height:12px; border-color:#CD0100; border-style:solid; z-index:5; }
            .h-tl { top:12px; left:12px;   border-width:3px 0 0 3px; }
            .h-tr { top:12px; right:12px;  border-width:3px 3px 0 0; }
            .h-bl { bottom:12px; left:12px;  border-width:0 0 3px 3px; }
            .h-br { bottom:12px; right:12px; border-width:0 3px 3px 0; }
            .h-left-panel  { flex:1; padding:25px 30px; display:flex; flex-direction:column; justify-content:space-between; border-right:2px dashed #1f1f1f; }
            .h-brand-row   { display:flex; justify-content:space-between; align-items:center; }
            .h-logo-txt    { font-family:'Orbitron',sans-serif; font-size:22px; font-weight:900; letter-spacing:-1.5px; }
            .h-event-tag   { font-family:'Share Tech Mono',monospace; font-size:11px; color:#ff002a; letter-spacing:2px; font-weight:bold; }
            .h-flex-row    { display:flex; gap:15px; }
            .h-info-box    { background:#111; border:1px solid #1f1f1f; padding:10px 14px; flex:1; position:relative; margin-top:10px; }
            .h-info-box::after { content:''; position:absolute; top:0; left:0; width:3px; height:100%; background:#CD0100; }
            .h-mini-lbl    { font-family:'Share Tech Mono',monospace; font-size:9px; color:#555; text-transform:uppercase; letter-spacing:2px; }
            .h-main-val    { font-size:14px; font-weight:700; text-transform:uppercase; margin-top:2px; color:#fff; }
            .h-name-txt    { font-family:'Orbitron',sans-serif; font-size:20px; font-weight:900; }
            .h-tier-txt    { font-family:'Orbitron',sans-serif; font-size:20px; font-weight:900; color:#CD0100; }
            .h-footer-lbl  { font-family:'Share Tech Mono',monospace; font-size:8px; color:#333; line-height:1.3; border-top:1px dashed #262626; padding-top:8px; text-transform:uppercase; }
            .h-right-panel { width:190px; background:#0d0d0d; padding:25px 15px; display:flex; flex-direction:column; align-items:center; justify-content:center; position:relative; }
            .h-qr-border   { padding:10px; border:2px solid #CD0100; background:#050505; box-shadow:0 0 15px rgba(205,1,0,0.2); margin-bottom:8px; }
            .h-qr-box      { width:125px; height:125px; display:flex; align-items:center; justify-content:center; border:4px solid #fff; background:#fff; }
            .h-qr-code-str { font-family:'Share Tech Mono',monospace; font-size:10px; font-weight:bold; letter-spacing:1px; color:#fff; text-align:center; word-break:break-all; }
            .h-vertical-tag { font-family:'Orbitron',sans-serif; font-size:8px; color:#222; letter-spacing:4px; transform:rotate(90deg); position:absolute; right:-28px; top:45%; text-transform:uppercase; }
            @media print {
                body { padding:0; }
                .print-header, .print-btn { display:none; }
                .h-ticket-card { margin:30px auto; page-break-after:always; box-shadow:none; border:2px solid #1c1c1c; }
                @page { size:landscape; margin:0; }
            }
        </style>
    </head><body>
        <div class="print-header">
            <h2>✓ CETAK TIKET — ${escapeHtml(invoice_code)}</h2>
            <p>${escapeHtml(nama_pemesan)} &bull; ${escapeHtml(String(tier_label).toUpperCase())} &bull; ${validHolders.length} Tiket &bull; Rp ${Number(total_harga || 0).toLocaleString('id-ID')}</p>
        </div>
        <button class="print-btn" onclick="window.print()">// CETAK / SAVE PDF</button>
        ${tiketHtml}
        <script>
            window.addEventListener('DOMContentLoaded', function() {
                document.querySelectorAll('.h-qr-box').forEach(function(box) {
                    var code = box.getAttribute('data-qr');
                    if (code && typeof QRCode !== 'undefined') {
                        new QRCode(box, {
                            text: code,
                            width: 117,
                            height: 117,
                            colorDark: '#000000',
                            colorLight: '#ffffff',
                            correctLevel: QRCode.CorrectLevel.M
                        });
                    }
                });
            });
        <\/script>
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

// ==========================================================================
// SEARCH ENGINES
// ==========================================================================
function triggerOrderFilter() {
    const so = document.getElementById('searchOrder');
    const fs = document.getElementById('filterOrderStatus');
    const fv = document.getElementById('filterOrderVol');
    const q = so ? so.value : "";
    const status = fs ? fs.value : "ALL";
    const vol = fv ? fv.value : "vol5";
    renderOrdersTable(q, status, vol);
}

function initSearchEngines() {
    const sf = document.getElementById('searchFighter');
    const sm = document.getElementById('searchMatch');
    const so = document.getElementById('searchOrder');
    const fs = document.getElementById('filterOrderStatus');
    const fv = document.getElementById('filterOrderVol');
    const sv = document.getElementById('searchVoucher');

    if (sf) sf.addEventListener('input', (e) => renderFightersTable(e.target.value));
    if (sm) sm.addEventListener('input', (e) => renderMatchesTable(e.target.value));
    if (so) so.addEventListener('input', triggerOrderFilter);
    if (fs) fs.addEventListener('change', triggerOrderFilter);
    if (fv) fv.addEventListener('change', triggerOrderFilter);
    if (sv) sv.addEventListener('input', (e) => renderVouchersTable(e.target.value));
}

// ==========================================================================
// MODAL SYSTEM
// ==========================================================================
function initModalSystem() {
    document.querySelectorAll('.close-modal-trigger').forEach(trigger => {
        trigger.addEventListener('click', () => {
            document.querySelectorAll('.modal-backdrop').forEach(m => m.classList.remove('show'));
        });
    });

    const addFighterBtn = document.getElementById('addFighterBtn');
    if (addFighterBtn) {
        addFighterBtn.addEventListener('click', () => {
            document.getElementById('fighterForm').reset();
            document.getElementById('fighterId').value = "";
            document.getElementById('fighterModalTitle').innerText = "Tambah Fighter Baru";
            openModal('fighterModal');
        });
    }

    const addMatchBtn = document.getElementById('addMatchBtn');
    if (addMatchBtn) {
        addMatchBtn.addEventListener('click', () => {
            document.getElementById('matchForm').reset();
            document.getElementById('matchId').value = "";
            document.getElementById('matchModalTitle').innerText = "Buat Jadwal Match Arena Baru";
            openModal('matchModal');
        });
    }

    const addVoucherBtn = document.getElementById('addVoucherBtn');
    if (addVoucherBtn) {
        addVoucherBtn.addEventListener('click', () => {
            document.getElementById('voucherForm').reset();
            document.getElementById('voucherId').value = '';
            document.getElementById('voucherActive').checked = true;
            document.getElementById('voucherModalTitle').innerText = 'Buat Voucher Diskon';
            globalTargetId = null;
            syncVoucherTypeUI();
            openModal('voucherModal');
        });
    }

    const btnExecuteDelete = document.getElementById('btnExecuteDelete');
    if (btnExecuteDelete) btnExecuteDelete.addEventListener('click', () => executeDeleteItem());

    const notifGoToTickets = document.getElementById('notifGoToTickets');
    if (notifGoToTickets) {
        notifGoToTickets.addEventListener('click', (e) => {
            e.preventDefault();
            document.getElementById('notifDropdown').classList.remove('show');
            const menuItem = document.querySelector('.menu-item[data-section="tickets"]');
            if (menuItem) menuItem.click();
            requestAnimationFrame(() => {
                const filterSelect = document.getElementById('filterOrderStatus');
                if (filterSelect) {
                    filterSelect.value = 'WAITING';
                    filterSelect.dispatchEvent(new Event('change'));
                }
            });
        });
    }
}

function openModal(id) { const el = document.getElementById(id); if (el) el.classList.add('show'); }
function closeModal(id) { const el = document.getElementById(id); if (el) el.classList.remove('show'); }

function updateMatchFormSelectOptions() {
    const blueSelect = document.getElementById('matchBlue');
    const redSelect = document.getElementById('matchRed');
    if (!blueSelect || !redSelect) return;
    let optionsHtml = `<option value="" disabled selected>Pilih nama petarung...</option>`;
    appState.fighters.forEach(f => {
        optionsHtml += `<option value="${escapeHtml(f.id)}">${escapeHtml(f.nama)}</option>`;
    });
    blueSelect.innerHTML = optionsHtml;
    redSelect.innerHTML = optionsHtml;
}

// ==========================================================================
// OPEN EDIT FUNCTIONS
// ==========================================================================
window.openEditFighter = function(fighterId) {
    const f = appState.fighters.find(item => item.id === fighterId);
    if (!f) return;
    globalTargetId = fighterId;
    document.getElementById('fighterId').value = "EDIT_MODE";
    document.getElementById('fighterName').value = f.nama;
    document.getElementById('fighterNickname').value = f.nickname || "";
    document.getElementById('fighterSchool').value = f.gym || "";
    document.getElementById('fighterHeight').value = f.height || 170;
    document.getElementById('fighterWeight').value = f.weight || 0;
    document.getElementById('fighterModalTitle').innerText = "Edit Data Profile Fighter";
    openModal('fighterModal');
};

window.openEditMatch = function(matchId) {
    const m = appState.matches.find(item => item.id === matchId);
    if (!m) return;
    globalTargetId = matchId;
    updateMatchFormSelectOptions();
    document.getElementById('matchId').value = "EDIT_MODE";
    document.getElementById('matchPart').value = m.title || "";
    document.getElementById('matchBlue').value = m.fighter_blue || "";
    document.getElementById('matchRed').value = m.fighter_red || "";
    document.getElementById('matchTime').value = m.weight_class || "";
    document.getElementById('matchStatus').value = m.status || "PENDING";
    document.getElementById('matchModalTitle').innerText = "Edit Susunan Match Card";
    openModal('matchModal');
};

window.openEditOrder = function(orderId, nama, kontak) {
    globalTargetId = orderId;
    document.getElementById('orderId').value = orderId;
    document.getElementById('orderNamaInput').value = nama;
    document.getElementById('orderWaInput').value = kontak;
    document.getElementById('orderStatusSelect').value = "KEEP";
    openModal('orderModal');
};

window.openEditVoucher = function(voucherId) {
    const v = (appState.vouchers || []).find(item => item.id === voucherId);
    if (!v) return;
    globalTargetId = voucherId;
    document.getElementById('voucherId').value = 'EDIT_MODE';
    document.getElementById('voucherCode').value = v.kode || '';
    document.getElementById('voucherType').value = v.tipe_diskon || 'PERCENT';
    document.getElementById('voucherValue').value = v.nilai_diskon || 1;
    document.getElementById('voucherMaxDiscount').value = v.max_diskon || '';
    document.getElementById('voucherMinPurchase').value = v.min_pembelian || 0;
    document.getElementById('voucherTier').value = v.tier_khusus || '';
    document.getElementById('voucherQuota').value = v.kuota || 1;
    document.getElementById('voucherExpiry').value = toLocalDatetimeInput(v.berlaku_sampai);
    document.getElementById('voucherActive').checked = Boolean(v.is_active);
    document.getElementById('voucherModalTitle').innerText = 'Edit Voucher Diskon';
    syncVoucherTypeUI();
    openModal('voucherModal');
};

window.triggerDeleteConfirm = function(type, id) {
    globalTargetType = type;
    globalTargetId = id;
    openModal('deleteConfirmModal');
};

window.printTicketCyberpunk = printTicketCyberpunk;

// ==========================================================================
// DELETE
// ==========================================================================
async function executeDeleteItem() {
    if (!isOwnerRole()) return;
    toggleSkeleton(true);
    try {
        if (globalTargetType === 'match' && globalTargetId) {
            const { error } = await sb.from('matches').delete().eq('id', globalTargetId);
            if (error) throw error;
            showToast("Match Card berhasil dihapus!", "success");
            await logActivity(`Hapus match ${globalTargetId}`);
        } else if (globalTargetType === 'fighter' && globalTargetId) {
            const { error } = await sb.from('fighters').delete().eq('id', globalTargetId);
            if (error) throw error;
            showToast("Roster Fighter berhasil dihapus!", "success");
            await logActivity(`Hapus fighter ${globalTargetId}`);
        } else if (globalTargetType === 'voucher' && globalTargetId) {
            const target = (appState.vouchers || []).find(v => v.id === globalTargetId);
            const { error } = await sb.from('vouchers').delete().eq('id', globalTargetId);
            if (error) throw error;
            showToast("Voucher berhasil dihapus!", "success");
            await logActivity(`Hapus voucher ${target ? target.kode : globalTargetId}`);
        }
        await fetchDataFromSupabase();
    } catch (err) {
        console.error(err);
        showToast(`Gagal menghapus: ${err.message}`, "danger");
    } finally {
        toggleSkeleton(false);
        closeModal('deleteConfirmModal');
    }
}

// ==========================================================================
// UPLOAD FOTO FIGHTER
// ==========================================================================
async function uploadFighterPhoto(file) {
    const filePath = `fighters/${Date.now()}-${file.name.replace(/\s+/g, '_')}`;
    const { data, error } = await sb.storage
        .from('fighter-photos')
        .upload(filePath, file, { cacheControl: '3600', upsert: false });
    if (error) throw new Error("Upload foto gagal: " + error.message);
    const { data: urlData } = sb.storage.from('fighter-photos').getPublicUrl(data.path);
    return urlData.publicUrl;
}

// ==========================================================================
// FORM HANDLERS
// ==========================================================================
function initFormHandlers() {
    const fighterForm = document.getElementById('fighterForm');
    if (fighterForm) {
        fighterForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const isEdit = document.getElementById('fighterId').value === "EDIT_MODE";
            const fileInput = document.getElementById('fighterAvatarFile');
            const submitBtn = fighterForm.querySelector('button[type="submit"]');

            let photoUrl = "";
            const currentFighter = appState.fighters.find(f => f.id === globalTargetId);
            if (currentFighter) photoUrl = currentFighter.photo_url || "";

            if (submitBtn) submitBtn.disabled = true;
            toggleSkeleton(true);
            try {
                if (fileInput && fileInput.files.length > 0) {
                    photoUrl = await uploadFighterPhoto(fileInput.files[0]);
                }
                const payload = {
                    nama: document.getElementById('fighterName').value,
                    nickname: document.getElementById('fighterNickname').value,
                    height: parseInt(document.getElementById('fighterHeight').value) || 170,
                    weight: parseInt(document.getElementById('fighterWeight').value) || 0,
                    stance: "Orthodox",
                    gym: document.getElementById('fighterSchool').value,
                    photo_url: photoUrl
                };
                if (isEdit) {
                    const { error } = await sb.from('fighters').update(payload).eq('id', globalTargetId);
                    if (error) throw error;
                    showToast("Profile Fighter berhasil diupdate!", "success");
                    await logActivity(`Edit fighter: ${payload.nama}`);
                } else {
                    const { error } = await sb.from('fighters').insert(payload);
                    if (error) throw error;
                    showToast("Fighter baru berhasil didaftarkan!", "success");
                    await logActivity(`Tambah fighter baru: ${payload.nama}`);
                }
                closeModal('fighterModal');
                await fetchDataFromSupabase();
            } catch (err) {
                console.error(err);
                showToast(`Gagal: ${err.message}`, "danger");
            } finally {
                if (submitBtn) submitBtn.disabled = false;
                toggleSkeleton(false);
            }
        });
    }

    const matchForm = document.getElementById('matchForm');
    if (matchForm) {
        matchForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const isEdit = document.getElementById('matchId').value === "EDIT_MODE";
            const payload = {
                fighter_red: document.getElementById('matchRed').value,
                fighter_blue: document.getElementById('matchBlue').value,
                weight_class: document.getElementById('matchTime').value,
                title: document.getElementById('matchPart').value,
                status: document.getElementById('matchStatus').value
            };
            if (!isEdit) {
                const maxOrder = appState.matches.reduce((max, m) => Math.max(max, m.match_order || 0), 0);
                payload.match_order = maxOrder + 1;
            }
            toggleSkeleton(true);
            try {
                if (isEdit) {
                    const { error } = await sb.from('matches').update(payload).eq('id', globalTargetId);
                    if (error) throw error;
                    showToast("Match Card sukses dimodifikasi!", "success");
                    await logActivity(`Edit match: ${payload.title || 'Untitled'}`);
                } else {
                    const { error } = await sb.from('matches').insert(payload);
                    if (error) throw error;
                    showToast("Match Card baru sukses dibuat!", "success");
                    await logActivity(`Tambah match baru: ${payload.title || 'Untitled'}`);
                }
                closeModal('matchModal');
                await fetchDataFromSupabase();
            } catch (err) {
                console.error(err);
                showToast(`Gagal: ${err.message}`, "danger");
            } finally {
                toggleSkeleton(false);
            }
        });
    }

    const orderForm = document.getElementById('orderForm');
    if (orderForm) {
        orderForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const namaBaru = document.getElementById('orderNamaInput').value.trim();
            const waBaru = document.getElementById('orderWaInput').value.trim();
            const statusAction = document.getElementById('orderStatusSelect').value;
            toggleSkeleton(true);
            try {
                const { error: updateErr } = await sb.from('orders')
                    .update({ nama_pemesan: namaBaru, kontak_wa: waBaru })
                    .eq('id', globalTargetId);
                if (updateErr) throw updateErr;

                if (statusAction === "PAID") {
                    const { error: payErr } = await sb.rpc('approve_order_paid', {
                        p_order_id: globalTargetId
                    });
                    if (payErr) throw payErr;
                    showToast("Invoice LUNAS & QR HMAC berhasil digenerate!", "success");
                } else {
                    showToast("Data penonton berhasil diperbarui.", "success");
                }
                closeModal('orderModal');
                await fetchDataFromSupabase();
            } catch (err) {
                console.error(err);
                showToast(`Gagal: ${err.message}`, "danger");
            } finally {
                toggleSkeleton(false);
            }
        });
    }

    const voucherType = document.getElementById('voucherType');
    if (voucherType) voucherType.addEventListener('change', syncVoucherTypeUI);

    const voucherForm = document.getElementById('voucherForm');
    if (voucherForm) {
        voucherForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const isEdit = document.getElementById('voucherId').value === 'EDIT_MODE';
            const kode = document.getElementById('voucherCode').value.trim().toUpperCase();
            const tipe = document.getElementById('voucherType').value;
            const nilai = parseInt(document.getElementById('voucherValue').value, 10) || 0;
            const maxRaw = document.getElementById('voucherMaxDiscount').value.trim();
            const maxDiskon = (tipe === 'PERCENT' && maxRaw) ? parseInt(maxRaw, 10) : null;
            const minBeli = parseInt(document.getElementById('voucherMinPurchase').value, 10) || 0;
            const tierKhusus = document.getElementById('voucherTier').value || null;
            const kuota = parseInt(document.getElementById('voucherQuota').value, 10) || 0;
            const expiryRaw = document.getElementById('voucherExpiry').value;
            const expDate = expiryRaw ? new Date(expiryRaw) : null;
            const isActive = document.getElementById('voucherActive').checked;

            if (kode.length < 3 || kode.length > 32) {
                showToast('Kode voucher harus 3 sampai 32 karakter!', 'danger');
                return;
            }
            if (nilai < 1 || (tipe === 'PERCENT' && nilai > 100)) {
                showToast(tipe === 'PERCENT' ? 'Diskon persen harus 1–100%!' : 'Nilai diskon minimal Rp 1!', 'danger');
                return;
            }
            if (maxDiskon !== null && (isNaN(maxDiskon) || maxDiskon < 1)) {
                showToast('Maks. potongan harus lebih dari Rp 0!', 'danger');
                return;
            }
            if (minBeli < 0 || kuota < 1) {
                showToast('Minimal pembelian atau kuota tidak valid!', 'danger');
                return;
            }
            if (isEdit) {
                const current = (appState.vouchers || []).find(v => v.id === globalTargetId);
                if (current && kuota < Number(current.terpakai)) {
                    showToast(`Kuota minimal ${current.terpakai} (sesuai jumlah sudah terpakai).`, 'danger');
                    return;
                }
            }

            const payload = {
                kode,
                tipe_diskon: tipe,
                nilai_diskon: nilai,
                max_diskon: maxDiskon,
                min_pembelian: minBeli,
                tier_khusus: tierKhusus,
                kuota,
                berlaku_sampai: (expDate && !isNaN(expDate.getTime())) ? expDate.toISOString() : null,
                is_active: isActive,
                updated_at: new Date().toISOString()
            };

            toggleSkeleton(true);
            try {
                if (isEdit) {
                    const { error } = await sb.from('vouchers').update(payload).eq('id', globalTargetId);
                    if (error) throw error;
                    showToast(`Voucher ${kode} berhasil diperbarui!`, 'success');
                    await logActivity(`Update voucher ${kode}`);
                } else {
                    const { error } = await sb.from('vouchers').insert(payload);
                    if (error) throw error;
                    showToast(`Voucher ${kode} berhasil dibuat!`, 'success');
                    await logActivity(`Buat voucher baru ${kode}`);
                }
                closeModal('voucherModal');
                await fetchDataFromSupabase();
            } catch (err) {
                console.error(err);
                const msg = err.code === '23505'
                    ? `Kode voucher "${kode}" sudah dipakai!`
                    : `Gagal simpan voucher: ${err.message}`;
                showToast(msg, 'danger');
            } finally {
                toggleSkeleton(false);
            }
        });
    }
}

// ==========================================================================
// SCANNER — AUDIO, VERIFIKASI ATOMIK, KAMERA, FILE
// ==========================================================================
function playAudioFeedback(isSuccess) {
    try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();
        osc.connect(gainNode);
        gainNode.connect(ctx.destination);
        if (isSuccess) {
            osc.type = "sine";
            osc.frequency.setValueAtTime(880, ctx.currentTime);
            gainNode.gain.setValueAtTime(0.1, ctx.currentTime);
            osc.start();
            osc.stop(ctx.currentTime + 0.12);
        } else {
            osc.type = "sawtooth";
            osc.frequency.setValueAtTime(130, ctx.currentTime);
            gainNode.gain.setValueAtTime(0.15, ctx.currentTime);
            osc.start();
            osc.stop(ctx.currentTime + 0.28);
        }
    } catch (e) {
        console.error("Audio feedback error:", e);
    }
}

async function eksekusiVerifikasiDatabase(decodedText) {
    const cameraBox = document.getElementById('camera-box-interface');
    const uploadBox = document.getElementById('upload-box-interface');
    const monitorResult = document.getElementById('monitor-result');
    const resTitle = document.getElementById('res-title');
    const resName = document.getElementById('res-name');
    const resDetail = document.getElementById('res-detail');
    const countEl = document.getElementById('session-counter');

    if (cameraBox) cameraBox.style.display = 'none';
    if (uploadBox) uploadBox.style.display = 'none';
    if (monitorResult) {
        monitorResult.style.display = 'block';
        monitorResult.className = "result-panel";
        resTitle.innerText = "PROCESSING...";
        resName.innerText = "VERIFYING MATRIX DATA...";
        resDetail.innerText = `ID: ${decodedText}`;
    }

    try {
        const { data, error } = await sb.rpc('verify_and_checkin_ticket', {
            p_qr_code: decodedText
        });
        if (error) throw error;

        const res = Array.isArray(data) ? data[0] : data;
        if (monitorResult) monitorResult.className = "result-panel";

        if (res && res.valid === true) {
            if (monitorResult) {
                monitorResult.classList.add("state-success");
                resTitle.innerText = "ACCESS GRANTED";
                resName.innerText = `NAME: ${res.nama_pengunjung}`;
                resDetail.innerText = `${res.message} (${String(res.tier_key || '').toUpperCase()} • ${res.invoice_code})`;
            }
            playAudioFeedback(true);
            verifiedSessionCount++;
            if (countEl) countEl.innerText = `SESSION VERIFIED: ${verifiedSessionCount} TIKET`;
            showToast("Check-In Berhasil!", "success");
        } else {
            if (monitorResult) {
                monitorResult.classList.add("state-bocor");
                resTitle.innerText = "ACCESS DENIED";
                resName.innerText = `NAME: ${res?.nama_pengunjung || '-'}`;
                resDetail.innerText = `⚠️ ${res?.message || 'TIKET TIDAK VALID'} (${res?.invoice_code || '-'})`;
            }
            playAudioFeedback(false);
            showToast(res?.message || "Akses Ditolak!", "danger");
        }
    } catch (err) {
        console.error(err);
        if (monitorResult) {
            monitorResult.className = "result-panel state-bocor";
            resTitle.innerText = "SYSTEM ERROR";
            resName.innerText = "GAGAL VERIFIKASI DATABASE";
            resDetail.innerText = `LOG: ${err.message || err.toString()}`;
        }
        playAudioFeedback(false);
        showToast("Error memproses data scanner", "danger");
    } finally {
        const inputField = document.getElementById('ticketScannerInput');
        if (inputField) inputField.value = "";
    }
}

function jalankanKameraScanner() {
    const cameraBox = document.getElementById('camera-box-interface');
    const uploadBox = document.getElementById('upload-box-interface');
    const monitorResult = document.getElementById('monitor-result');
    const fileInput = document.getElementById('qr-input-file');
    const manualInput = document.getElementById('ticketScannerInput');

    if (cameraBox) cameraBox.style.display = 'block';
    if (uploadBox) uploadBox.style.display = 'block';
    if (monitorResult) monitorResult.style.display = 'none';
    if (fileInput) fileInput.value = "";
    if (manualInput) manualInput.value = "";
    isScanningActive = true;

    if (!html5QrcodeScanner) html5QrcodeScanner = new Html5Qrcode("reader");

    if (!html5QrcodeScanner.isScanning) {
        html5QrcodeScanner.start(
            { facingMode: "environment" },
            { fps: 10, qrbox: { width: 250, height: 250 } },
            (decodedText) => {
                if (!isScanningActive) return;
                isScanningActive = false;
                html5QrcodeScanner.stop()
                    .then(() => eksekusiVerifikasiDatabase(decodedText))
                    .catch(() => eksekusiVerifikasiDatabase(decodedText));
            }
        ).catch(() => {
            console.warn("Kamera tidak tersedia, masuk mode upload/manual.");
        });
    }
}

function stopKameraScanner() {
    isScanningActive = false;
    if (html5QrcodeScanner && html5QrcodeScanner.isScanning) {
        html5QrcodeScanner.stop().catch(() => {});
    }
}

function prosesScanFileGambar(file) {
    const cameraBox = document.getElementById('camera-box-interface');
    const uploadBox = document.getElementById('upload-box-interface');
    const monitorResult = document.getElementById('monitor-result');
    const resTitle = document.getElementById('res-title');
    const resName = document.getElementById('res-name');

    if (cameraBox) cameraBox.style.display = 'none';
    if (uploadBox) uploadBox.style.display = 'none';
    if (monitorResult) {
        monitorResult.style.display = 'block';
        resTitle.innerText = "READING FILE...";
        resName.innerText = "DECODING IMAGE MATRIX...";
    }

    if (!html5QrcodeScanner) html5QrcodeScanner = new Html5Qrcode("reader");

    html5QrcodeScanner.scanFile(file, false)
        .then(decodedText => eksekusiVerifikasiDatabase(decodedText))
        .catch(() => {
            if (monitorResult) {
                monitorResult.className = "result-panel state-bocor";
                document.getElementById('res-title').innerText = "SCAN FAILED";
                document.getElementById('res-name').innerText = "QR CODE TIDAK TERDETEKSI";
                document.getElementById('res-detail').innerText = "LOG: Pastikan gambar memiliki pencahayaan yang jelas.";
            }
            playAudioFeedback(false);
            showToast("QR Code tidak terdeteksi pada berkas!", "danger");
        });
}

function initScannerUIHandlers() {
    const btnVerifyTicket = document.getElementById('btnVerifyTicket');
    if (btnVerifyTicket) {
        btnVerifyTicket.addEventListener('click', () => {
            const manualInput = document.getElementById('ticketScannerInput');
            const qrTarget = manualInput ? manualInput.value.trim() : "";
            if (!qrTarget) {
                showToast("Masukkan ID QR unik penonton!", "warning");
                return;
            }
            if (isScanningActive && html5QrcodeScanner && html5QrcodeScanner.isScanning) {
                isScanningActive = false;
                html5QrcodeScanner.stop()
                    .then(() => eksekusiVerifikasiDatabase(qrTarget))
                    .catch(() => eksekusiVerifikasiDatabase(qrTarget));
            } else {
                eksekusiVerifikasiDatabase(qrTarget);
            }
        });
    }

    const btnResetScan = document.getElementById('btn-reset-scan');
    if (btnResetScan) btnResetScan.addEventListener('click', jalankanKameraScanner);

    const fileInput = document.getElementById('qr-input-file');
    if (fileInput) {
        fileInput.addEventListener('change', e => {
            if (e.target.files.length === 0) return;
            const fileGambar = e.target.files[0];
            if (isScanningActive && html5QrcodeScanner && html5QrcodeScanner.isScanning) {
                isScanningActive = false;
                html5QrcodeScanner.stop()
                    .then(() => prosesScanFileGambar(fileGambar))
                    .catch(() => prosesScanFileGambar(fileGambar));
            } else {
                prosesScanFileGambar(fileGambar);
            }
        });
    }
}

// ==========================================================================
// NAVIGATION & DROPDOWNS
// ==========================================================================
function initNavigation() {
    const menuItems = document.querySelectorAll('.menu-item, .menu-shortcut');
    const sections = document.querySelectorAll('.content-section');
    const pageTitle = document.getElementById('pageTitle');
    const sidebar = document.getElementById('sidebar');

    menuItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const targetSection = item.getAttribute('data-section');

            if (!isOwnerRole() && !['verify', 'ots'].includes(targetSection)) {
                return;
            }

            document.querySelectorAll('.menu-item').forEach(m => m.classList.remove('active'));
            const activeMenu = document.querySelector(`.menu-item[data-section="${targetSection}"]`);
            if (activeMenu) activeMenu.classList.add('active');
            sections.forEach(sec => sec.classList.remove('active'));
            const currentSection = document.getElementById(`section-${targetSection}`);
            if (currentSection) currentSection.classList.add('active');
            pageTitle.innerText = activeMenu ? activeMenu.querySelector('span').innerText : "Overview";
            sidebar.classList.remove('mobile-open');

            if (targetSection === "verify") {
                jalankanKameraScanner();
            } else {
                stopKameraScanner();
            }

            if (targetSection === "ots") {
                fetchOtsAvailabilityOnly();
            }
        });
    });

    const hamburgerBtn = document.getElementById('hamburgerBtn');
    const closeSidebarBtn = document.getElementById('closeSidebarBtn');
    if (hamburgerBtn) hamburgerBtn.addEventListener('click', () => sidebar.classList.add('mobile-open'));
    if (closeSidebarBtn) closeSidebarBtn.addEventListener('click', () => sidebar.classList.remove('mobile-open'));
}

function initDropdowns() {
    const ndBtn = document.getElementById('notifDropdownBtn');
    const pdBtn = document.getElementById('profileDropdownBtn');

    if (ndBtn) {
        ndBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            document.getElementById('profileDropdown').classList.remove('show');
            document.getElementById('notifDropdown').classList.toggle('show');
        });
    }
    if (pdBtn) {
        pdBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            document.getElementById('notifDropdown').classList.remove('show');
            document.getElementById('profileDropdown').classList.toggle('show');
        });
    }
    document.addEventListener('click', () => {
        const nd = document.getElementById('notifDropdown');
        const pd = document.getElementById('profileDropdown');
        if (nd) nd.classList.remove('show');
        if (pd) pd.classList.remove('show');
    });
}