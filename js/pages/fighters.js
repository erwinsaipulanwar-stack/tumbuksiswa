/**
 * ==========================================================================
 * TUMBUK SISWA — HALAMAN ROSTER FIGHTER PUBLIK (fighters.js)
 * Versi Supabase dengan live search dan modal profil.
 * ==========================================================================
 */
document.addEventListener("DOMContentLoaded", async () => {
    const rosterGrid = document.querySelector(".roster-grid");
    const searchInput = document.getElementById("fighterSearchInput");
    const searchBox = searchInput ? searchInput.closest(".fighters-search-box") : null;
    const searchClear = document.getElementById("fighterSearchClear");
    const showingLabel = document.getElementById("fightersShowingCount");
    const heroFighterCount = document.getElementById("heroFighterCount");
    const heroGymCount = document.getElementById("heroGymCount");
    const noteNum = document.getElementById("fightersNoteNum");

    if (!rosterGrid) return;

    // SVG placeholder valid (URL-encoded) bila foto fighter belum ada / gagal dimuat
    // ⚠️ PERTAHANKAN nilai data URI SVG asli dari file lokal kamu di sini
    const defaultPic =
        "[image]";

    const escapeHtml = (val) =>
        String(val ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");

    const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    // Highlight kata kunci pencarian secara aman tanpa merusak entitas HTML
    const highlightMatch = (rawText, terms) => {
        const text = String(rawText ?? "");
        if (!terms || terms.length === 0 || !text) return escapeHtml(text);

        const uniqueTerms = [...new Set(terms.filter(Boolean))].sort((a, b) => b.length - a.length);
        if (uniqueTerms.length === 0) return escapeHtml(text);

        const pattern = new RegExp(`(${uniqueTerms.map(escapeRegex).join("|")})`, "gi");
        let result = "";
        let lastIndex = 0;

        text.replace(pattern, (match, _g1, offset) => {
            result += escapeHtml(text.slice(lastIndex, offset));
            result += `<mark class="search-hl">${escapeHtml(match)}</mark>`;
            lastIndex = offset + match.length;
            return match;
        });

        result += escapeHtml(text.slice(lastIndex));
        return result;
    };

    const formatSpec = (height, weight) => {
        const parts = [];
        if (height) parts.push(`${height} CM`);
        if (weight) parts.push(`${weight} KG`);
        return parts.join(" · ");
    };

    const getSearchTerms = (query) =>
        query
            .trim()
            .toLowerCase()
            .split(/\s+/)
            .filter(Boolean);

    let allFighters = [];
    let searchQuery = "";
    let lastFocusedCard = null;
    let modalCloseTimer = null;

    // -----------------------------------------------------------------------
    // MODAL PROFIL FIGHTER (seluruh styling ada di fighters-style.css)
    // -----------------------------------------------------------------------
    function injectFighterModal() {
        if (document.getElementById("fighterProfileModal")) return;

        const modal = document.createElement("div");
        modal.id = "fighterProfileModal";
        modal.setAttribute("role", "dialog");
        modal.setAttribute("aria-modal", "true");
        modal.setAttribute("aria-labelledby", "fmNama");
        modal.innerHTML = `
            <div id="fighterModalCard">
                <div class="fm-photo-wrap">
                    <img id="fmPhoto" src="" alt="">
                </div>

                <button type="button" id="fmCloseBtn" class="fm-close-btn" aria-label="Tutup profil fighter">✕</button>

                <div class="fm-body">
                    <div class="fm-eyebrow">// FIGHTER PROFILE</div>
                    <h2 id="fmNama" class="fm-nama"></h2>
                    <p id="fmNickname" class="fm-nickname" hidden></p>

                    <div class="fm-stats-grid">
                        <div class="fm-stat-item is-full">
                            <div class="fm-stat-lbl">// GYM / SEKOLAH</div>
                            <div id="fmGym" class="fm-stat-val"></div>
                        </div>
                        <div class="fm-stat-item">
                            <div class="fm-stat-lbl">// TINGGI BADAN</div>
                            <div id="fmHeight" class="fm-stat-val"></div>
                        </div>
                        <div class="fm-stat-item">
                            <div class="fm-stat-lbl">// BERAT BADAN</div>
                            <div id="fmWeight" class="fm-stat-val"></div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        const fmPhoto = document.getElementById("fmPhoto");
        fmPhoto.addEventListener("error", () => {
            if (fmPhoto.src !== defaultPic) fmPhoto.src = defaultPic;
        });

        document.getElementById("fmCloseBtn").addEventListener("click", closeFighterModal);
        modal.addEventListener("click", (e) => {
            if (e.target === modal) closeFighterModal();
        });
    }

    function openFighterModal(fighter, triggerEl = null) {
        const modal = document.getElementById("fighterProfileModal");
        if (!modal || !fighter) return;

        clearTimeout(modalCloseTimer);
        lastFocusedCard = triggerEl;

        const fmPhoto = document.getElementById("fmPhoto");
        const fmNick = document.getElementById("fmNickname");

        fmPhoto.src = fighter.photo_url || defaultPic;
        fmPhoto.alt = fighter.nama || "Fighter";

        document.getElementById("fmNama").textContent = fighter.nama || "-";

        const nick = (fighter.nickname || "").trim();
        if (nick) {
            fmNick.textContent = `"${nick}"`;
            fmNick.hidden = false;
        } else {
            fmNick.textContent = "";
            fmNick.hidden = true;
        }

        document.getElementById("fmGym").textContent = fighter.gym || "-";
        document.getElementById("fmHeight").textContent = fighter.height ? `${fighter.height} cm` : "-";
        document.getElementById("fmWeight").textContent = fighter.weight ? `${fighter.weight} kg` : "-";

        document.body.style.overflow = "hidden";
        modal.classList.add("is-open");
        requestAnimationFrame(() => {
            modal.classList.add("is-visible");
            document.getElementById("fmCloseBtn").focus();
        });
    }

    function closeFighterModal() {
        const modal = document.getElementById("fighterProfileModal");
        if (!modal || !modal.classList.contains("is-open")) return;

        modal.classList.remove("is-visible");
        document.body.style.overflow = "";

        clearTimeout(modalCloseTimer);
        modalCloseTimer = setTimeout(() => {
            modal.classList.remove("is-open");
            if (lastFocusedCard && document.body.contains(lastFocusedCard)) {
                lastFocusedCard.focus();
            }
            lastFocusedCard = null;
        }, 230);
    }

    // -----------------------------------------------------------------------
    // STATE & STATS
    // -----------------------------------------------------------------------
    function renderState(title, desc, options = {}) {
        const { isError = false, showReset = false } = options;
        rosterGrid.innerHTML = `
            <div class="fighters-state-box ${isError ? "is-error" : ""}">
                <h3 class="fighters-state-title">${escapeHtml(title)}</h3>
                <p class="fighters-state-desc">${escapeHtml(desc)}</p>
                ${showReset ? `<button type="button" class="fighters-reset-btn" id="fightersResetBtn">RESET PENCARIAN</button>` : ""}
            </div>
        `;

        const resetBtn = document.getElementById("fightersResetBtn");
        if (resetBtn) {
            resetBtn.addEventListener("click", resetFilters);
        }
    }

    function updateHeroStats(fighters) {
        const total = fighters.length;
        const uniqueGyms = new Set(
            fighters
                .map((f) => (f.gym || "").trim().toLowerCase())
                .filter(Boolean)
        ).size;

        if (heroFighterCount) heroFighterCount.textContent = String(total);
        if (heroGymCount) heroGymCount.textContent = String(uniqueGyms);
        if (noteNum) noteNum.textContent = String(total);
    }

    function updateSearchUi() {
        const hasVal = searchQuery.length > 0;
        if (searchBox) searchBox.classList.toggle("has-value", hasVal);
        if (searchClear) searchClear.hidden = !hasVal;
    }

    function resetFilters() {
        searchQuery = "";
        if (searchInput) searchInput.value = "";
        updateSearchUi();
        applyFilters(true);
        if (searchInput) searchInput.focus();
    }

    // -----------------------------------------------------------------------
    // RENDER ROSTER
    // -----------------------------------------------------------------------
    function applyFilters(instant = false) {
        const terms = getSearchTerms(searchQuery);
        const filtered = allFighters.filter((f) => {
            if (terms.length === 0) return true;
            return terms.every((term) => f._searchText.includes(term));
        });

        rosterGrid.classList.toggle("is-instant", instant);

        if (showingLabel) {
            if (allFighters.length === 0) {
                showingLabel.textContent = "0 FIGHTER";
            } else if (terms.length > 0) {
                showingLabel.textContent = `${filtered.length} HASIL UNTUK "${searchQuery.trim().toUpperCase()}"`;
            } else {
                showingLabel.textContent = `${filtered.length} FIGHTER TERDAFTAR`;
            }
        }

        if (allFighters.length === 0) {
            renderState(
                "Belum Ada Fighter",
                "Daftar atlet Tumbuk Siswa akan segera ditampilkan di sini."
            );
            return;
        }

        if (filtered.length === 0) {
            const desc = `Tidak ada fighter yang cocok dengan pencarian "${searchQuery.trim()}". Coba kata kunci nama, nickname, atau gym lain.`;
            renderState("Fighter Tidak Ditemukan", desc, { showReset: true });
            return;
        }

        rosterGrid.innerHTML = filtered
            .map((f, idx) => {
                const spec = formatSpec(f.height, f.weight);
                const nick = (f.nickname || "").trim();
                const delay = Math.min(idx * 35, 350);

                return `
                    <article
                        class="fighter-card"
                        data-fighter-idx="${f._idx}"
                        style="--card-delay: ${delay}ms;"
                        role="button"
                        tabindex="0"
                        aria-label="Lihat profil ${escapeHtml(f.nama || "Fighter")}"
                    >
                        <div class="fighter-photo">
                            <img src="${escapeHtml(f.photo_url || defaultPic)}" alt="${escapeHtml(f.nama || "Fighter")}" loading="lazy">
                            ${spec ? `<span class="fighter-spec-badge">${escapeHtml(spec)}</span>` : ""}
                        </div>

                        <div class="fighter-details">
                            ${nick ? `<span class="fighter-nick">&ldquo;${highlightMatch(nick, terms)}&rdquo;</span>` : ""}
                            <h2>${highlightMatch(f.nama || "-", terms)}</h2>
                            <p class="school">${highlightMatch(f.gym || "-", terms)}</p>
                            <div class="fighter-cta-row" aria-hidden="true">
                                <span>LIHAT PROFIL</span>
                                <span class="fighter-cta-arrow">→</span>
                            </div>
                        </div>
                    </article>
                `;
            })
            .join("");

        // Pasang fallback gambar & handler klik / keyboard
        rosterGrid.querySelectorAll(".fighter-photo img").forEach((img) => {
            img.addEventListener(
                "error",
                () => {
                    if (img.src !== defaultPic) img.src = defaultPic;
                },
                { once: true }
            );
        });

        rosterGrid.querySelectorAll(".fighter-card[data-fighter-idx]").forEach((card) => {
            const open = () => {
                const idx = parseInt(card.getAttribute("data-fighter-idx"), 10);
                const fighter = allFighters[idx];
                if (fighter) openFighterModal(fighter, card);
            };

            card.addEventListener("click", open);
            card.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    open();
                }
            });
        });
    }

    // -----------------------------------------------------------------------
    // EVENT LISTENER SEARCH & KEYBOARD SHORTCUT
    // -----------------------------------------------------------------------
    if (searchInput) {
        searchInput.addEventListener("input", () => {
            searchQuery = searchInput.value;
            updateSearchUi();
            applyFilters(true);
        });
    }

    if (searchClear) {
        searchClear.addEventListener("click", () => {
            searchQuery = "";
            if (searchInput) {
                searchInput.value = "";
                searchInput.focus();
            }
            updateSearchUi();
            applyFilters(true);
        });
    }

    document.addEventListener("keydown", (e) => {
        const modal = document.getElementById("fighterProfileModal");
        const isModalOpen = modal && modal.classList.contains("is-open");

        if (e.key === "Escape") {
            if (isModalOpen) {
                closeFighterModal();
            } else if (searchInput && document.activeElement === searchInput && searchQuery.length > 0) {
                searchQuery = "";
                searchInput.value = "";
                updateSearchUi();
                applyFilters(true);
            }
            return;
        }

        // Shortcut "/" untuk langsung fokus ke kolom search (saat tidak mengetik di input)
        if (
            e.key === "/" &&
            !isModalOpen &&
            searchInput &&
            document.activeElement !== searchInput &&
            !["INPUT", "TEXTAREA", "SELECT"].includes((document.activeElement?.tagName || "").toUpperCase())
        ) {
            e.preventDefault();
            searchInput.focus();
        }
    });

    // -----------------------------------------------------------------------
    // INIT & FETCH SUPABASE
    // -----------------------------------------------------------------------
    injectFighterModal();
    updateSearchUi();

    if (typeof sb === "undefined") {
        if (showingLabel) showingLabel.textContent = "KONEKSI GAGAL";
        renderState("Gagal Memuat Roster", "Koneksi ke server arena belum tersedia. Silakan muat ulang halaman.", { isError: true });
        return;
    }

    try {
        const { data, error } = await sb
            .from("fighters")
            .select("*")
            .order("created_at", { ascending: false });

        if (error) {
            console.error("Gagal memuat roster:", error);
            if (showingLabel) showingLabel.textContent = "GAGAL MEMUAT";
            renderState("Gagal Memuat Roster", "Terjadi kendala saat mengambil daftar atlet dari arena.", { isError: true });
            return;
        }

        allFighters = (data || []).map((f, idx) => ({
            ...f,
            _idx: idx,
            _searchText: [f.nama, f.nickname, f.gym]
                .filter(Boolean)
                .join(" ")
                .toLowerCase()
        }));

        updateHeroStats(allFighters);
        applyFilters(false);
    } catch (err) {
        console.error("Kesalahan memuat roster:", err);
        if (showingLabel) showingLabel.textContent = "GAGAL MEMUAT";
        renderState("Gagal Memuat Roster", "Terjadi kendala jaringan saat mengambil daftar atlet.", { isError: true });
    }
});
