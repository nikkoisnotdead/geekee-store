const grid = document.querySelector("#catalog-page-grid");
const count = document.querySelector("#catalog-count");
const empty = document.querySelector("#catalog-empty");
const search = document.querySelector("#catalog-search");
const categoriesContainer = document.querySelector("#catalog-categories");
const sortContainer = document.querySelector("#catalog-sort");
const discoverButton = document.querySelector("#catalog-discover");
const resetButton = document.querySelector("#catalog-reset");
const sortTrigger = sortContainer?.querySelector(".catalog-sort__trigger");
const sortLabel = sortContainer?.querySelector(".catalog-sort__label");
const sortMenu = sortContainer?.querySelector(".catalog-sort__menu");
let activeSort = "newest";

(async () => {
    count.textContent = GIKI.t("loading");
    let products;
    try { products = await GIKI.products(); } catch (error) { count.textContent = `${GIKI.t("errors")} ${error.message}`; return; }
    const requestedCategory = new URLSearchParams(location.search).get("category");
    let activeCategory = requestedCategory || "";
    const sortNames = { newest: "newest", oldest: "oldest", "price-asc": "priceAsc", "price-desc": "priceDesc" };
    function createCategoryButton(category, title) {
        const button = document.createElement("button");
        button.type = "button"; button.className = "catalog-category"; button.textContent = title;
        button.classList.toggle("is-active", category === activeCategory); button.setAttribute("aria-pressed", String(category === activeCategory));
        button.addEventListener("click", () => { activeCategory = category; const url = new URL(location.href); category ? url.searchParams.set("category", category) : url.searchParams.delete("category"); history.replaceState({}, "", url); renderCategories(); applyFilters(); });
        return button;
    }
    function renderCategories() {
        const categories = [...new Map(products.map(product => [product.category, product.category_label || product.category]).filter(([code]) => code)).entries()];
        categoriesContainer.replaceChildren(createCategoryButton("", GIKI.t("allProducts")));
        categories.forEach(([category, label]) => categoriesContainer.append(createCategoryButton(category, String(label).toUpperCase())));
    }
    const productLabel = category => products.find(product => product.category === category)?.category_label || GIKI.categoryLabel(category);
    function sortProducts(items) {
        return [...items].sort((a, b) => activeSort === "newest" ? Number(b.id) - Number(a.id) : activeSort === "oldest" ? Number(a.id) - Number(b.id) : activeSort === "price-asc" ? a.price_minor - b.price_minor : b.price_minor - a.price_minor);
    }
    function renderProducts(items) {
        grid.replaceChildren(); count.textContent = `${items.length} ${items.length === 1 ? GIKI.t("product") : items.length < 5 ? GIKI.t("productFew") : GIKI.t("products")}`; empty.hidden = items.length !== 0;
        items.forEach(product => {
            const card = document.createElement("article"); card.className = "catalog-page__card";
            const link = document.createElement("a"); link.className = "catalog-page__image-link"; link.href = GIKI.productLink(product.id); link.setAttribute("aria-label", product.name);
            product.images.map(GIKI.imagePath).filter(Boolean).slice(0, 2).forEach((src, index) => { const image = document.createElement("img"); image.className = index ? "catalog-page__image catalog-page__image--hover" : "catalog-page__image"; image.src = src; image.alt = product.name; image.loading = "lazy"; link.append(image); });
            const info = document.createElement("div"); info.className = "catalog-page__info"; const name = document.createElement("h2"); name.className = "catalog-page__name"; name.textContent = product.name; const price = document.createElement("p"); price.className = "catalog-page__price"; price.textContent = GIKI.money(product.price_minor); info.append(name, price); card.append(link, info);
            if (product.available === 0) { const notice = document.createElement("span"); notice.className = "catalog-page__stock-notice"; notice.textContent = GIKI.t("unavailable"); card.append(notice); }
            grid.append(card);
        });
    }
    function applyFilters() { const query = search?.value.trim().toLowerCase() || ""; const filtered = sortProducts(products.filter(product => (!activeCategory || product.category === activeCategory) && product.name.toLowerCase().includes(query))); discoverButton.disabled = !filtered.some(product => product.available > 0); renderProducts(filtered); resetButton.hidden = !activeCategory && !query && activeSort === "newest"; }
    function closeSortMenu() { if (sortMenu) { sortMenu.hidden = true; sortContainer.classList.remove("is-open"); sortTrigger.setAttribute("aria-expanded", "false"); } }
    sortTrigger?.addEventListener("click", event => { event.stopPropagation(); const open = !sortMenu.hidden; sortMenu.hidden = open; sortContainer.classList.toggle("is-open", !open); sortTrigger.setAttribute("aria-expanded", String(!open)); });
    sortMenu?.addEventListener("click", event => { const button = event.target.closest("[data-sort]"); if (!button) return; activeSort = button.dataset.sort; sortLabel.textContent = GIKI.t(sortNames[activeSort]).toUpperCase(); sortMenu.querySelectorAll("[data-sort]").forEach(item => item.classList.toggle("is-active", item === button)); closeSortMenu(); applyFilters(); });
    document.addEventListener("click", event => { if (!sortContainer?.contains(event.target)) closeSortMenu(); });
    search?.addEventListener("input", applyFilters);
    discoverButton?.addEventListener("click", () => { const available = products.filter(product => product.available > 0); if (available.length) location.assign(GIKI.productLink(available[Math.floor(Math.random() * available.length)].id)); });
    resetButton?.addEventListener("click", () => { activeCategory = ""; activeSort = "newest"; search.value = ""; sortLabel.textContent = GIKI.t("newest").toUpperCase(); renderCategories(); applyFilters(); closeSortMenu(); });
    renderCategories(); applyFilters();
})();
