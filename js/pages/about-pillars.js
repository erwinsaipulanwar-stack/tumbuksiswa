(function () {
    const viewport = document.getElementById('pillarsViewport');
    const track = document.getElementById('pillarsTrack');
    const prevBtn = document.getElementById('pillarsPrev');
    const nextBtn = document.getElementById('pillarsNext');
    const navWrap = document.querySelector('.pillars-nav');
    if (!viewport || !track) return;

    const originals = Array.from(track.querySelectorAll('.pillar-slide'));
    const realCount = originals.length;
    if (realCount === 0) return;

    const AUTO_DELAY = 6500;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Clone semua slide ke kiri & kanan agar loop mulus tanpa patah
    const prependFrag = document.createDocumentFragment();
    const appendFrag = document.createDocumentFragment();

    originals.forEach((slide) => {
        const beforeClone = slide.cloneNode(true);
        beforeClone.classList.remove('is-active');
        beforeClone.classList.add('is-clone');
        beforeClone.setAttribute('aria-hidden', 'true');
        prependFrag.appendChild(beforeClone);

        const afterClone = slide.cloneNode(true);
        afterClone.classList.remove('is-active');
        afterClone.classList.add('is-clone');
        afterClone.setAttribute('aria-hidden', 'true');
        appendFrag.appendChild(afterClone);
    });

    track.insertBefore(prependFrag, track.firstChild);
    track.appendChild(appendFrag);

    const slides = Array.from(track.querySelectorAll('.pillar-slide'));
    let currentIndex = realCount;
    let isAnimating = false;
    let snapTimer = null;
    let autoTimer = null;
    let isPaused = false;

    const setActiveState = () => {
        slides.forEach((slide, idx) => {
            const active = idx === currentIndex;
            slide.classList.toggle('is-active', active);
            if (!slide.classList.contains('is-clone')) {
                slide.setAttribute('aria-current', active ? 'true' : 'false');
            }
        });
    };

    // Hitung posisi agar slide aktif selalu tepat di tengah viewport
    const applyPosition = (animate = true) => {
        const activeSlide = slides[currentIndex];
        const centeredLeft = Math.max(0, (viewport.clientWidth - activeSlide.offsetWidth) / 2);
        const targetOffset = Math.round(activeSlide.offsetLeft - centeredLeft);

        if (!animate || reducedMotion) {
            track.classList.add('no-transition');
            track.style.transform = `translate3d(-${targetOffset}px, 0, 0)`;
            setActiveState();
            void track.offsetWidth;
            track.classList.remove('no-transition');
        } else {
            track.style.transform = `translate3d(-${targetOffset}px, 0, 0)`;
            setActiveState();
        }
    };

    const finishTransition = () => {
        clearTimeout(snapTimer);
        if (currentIndex >= realCount * 2) {
            currentIndex -= realCount;
            applyPosition(false);
        } else if (currentIndex < realCount) {
            currentIndex += realCount;
            applyPosition(false);
        }
        isAnimating = false;
    };

    const scheduleAuto = () => {
        clearTimeout(autoTimer);
        if (reducedMotion || isPaused || document.hidden) return;
        autoTimer = setTimeout(() => {
            goTo(currentIndex + 1);
        }, AUTO_DELAY);
    };

    const goTo = (nextIdx) => {
        if (isAnimating) return;
        currentIndex = nextIdx;

        if (reducedMotion) {
            applyPosition(false);
            finishTransition();
            return;
        }

        isAnimating = true;
        applyPosition(true);
        clearTimeout(snapTimer);
        snapTimer = setTimeout(finishTransition, 720);
        scheduleAuto();
    };

    track.addEventListener('transitionend', (e) => {
        if (e.target === track && e.propertyName === 'transform') {
            finishTransition();
        }
    });

    if (prevBtn) prevBtn.addEventListener('click', () => goTo(currentIndex - 1));
    if (nextBtn) nextBtn.addEventListener('click', () => goTo(currentIndex + 1));

    slides.forEach((slide, idx) => {
        slide.addEventListener('click', () => {
            if (idx !== currentIndex) {
                goTo(idx);
            }
        });
    });

    // Swipe sentuh untuk mobile & trackpad
    let touchStartX = 0;
    let touchStartY = 0;

    viewport.addEventListener('touchstart', (e) => {
        touchStartX = e.changedTouches[0].clientX;
        touchStartY = e.changedTouches[0].clientY;
    }, { passive: true });

    viewport.addEventListener('touchend', (e) => {
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
            goTo(dx < 0 ? currentIndex + 1 : currentIndex - 1);
        }
    }, { passive: true });

    // Pause auto-loop saat hover di desktop
    if (window.matchMedia('(hover: hover)').matches) {
        const pause = () => {
            isPaused = true;
            clearTimeout(autoTimer);
        };
        const resume = () => {
            isPaused = false;
            scheduleAuto();
        };

        viewport.addEventListener('mouseenter', pause);
        viewport.addEventListener('mouseleave', resume);
        if (navWrap) {
            navWrap.addEventListener('mouseenter', pause);
            navWrap.addEventListener('mouseleave', resume);
        }
    }

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            clearTimeout(autoTimer);
        } else if (!isPaused) {
            scheduleAuto();
        }
    });

    window.addEventListener('resize', () => {
        clearTimeout(snapTimer);
        isAnimating = false;
        if (currentIndex >= realCount * 2) currentIndex -= realCount;
        if (currentIndex < realCount) currentIndex += realCount;
        applyPosition(false);
    });

    window.addEventListener('load', () => applyPosition(false));

    applyPosition(false);
    scheduleAuto();
})();
