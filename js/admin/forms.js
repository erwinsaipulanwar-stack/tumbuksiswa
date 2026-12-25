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
