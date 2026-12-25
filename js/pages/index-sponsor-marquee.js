(function () {
    const track = document.getElementById('sponsorMarqueeTrack');
    const group = document.getElementById('sponsorMarqueeGroup');
    if (!track || !group) return;

    // Duplikat grup 2x (total 3 grup) agar selalu penuh di layar lebar & nyambung tanpa jeda
    for (let i = 0; i < 2; i++) {
        const clone = group.cloneNode(true);
        clone.removeAttribute('id');
        clone.setAttribute('aria-hidden', 'true');
        track.appendChild(clone);
    }

    const updateShift = () => {
        const groupWidth = group.getBoundingClientRect().width;
        if (groupWidth > 0) {
            track.style.setProperty('--marquee-shift', `-${groupWidth}px`);
        }
    };

    updateShift();
    group.querySelectorAll('img').forEach(img => img.addEventListener('load', updateShift));
    window.addEventListener('load', updateShift);
    window.addEventListener('resize', updateShift);
})();
