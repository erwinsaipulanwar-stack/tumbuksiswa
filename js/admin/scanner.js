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

    if (cameraBox) setDisplay(cameraBox, 'none');
    if (uploadBox) setDisplay(uploadBox, 'none');
    if (monitorResult) {
        setDisplay(monitorResult, 'block');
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

    if (cameraBox) setDisplay(cameraBox, 'block');
    if (uploadBox) setDisplay(uploadBox, 'block');
    if (monitorResult) setDisplay(monitorResult, 'none');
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

    if (cameraBox) setDisplay(cameraBox, 'none');
    if (uploadBox) setDisplay(uploadBox, 'none');
    if (monitorResult) {
        setDisplay(monitorResult, 'block');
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
