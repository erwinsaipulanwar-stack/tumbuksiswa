(function () {
    const daysEl = document.getElementById('matchesCdDays');
    const noteEl = document.getElementById('matchesCountdownNote');
    if (!daysEl || !noteEl) return;

    // Disamakan dengan tanggal event Tumbuk Siswa VOL.5 (WIB)
    const TARGET_TIME = new Date(APP_CONFIG.eventStart).getTime();
    const diff = TARGET_TIME - Date.now();

    if (diff <= 0) {
        noteEl.innerHTML = '<span class="matches-cd-num">VOL.5</span><span class="matches-cd-text">sedang<br>berlangsung</span>';
        return;
    }

    daysEl.textContent = Math.floor(diff / (1000 * 60 * 60 * 24));
})();
