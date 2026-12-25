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
            ? `<span class="badge badge-success x-margin-bottom-8px-display-inline-blo">PENJUALAN DIBUKA</span>`
            : `<span class="badge badge-danger x-margin-bottom-8px-display-inline-blo">TERKUNCI / DITUTUP</span>`;
        const channelNote = isOts
            ? `<span class="badge badge-warning x-margin-bottom-8px-margin-left-6px">KHUSUS KASIR GATE</span>`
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
                <div class="form-group x-display-flex-align-items-center-3">
                    <label class="x-margin-0-cursor-pointer" for="activeInput-${escapeHtml(tier.tier_key)}">Buka Penjualan Tier Ini</label>
                    <input class="x-width-18px-height-18px" type="checkbox" id="activeInput-${escapeHtml(tier.tier_key)}" ${isActive ? 'checked' : ''}>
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
    setDisplay(maxGroup, isPercent ? 'flex' : 'none');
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
        tbody.innerHTML = `<tr><td class="x-text-align-center-padding-24px" colspan="7">Belum ada voucher diskon.</td></tr>`;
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
                <button class="btn-action-icon edit-trigger" data-action="openEditVoucher" data-id="${escapeHtml(v.id)}"><i class="fa-solid fa-pen-to-square"></i></button>
                <button class="btn-action-icon delete-trigger" data-action="triggerDeleteConfirm" data-type="voucher" data-id="${escapeHtml(v.id)}"><i class="fa-solid fa-trash-can"></i></button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}
