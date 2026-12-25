(function () {
    const daysEl = document.getElementById('storyCdDays');
    const noteEl = document.getElementById('storyCountdownNote');
    if (!daysEl || !noteEl) return;

    // Disamakan dengan tanggal event Tumbuk Siswa VOL.5 (WIB)
    const TARGET_TIME = new Date(APP_CONFIG.eventStart).getTime();
    const diff = TARGET_TIME - Date.now();

    if (diff <= 0) {
        noteEl.innerHTML = '<span class="story-cd-num">VOL.5</span><span class="story-cd-text">sedang<br>berlangsung</span>';
        return;
    }

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    daysEl.textContent = days;
})();
