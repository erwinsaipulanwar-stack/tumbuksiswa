document.querySelector('[data-print]').addEventListener('click', () => window.print());
document.querySelectorAll('.h-qr-box').forEach((box) => {
    const code = box.dataset.qr;
    if (code && typeof QRCode !== 'undefined') {
        new QRCode(box, { text: code, width: 117, height: 117, colorDark: '#000000', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
    }
});
