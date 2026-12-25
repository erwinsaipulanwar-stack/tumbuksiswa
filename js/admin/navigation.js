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

document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, type, id } = btn.dataset;
    if (action === 'openEditOrder') window.openEditOrder(btn.dataset.orderId, btn.dataset.nama, btn.dataset.wa);
    else if (action === 'triggerDeleteConfirm') window.triggerDeleteConfirm(type, id);
    else if (typeof window[action] === 'function') window[action](id);
});
