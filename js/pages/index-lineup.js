(function () {
    const groupsWrap = document.getElementById('lineupGroups');
    const stage = groupsWrap ? groupsWrap.closest('.lineup-stage') : null;
    const controls = document.querySelector('.lineup-controls');
    const fighterPrevBtn = document.getElementById('lineupFighterPrev');
    const fighterNextBtn = document.getElementById('lineupFighterNext');
    const groupPrevBtn = document.getElementById('lineupGroupPrev');
    const groupNextBtn = document.getElementById('lineupGroupNext');

    if (!groupsWrap) return;

    const groups = Array.from(groupsWrap.querySelectorAll('.lineup-group'));
    const totalGroups = groups.length;
    if (totalGroups === 0) return;

    const AUTO_DELAY = 5000; // Tetap auto-ganti tiap 5 detik (tanpa tampilan timer)
    const POS_CLASSES = ['pos-1', 'pos-2', 'pos-3', 'pos-4', 'pos-5', 'is-hidden-left', 'is-hidden-right'];
    const RANK_MAP = {
        'is-hidden-left': -1,
        'pos-1': 0,
        'pos-2': 1,
        'pos-3': 2,
        'pos-4': 3,
        'pos-5': 4,
        'is-hidden-right': 5
    };

    const groupCards = groups.map(g => Array.from(g.querySelectorAll('.lineup-card')));
    const groupFighterIdx = groupCards.map(cards => {
        const idx = cards.findIndex(c => c.classList.contains('pos-3'));
        return idx >= 0 ? idx : Math.floor(cards.length / 2);
    });

    let activeGroupIdx = Math.max(0, groups.findIndex(g => g.classList.contains('is-active')));
    let groupCycleCount = 0;
    let timerId = null;
    let startTime = 0;
    let remaining = AUTO_DELAY;
    let isPaused = false;

    const getCurrentRank = (card) => {
        for (const cls of POS_CLASSES) {
            if (card.classList.contains(cls)) return RANK_MAP[cls];
        }
        return null;
    };

    const getTargetClass = (idx, activeIdx, total) => {
        let diff = ((idx - activeIdx) % total + total) % total;
        if (diff > total / 2) diff -= total;
        if (diff === -2) return 'pos-1';
        if (diff === -1) return 'pos-2';
        if (diff === 0) return 'pos-3';
        if (diff === 1) return 'pos-4';
        if (diff === 2) return 'pos-5';
        return diff < 0 ? 'is-hidden-left' : 'is-hidden-right';
    };

    const renderGroup = (gIdx, animate = true) => {
        const cards = groupCards[gIdx];
        const total = cards.length;
        const activeIdx = groupFighterIdx[gIdx];

        cards.forEach((card, i) => {
            const oldRank = getCurrentRank(card);
            const nextClass = getTargetClass(i, activeIdx, total);
            const newRank = RANK_MAP[nextClass];
            const isWrap = animate && oldRank !== null && Math.abs(newRank - oldRank) > 2;

            if (isWrap) {
                card.classList.add('no-anim');
                card.classList.remove(...POS_CLASSES);
                card.classList.add(nextClass);
                card.style.opacity = '0';
                void card.offsetWidth;
                card.classList.remove('no-anim');
                card.style.opacity = '';
            } else {
                card.classList.remove(...POS_CLASSES);
                card.classList.add(nextClass);
            }

            card.setAttribute('aria-current', (gIdx === activeGroupIdx && i === activeIdx) ? 'true' : 'false');
        });
    };

    const renderVisibility = () => {
        groups.forEach((group, gIdx) => {
            const isActive = gIdx === activeGroupIdx;
            group.classList.toggle('is-active', isActive);
            group.setAttribute('aria-hidden', isActive ? 'false' : 'true');
        });
    };

    const startTimer = (ms = AUTO_DELAY) => {
        clearTimeout(timerId);
        remaining = ms;
        if (isPaused || document.hidden) {
            startTime = 0;
            return;
        }
        startTime = Date.now();
        timerId = setTimeout(handleAutoStep, remaining);
    };

    const saveRemaining = () => {
        if (startTime > 0) {
            remaining = Math.max(0, remaining - (Date.now() - startTime));
            startTime = 0;
        }
    };

    const handleAutoStep = () => {
        const cards = groupCards[activeGroupIdx];
        groupCycleCount += 1;

        // Setelah semua 5 fighter di grup ini kebagian tengah, otomatis lanjut ke grup berikutnya
        if (totalGroups > 1 && groupCycleCount >= cards.length) {
            goToGroup(activeGroupIdx + 1);
        } else {
            goToFighter(groupFighterIdx[activeGroupIdx] + 1, false);
        }
    };

    const goToFighter = (targetIdx, isManual = true) => {
        const total = groupCards[activeGroupIdx].length;
        if (total === 0) return;

        groupFighterIdx[activeGroupIdx] = ((targetIdx % total) + total) % total;
        if (isManual) groupCycleCount = 0;

        renderGroup(activeGroupIdx, true);
        startTimer(AUTO_DELAY);
    };

    const goToGroup = (targetGroupIdx) => {
        if (totalGroups <= 1) return;
        activeGroupIdx = ((targetGroupIdx % totalGroups) + totalGroups) % totalGroups;
        groupCycleCount = 0;

        const cards = groupCards[activeGroupIdx];
        groupFighterIdx[activeGroupIdx] = Math.floor(cards.length / 2);
        renderGroup(activeGroupIdx, false);
        renderVisibility();
        startTimer(AUTO_DELAY);
    };

    // Klik fighter samping -> muter ke tengah; klik fighter tengah -> buka fighters.html
    groupCards.forEach((cards, gIdx) => {
        cards.forEach((card, cIdx) => {
            card.addEventListener('click', (e) => {
                if (gIdx !== activeGroupIdx) {
                    e.preventDefault();
                    return;
                }
                if (cIdx !== groupFighterIdx[gIdx]) {
                    e.preventDefault();
                    goToFighter(cIdx, true);
                }
            });
        });
    });

    if (fighterPrevBtn) fighterPrevBtn.addEventListener('click', () => goToFighter(groupFighterIdx[activeGroupIdx] - 1, true));
    if (fighterNextBtn) fighterNextBtn.addEventListener('click', () => goToFighter(groupFighterIdx[activeGroupIdx] + 1, true));
    if (groupPrevBtn) groupPrevBtn.addEventListener('click', () => goToGroup(activeGroupIdx - 1));
    if (groupNextBtn) groupNextBtn.addEventListener('click', () => goToGroup(activeGroupIdx + 1));

    // Pause diam-diam saat hover di desktop
    if (window.matchMedia('(hover: hover)').matches) {
        const pause = () => {
            if (isPaused) return;
            isPaused = true;
            clearTimeout(timerId);
            saveRemaining();
        };
        const resume = () => {
            if (!isPaused) return;
            isPaused = false;
            startTimer(remaining > 120 ? remaining : AUTO_DELAY);
        };

        if (stage) {
            stage.addEventListener('mouseenter', pause);
            stage.addEventListener('mouseleave', resume);
        }
        if (controls) {
            controls.addEventListener('mouseenter', pause);
            controls.addEventListener('mouseleave', resume);
        }
    }

    // Pause diam-diam saat tab browser tidak aktif
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            clearTimeout(timerId);
            saveRemaining();
        } else if (!isPaused) {
            startTimer(remaining > 120 ? remaining : AUTO_DELAY);
        }
    });

    groups.forEach((_, gIdx) => renderGroup(gIdx, false));
    renderVisibility();
    startTimer(AUTO_DELAY);
})();
