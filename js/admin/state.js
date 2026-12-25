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
const FALLBACK_STATIC_QRIS = APP_CONFIG.staticQris;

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
