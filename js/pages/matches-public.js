/**
 * ==========================================================================
 * TUMBUK SISWA — HALAMAN FIGHT CARD PUBLIK (matches-public.js)
 * Versi Supabase. Join langsung ke tabel fighters lewat foreign key.
 * ==========================================================================
 */
document.addEventListener("DOMContentLoaded", async () => {
    const wrapper = document.getElementById("fight-cards-wrapper");
    const tabsWrap = document.getElementById("matchesFilterTabs");
    const showingLabel = document.getElementById("matchesShowingCount");
    const heroBoutCount = document.getElementById("heroBoutCount");
    const heroClassCount = document.getElementById("heroClassCount");

    if (!wrapper) return;

    // SVG placeholder valid (URL-encoded) bila foto fighter belum ada / gagal dimuat
    const defaultPic =
        "[image]";

    const escapeHtml = (val) =>
        String(val ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");

    const normalizeFighter = (fighter) => {
        const obj = Array.isArray(fighter) ? fighter[0] : fighter;
        return obj || { nama: "-", gym: "Unknown Gym", photo_url: "" };
    };

    const getStatusClass = (statusText, titleText) => {
        const combined = `${statusText} ${titleText}`.toUpperCase();
        if (combined.includes("LIVE")) return "is-live";
        if (combined.includes("SELESAI") || combined.includes("DONE") || combined.includes("FINISH") || combined.includes("COMPLETE")) {
            return "is-done";
        }
        if (combined.includes("MAIN")) return "is-main";
        return "";
    };

    const isMainEvent = (statusText, titleText) => {
        const combined = `${statusText} ${titleText}`.toUpperCase();
        return combined.includes("MAIN EVENT") || combined === "MAIN";
    };

    const renderState = (title, desc, isError = false) => {
        wrapper.innerHTML = `
            <div class="matches-state-box ${isError ? "is-error" : ""}">
                <h3 class="matches-state-title">${escapeHtml(title)}</h3>
                <p class="matches-state-desc">${escapeHtml(desc)}</p>
            </div>
        `;
    };

    const bindImageFallbacks = () => {
        wrapper.querySelectorAll("img").forEach((img) => {
            img.addEventListener("error", () => {
                if (img.src !== defaultPic) {
                    img.src = defaultPic;
                }
            }, { once: true });
        });
    };

    let allMatches = [];
    let activeFilter = "ALL";

    const renderFightCards = (matches) => {
        if (!matches || matches.length === 0) {
            if (showingLabel) showingLabel.textContent = "0 MATCH";
            renderState(
                "Belum Ada Fight Card",
                activeFilter === "ALL"
                    ? "Daftar pertandingan Vol.5 akan diumumkan segera. Pantau terus halaman ini dan media sosial Tumbuk Siswa."
                    : `Belum ada pertandingan di kelas ${activeFilter}.`
            );
            return;
        }

        if (showingLabel) {
            showingLabel.textContent =
                activeFilter === "ALL"
                    ? `${matches.length} MATCH TERJADWAL`
                    : `${matches.length} MATCH · ${activeFilter.toUpperCase()}`;
        }

        const html = matches
            .map((match, idx) => {
                const redFighter = normalizeFighter(match.red);
                const blueFighter = normalizeFighter(match.blue);

                const boutNum = String(match._boutNum).padStart(2, "0");
                const rawTitle = (match.title || "").trim();
                const rawStatus = (match.status || "").trim();
                const rawWeight = (match.weight_class || "").trim();

                const statusClass = getStatusClass(rawStatus, rawTitle);
                const mainClass = isMainEvent(rawStatus, rawTitle) ? "is-main" : "";
                const delay = Math.min(idx * 70, 420);

                return `
                    <article class="fight-card-poster ${mainClass}" style="--card-delay: ${delay}ms;">
                        <div class="poster-media-grid">
                            <div class="poster-side red-side">
                                <div class="poster-img-wrap">
                                    <img src="${escapeHtml(redFighter.photo_url || defaultPic)}" alt="${escapeHtml(redFighter.nama)}" loading="lazy">
                                    <div class="poster-fade"></div>
                                </div>
                                <span class="corner-tag">RED CORNER</span>
                            </div>

                            <div class="poster-side blue-side">
                                <div class="poster-img-wrap">
                                    <img src="${escapeHtml(blueFighter.photo_url || defaultPic)}" alt="${escapeHtml(blueFighter.nama)}" loading="lazy">
                                    <div class="poster-fade"></div>
                                </div>
                                <span class="corner-tag">BLUE CORNER</span>
                            </div>
                        </div>

                        <div class="poster-topbar">
                            <div class="poster-bout-group">
                                <span class="poster-bout-num">BOUT ${boutNum}</span>
                                ${rawTitle ? `<span class="poster-title-label">${escapeHtml(rawTitle)}</span>` : ""}
                            </div>
                            ${rawStatus ? `<span class="poster-status ${statusClass}">${escapeHtml(rawStatus)}</span>` : ""}
                        </div>

                        <div class="poster-center">
                            ${rawWeight ? `<span class="poster-weight">${escapeHtml(rawWeight)}</span>` : ""}

                            <div class="poster-matchup">
                                <div class="fighter-block is-red">
                                    <h3 class="fighter-name">${escapeHtml(redFighter.nama || "-")}</h3>
                                    <span class="fighter-gym">${escapeHtml(redFighter.gym || "-")}</span>
                                </div>

                                <div class="vs-mark" aria-hidden="true">VS</div>

                                <div class="fighter-block is-blue">
                                    <h3 class="fighter-name">${escapeHtml(blueFighter.nama || "-")}</h3>
                                    <span class="fighter-gym">${escapeHtml(blueFighter.gym || "-")}</span>
                                </div>
                            </div>
                        </div>
                    </article>
                `;
            })
            .join("");

        wrapper.innerHTML = html;
        bindImageFallbacks();
    };

    const buildFilterTabs = (matches) => {
        if (!tabsWrap) return;

        const classes = [...new Set(
            matches
                .map((m) => (m.weight_class || "").trim())
                .filter(Boolean)
        )];

        if (heroClassCount) {
            heroClassCount.textContent = classes.length > 0 ? String(classes.length) : "—";
        }

        // Tampilkan tab filter hanya jika ada lebih dari 1 kelas tanding
        if (classes.length <= 1) {
            tabsWrap.innerHTML = "";
            return;
        }

        const options = ["ALL", ...classes];
        tabsWrap.innerHTML = options
            .map((opt) => {
                const label = opt === "ALL" ? "SEMUA" : opt;
                const active = opt === activeFilter;
                return `
                    <button
                        type="button"
                        class="matches-filter-btn ${active ? "is-active" : ""}"
                        data-filter="${escapeHtml(opt)}"
                        role="tab"
                        aria-selected="${active ? "true" : "false"}"
                    >
                        ${escapeHtml(label)}
                    </button>
                `;
            })
            .join("");

        tabsWrap.querySelectorAll(".matches-filter-btn").forEach((btn) => {
            btn.addEventListener("click", () => {
                activeFilter = btn.dataset.filter || "ALL";
                tabsWrap.querySelectorAll(".matches-filter-btn").forEach((b) => {
                    const isActive = b === btn;
                    b.classList.toggle("is-active", isActive);
                    b.setAttribute("aria-selected", isActive ? "true" : "false");
                });

                const filtered =
                    activeFilter === "ALL"
                        ? allMatches
                        : allMatches.filter((m) => (m.weight_class || "").trim() === activeFilter);
                renderFightCards(filtered);
            });
        });
    };

    if (typeof sb === "undefined") {
        if (showingLabel) showingLabel.textContent = "KONEKSI GAGAL";
        renderState("Gagal Memuat Jadwal", "Koneksi ke server arena belum tersedia. Silakan muat ulang halaman.", true);
        return;
    }

    try {
        // Join langsung ke fighters lewat foreign key fighter_red & fighter_blue
        const { data, error } = await sb
            .from("matches")
            .select(`
                id, title, weight_class, status, match_order,
                red:fighter_red ( nama, gym, photo_url ),
                blue:fighter_blue ( nama, gym, photo_url )
            `)
            .order("match_order", { ascending: true });

        if (error) {
            console.error("Gagal memuat fight card:", error);
            if (showingLabel) showingLabel.textContent = "GAGAL MEMUAT";
            renderState("Gagal Memuat Jadwal", "Terjadi kendala saat mengambil data fight card dari arena.", true);
            return;
        }

        allMatches = (data || []).map((match, idx) => ({
            ...match,
            _boutNum: idx + 1
        }));

        if (heroBoutCount) {
            heroBoutCount.textContent = String(allMatches.length);
        }

        buildFilterTabs(allMatches);
        renderFightCards(allMatches);
    } catch (err) {
        console.error("Kesalahan memuat fight card:", err);
        if (showingLabel) showingLabel.textContent = "GAGAL MEMUAT";
        renderState("Gagal Memuat Jadwal", "Terjadi kendala jaringan saat mengambil data fight card.", true);
    }
});
