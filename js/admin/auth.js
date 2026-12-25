// ==========================================================================
// AUTH & ROLE ISOLATION
// ==========================================================================
async function initAuthGate() {
    const { data: { session } } = await sb.auth.getSession();
    const loginScreen = document.getElementById('loginScreen');
    const dashboardLayout = document.querySelector('.admin-layout');

    if (!session) {
        if (loginScreen) setDisplay(loginScreen, 'flex');
        if (dashboardLayout) setDisplay(dashboardLayout, 'none');
        return false;
    }

    const { data: role, error } = await sb.rpc('get_my_staff_role');
    if (error || !role || !['owner', 'admin', 'ticketing'].includes(role)) {
        await sb.auth.signOut();
        if (loginScreen) setDisplay(loginScreen, 'flex');
        if (dashboardLayout) setDisplay(dashboardLayout, 'none');
        showToast("Akses ditolak: akun tidak terdaftar di staff_roles.", "danger");
        return false;
    }

    currentStaffRole = role;
    if (loginScreen) setDisplay(loginScreen, 'none');
    if (dashboardLayout) setDisplay(dashboardLayout, '');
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
        if (notifWrapper) setDisplay(notifWrapper, '');
        document.querySelectorAll('[data-owner-only="true"]').forEach(el => {
            setDisplay(el, '');
        });
        return;
    }

    // MODE KHUSUS PETUGAS TICKETING (GATE SCANNER + TIKET OTS)
    if (userNameEl) userNameEl.innerText = 'GATE-STAFF';
    if (userRoleEl) userRoleEl.innerText = 'TICKETING & OTS';
    if (notifWrapper) setDisplay(notifWrapper, 'none');

    document.querySelectorAll('[data-owner-only="true"]').forEach(el => {
        setDisplay(el, 'none');
    });

    ['dashboard', 'fighters', 'matches', 'tickets', 'pricing', 'vouchers'].forEach(secName => {
        const secEl = document.getElementById(`section-${secName}`);
        if (secEl) {
            secEl.classList.remove('active');
            setDisplay(secEl, 'none');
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
            setDisplay(document.getElementById('loginScreen'), 'none');
            setDisplay(document.querySelector('.admin-layout'), '');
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
