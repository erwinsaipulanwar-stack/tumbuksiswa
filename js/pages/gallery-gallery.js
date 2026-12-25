(function () {
    // ===== 1. GRID GALLERY & LIGHTBOX CAPTION SYNC =====
    const cards = Array.from(document.querySelectorAll('#mainGalleryGrid .g-card'));
    const countLabel = document.getElementById('galleryShowingCount');
    const scrollBtn = document.getElementById('galleryScrollBtn');
    const board = document.getElementById('galleryBoard');
    const lightbox = document.getElementById('lightbox');
    const lightboxImg = document.getElementById('lightbox-img');
    const lbCounter = document.getElementById('lightboxCounter');
    const lbTitle = document.getElementById('lightboxTitle');
    const lbPrev = document.querySelector('.lightbox-prev');
    const lbNext = document.querySelector('.lightbox-next');
    const total = cards.length;
    let activeIdx = 0;

    if (countLabel) {
        countLabel.textContent = `${total} Foto`;
    }

    function renderCaption(idx) {
        if (!lbCounter || !lbTitle || !cards[idx]) return;
        lbCounter.textContent = `${String(idx + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
        lbTitle.textContent = cards[idx].dataset.title || '';
    }

    cards.forEach((card, idx) => {
        card.addEventListener('click', () => {
            activeIdx = idx;
            renderCaption(activeIdx);
        });
    });

    if (lbPrev) {
        lbPrev.addEventListener('click', () => {
            activeIdx = (activeIdx - 1 + total) % total;
            renderCaption(activeIdx);
        });
    }

    if (lbNext) {
        lbNext.addEventListener('click', () => {
            activeIdx = (activeIdx + 1) % total;
            renderCaption(activeIdx);
        });
    }

    document.addEventListener('keydown', (e) => {
        if (!lightbox || getComputedStyle(lightbox).display === 'none') return;
        if (e.key === 'ArrowLeft') {
            activeIdx = (activeIdx - 1 + total) % total;
            renderCaption(activeIdx);
        } else if (e.key === 'ArrowRight') {
            activeIdx = (activeIdx + 1) % total;
            renderCaption(activeIdx);
        }
    });

    if (lightboxImg) {
        const observer = new MutationObserver(() => {
            const currentSrc = lightboxImg.getAttribute('src') || '';
            const activeImg = cards[activeIdx]?.querySelector('img');
            if (activeImg && (activeImg.src === currentSrc || activeImg.getAttribute('src') === currentSrc)) {
                renderCaption(activeIdx);
                return;
            }
            const matched = cards.findIndex((c) => {
                const img = c.querySelector('img');
                return img && (img.src === currentSrc || img.getAttribute('src') === currentSrc);
            });
            if (matched !== -1) {
                activeIdx = matched;
                renderCaption(activeIdx);
            }
        });
        observer.observe(lightboxImg, { attributes: true, attributeFilter: ['src'] });
    }

    if (scrollBtn && board) {
        scrollBtn.addEventListener('click', (e) => {
            e.preventDefault();
            board.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    }

    // ===== 2. INFINITE 3D CURVED HERO CAROUSEL (AUTO 5 DETIK + LOOP) =====
    const arcStage = document.getElementById('ghArcStage');
    const arcTrack = document.getElementById('ghArcTrack');
    const arcNav = document.getElementById('ghArcNav');
    const arcPrev = document.getElementById('ghArcPrev');
    const arcNext = document.getElementById('ghArcNext');
    const arcCounter = document.getElementById('ghArcCounter');

    if (!arcStage || !arcTrack) return;

    const originals = Array.from(arcTrack.querySelectorAll('.gh-arc-card'));
    const realCount = originals.length;
    if (realCount === 0) return;

    const AUTO_DELAY = 5000;
    const MIN_RING_SIZE = 11;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const updateCounter = (realIdx) => {
        if (!arcCounter) return;
        arcCounter.textContent = `${String(realIdx + 1).padStart(2, '0')} / ${String(realCount).padStart(2, '0')}`;
    };

    const attachArcClick = (btn) => {
        btn.addEventListener('click', () => {
            const targetIdx = parseInt(btn.dataset.openIdx || '0', 10);
            if (cards[targetIdx]) {
                cards[targetIdx].click();
            }
        });
    };

    // Jika cuma 1 foto: tampilkan diam di tengah tanpa tombol geser
    if (realCount === 1) {
        if (arcNav) setDisplay(arcNav, 'none');
        attachArcClick(originals[0]);
        return;
    }

    // Gandakan kelipatan realCount hingga minimal 11 node supaya loop selalu mulus (mis. 3 -> 12 node: 1,2,3,1,2,3,...)
    const repeats = Math.ceil(MIN_RING_SIZE / realCount);
    const ringFrag = document.createDocumentFragment();
    for (let r = 1; r < repeats; r++) {
        originals.forEach((orig) => {
            const clone = orig.cloneNode(true);
            clone.classList.add('is-clone');
            clone.setAttribute('aria-hidden', 'true');
            clone.setAttribute('tabindex', '-1');
            ringFrag.appendChild(clone);
        });
    }
    arcTrack.appendChild(ringFrag);

    const ringCards = Array.from(arcTrack.querySelectorAll('.gh-arc-card'));
    const ringSize = ringCards.length;
    const halfPos = Math.floor(ringSize / 2);
    const halfNeg = Math.floor((ringSize - 1) / 2);

    ringCards.forEach(attachArcClick);

    let currentSlot = 0;
    let prevOffsets = new Array(ringSize).fill(null);
    let autoTimer = null;
    let isPaused = false;
    let lastWidth = window.innerWidth;

    // Hitung koordinat lengkung cekung 3D agar jarak visual tiap kartu selalu rata
    const computeGeom = () => {
        const isMobile = window.innerWidth <= 768;
        const stageW = arcStage.clientWidth || window.innerWidth;
        const cardW = ringCards[0].offsetWidth || (isMobile ? 186 : 190);
        const halfW = cardW / 2;
        const perspective = isMobile ? 780 : 1050;
        const angleStep = isMobile ? 14 : 9.5;
        const zStep = isMobile ? 12 : 15;
        const gap = isMobile ? 12 : Math.max(12, Math.min(20, stageW * 0.013));

        const positions = [{ x: 0, z: 0, rot: 0 }];
        let prevOuterScreenX = halfW;

        for (let d = 1; d <= 5; d++) {
            const angleDeg = Math.min(48, d * angleStep);
            const rad = (angleDeg * Math.PI) / 180;
            const z = d <= 4 ? d * d * zStep : 16 * zStep + (d - 4) * 35;
            const zInner = z - halfW * Math.sin(rad);
            const zOuter = z + halfW * Math.sin(rad);
            const targetInnerScreenX = prevOuterScreenX + gap;
            const x = (targetInnerScreenX * (perspective - zInner)) / perspective + halfW * Math.cos(rad);
            prevOuterScreenX = ((x + halfW * Math.cos(rad)) * perspective) / (perspective - zOuter);
            positions.push({ x, z, rot: angleDeg });
        }

        return { perspective, positions };
    };

    const applyCardState = (card, d, geom) => {
        const absD = Math.abs(d);
        const cappedD = Math.min(absD, 5);
        const pos = geom.positions[cappedD];
        const sign = d < 0 ? -1 : d > 0 ? 1 : 0;
        const x = sign * pos.x;
        const z = pos.z;
        const rotY = -sign * pos.rot;
        const isVisible = absD <= 4;

        card.style.transform = `translate3d(${x.toFixed(1)}px, 0, ${z.toFixed(1)}px) rotateY(${rotY.toFixed(1)}deg)`;
        card.style.zIndex = String(10 + cappedD);
        card.style.opacity = isVisible ? (absD === 4 ? '0.9' : absD === 3 ? '0.96' : '1') : '0';
        card.style.pointerEvents = isVisible ? 'auto' : 'none';
    };

    const renderArc = (instantAll = false) => {
        const geom = computeGeom();
        arcStage.style.perspective = `${geom.perspective}px`;

        ringCards.forEach((card, i) => {
            let d = (i - currentSlot) % ringSize;
            if (d > halfPos) d -= ringSize;
            if (d < -halfNeg) d += ringSize;

            const wrapped = prevOffsets[i] !== null && Math.abs(d - prevOffsets[i]) > 2;
            prevOffsets[i] = d;

            if (instantAll || wrapped) {
                card.classList.add('is-instant');
                applyCardState(card, d, geom);
                if (Math.abs(d) <= 4 && !instantAll) {
                    requestAnimationFrame(() => card.classList.remove('is-instant'));
                }
            } else {
                card.classList.remove('is-instant');
                applyCardState(card, d, geom);
            }
        });

        if (instantAll) {
            void arcTrack.offsetWidth;
            requestAnimationFrame(() => {
                ringCards.forEach((card) => card.classList.remove('is-instant'));
            });
        }

        const realIdx = ((currentSlot % realCount) + realCount) % realCount;
        updateCounter(realIdx);
    };

    const isLightboxOpen = () => Boolean(lightbox && getComputedStyle(lightbox).display !== 'none');

    const scheduleAuto = () => {
        clearTimeout(autoTimer);
        if (reducedMotion || isPaused || document.hidden) return;
        autoTimer = setTimeout(() => {
            if (!isLightboxOpen()) {
                stepArc(1, false);
            } else {
                scheduleAuto();
            }
        }, AUTO_DELAY);
    };

    const stepArc = (delta, resetByUser = true) => {
        currentSlot = (currentSlot + delta + ringSize) % ringSize;
        renderArc(false);
        if (resetByUser || !isPaused) {
            scheduleAuto();
        }
    };

    if (arcPrev) arcPrev.addEventListener('click', () => stepArc(-1, true));
    if (arcNext) arcNext.addEventListener('click', () => stepArc(1, true));

    // Pause otomatis saat hover di desktop
    if (window.matchMedia('(hover: hover)').matches) {
        const pause = () => {
            isPaused = true;
            clearTimeout(autoTimer);
        };
        const resume = () => {
            isPaused = false;
            scheduleAuto();
        };

        arcStage.addEventListener('mouseenter', pause);
        arcStage.addEventListener('mouseleave', resume);
        if (arcNav) {
            arcNav.addEventListener('mouseenter', pause);
            arcNav.addEventListener('mouseleave', resume);
        }
    }

    // Dukungan swipe kiri/kanan di HP & tablet
    let touchStartX = 0;
    let touchStartY = 0;
    arcStage.addEventListener('touchstart', (e) => {
        touchStartX = e.changedTouches[0].clientX;
        touchStartY = e.changedTouches[0].clientY;
    }, { passive: true });

    arcStage.addEventListener('touchend', (e) => {
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
            stepArc(dx < 0 ? 1 : -1, true);
        }
    }, { passive: true });

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            clearTimeout(autoTimer);
        } else if (!isPaused) {
            scheduleAuto();
        }
    });

    window.addEventListener('resize', () => {
        if (Math.abs(window.innerWidth - lastWidth) < 2) return;
        lastWidth = window.innerWidth;
        renderArc(true);
    });

    renderArc(true);
    scheduleAuto();
})();
