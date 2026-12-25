// QR digambar di browser: kode tiket tidak dikirim ke layanan luar.
function drawQr(el, text, size) {
    new QRCode(el, { text, width: size, height: size, correctLevel: QRCode.CorrectLevel.M });
}

function qrDataUrl(text, size = 300, margin = 12) {
    const holder = document.createElement('div');
    drawQr(holder, text, size);
    const out = document.createElement('canvas');
    out.width = out.height = size + margin * 2;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(holder.querySelector('canvas'), margin, margin);
    return out.toDataURL();
}
