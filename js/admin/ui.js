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
