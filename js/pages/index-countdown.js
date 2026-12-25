(function () {
    const daysEl = document.getElementById('cdDays');
    const hoursEl = document.getElementById('cdHours');
    const minsEl = document.getElementById('cdMinutes');
    const secsEl = document.getElementById('cdSeconds');
    const timerEl = document.getElementById('countdownTimer');
    if (!daysEl || !hoursEl || !minsEl || !secsEl) return;

    // Jadwal diatur di js/core/config.js
    const TARGET_TIME = new Date(APP_CONFIG.eventStart).getTime();
    const pad = (n) => String(n).padStart(2, '0');
    let intervalId = null;

    const update = () => {
        const diff = TARGET_TIME - Date.now();
        if (diff <= 0) {
            if (timerEl) {
                timerEl.innerHTML = '<span class="cd-live-now">LIVE NOW</span>';
            }
            clearInterval(intervalId);
            return;
        }

        const days = Math.floor(diff / (1000 * 60 * 60 * 24));
        const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
        const mins = Math.floor((diff / (1000 * 60)) % 60);
        const secs = Math.floor((diff / 1000) % 60);

        daysEl.textContent = pad(days);
        hoursEl.textContent = pad(hours);
        minsEl.textContent = pad(mins);
        secsEl.textContent = pad(secs);
    };

    update();
    intervalId = setInterval(update, 1000);
})();
