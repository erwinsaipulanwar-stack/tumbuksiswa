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
            setDisplay(alertBox, 'block');
            alertBox.textContent = '⚠️ Penjualan Tiket OTS sedang DITUTUP. Minta Owner mengaktifkannya di menu Ticket Pricing.';
        }
        if (btnSubmit) btnSubmit.disabled = true;
    } else if (Number(otsTier.sisa_kuota) <= 0) {
        if (alertBox) {
            setDisplay(alertBox, 'block');
            alertBox.textContent = '⚠️ Kuota Tiket OTS sudah HABIS.';
        }
        if (btnSubmit) btnSubmit.disabled = true;
    } else {
        if (alertBox) setDisplay(alertBox, 'none');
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
        setDisplay(otsStatsBody, isHidden ? 'none' : 'block');
        if (otsStatsHiddenNote) setDisplay(otsStatsHiddenNote, isHidden ? 'block' : 'none');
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
        setDisplay(otsQrisCanvas, 'block');
        setDisplay(otsQrisImage, 'none');
        setDisplay(otsQrisLoader, 'none');
        return true;
    }

    async function renderOtsQris() {
        const metode = document.querySelector('input[name="otsMetode"]:checked')?.value;
        const total = hitungTotalOts();

        if (metode !== 'QRIS' || total <= 0) {
            setDisplay(otsQrisBox, 'none');
            return;
        }

        setDisplay(otsQrisBox, 'block');
        if (otsQrisCanvas) {
            otsQrisCanvas.innerHTML = '';
            setDisplay(otsQrisCanvas, 'none');
        }
        setDisplay(otsQrisImage, 'none');
        setDisplay(otsQrisLoader, 'block');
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
                setDisplay(otsQrisImage, 'block');
                setDisplay(otsQrisLoader, 'none');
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
            setDisplay(otsResultBox, 'block');

            if (btnPrintOts) {
                btnPrintOts.onclick = () => openCyberpunkPrintWindow(lastOtsPrintPayload);
            }

            showToast('Tiket OTS berhasil disimpan!', 'success');
            await fetchDataFromSupabase(true);

            otsJumlahInput.value = '1';
            document.querySelector('input[name="otsMetode"][value="CASH"]').checked = true;
            setDisplay(otsQrisBox, 'none');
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
