// Satu-satunya tempat ganti data event.
const APP_CONFIG = Object.freeze({
    volume: 5,
    eventYear: 2027,
    eventStart: '2027-01-30T15:00:00+07:00', // open gate
    waHelp: '6283890435689',
    waConfirm: '62895330829033',
    staticQris: '00020101021126570011ID.DANA.WWW011893600915302440156402090244015640303UMI51440014ID.CO.QRIS.WWW0215ID10265173474270303UMI5204581353033605802ID5917Erwin berkah jaya6011Kab. Bekasi6105177116304BE03',
    staticQrisOts: null,
});

// Atur display tanpa style inline di HTML; class .is-hidden jadi keadaan awal.
function setDisplay(el, value) {
    el.classList.remove('is-hidden');
    el.style.display = value;
}
