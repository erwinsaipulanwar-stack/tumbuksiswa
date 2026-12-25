(function () {
    const statsWrap = document.getElementById('legacyStats');
    if (!statsWrap) return;

    const nums = Array.from(statsWrap.querySelectorAll('.legacy-num'));
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let hasRun = false;

    const formatNum = (val) => val.toLocaleString('id-ID');

    const animateStat = (el) => {
        const rawTarget = (el.dataset.target || '').trim();
        if (!rawTarget || !/^\d+$/.test(rawTarget)) return;

        const target = parseInt(rawTarget, 10);
        const suffix = el.dataset.suffix || '';
        if (reducedMotion || target <= 0) {
            el.textContent = formatNum(target) + suffix;
            return;
        }

        const duration = 1100;
        const start = performance.now();

        const tick = (now) => {
            const progress = Math.min((now - start) / duration, 1);
            const eased = 1 - Math.pow(1 - progress, 3);
            const current = Math.round(eased * target);
            el.textContent = formatNum(current) + suffix;
            if (progress < 1) requestAnimationFrame(tick);
        };

        el.textContent = '0' + suffix;
        requestAnimationFrame(tick);
    };

    const runAll = () => {
        if (hasRun) return;
        hasRun = true;
        nums.forEach(animateStat);
    };

    if ('IntersectionObserver' in window) {
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) {
                runAll();
                observer.disconnect();
            }
        }, { threshold: 0.25 });
        observer.observe(statsWrap);
    } else {
        runAll();
    }
})();
