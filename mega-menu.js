
document.addEventListener("DOMContentLoaded", () => {
    const catalog = document.querySelector(".header__catalog");
    const trigger = document.querySelector(".header__catalog-trigger");
    const menu = document.querySelector(".catalog-mega-menu");

    if (!catalog || !trigger || !menu) {
        console.error("Не найдены элементы меню каталога");
        return;
    }

    trigger.addEventListener("click", () => {
        const isOpen = catalog.classList.toggle("is-open");

        trigger.setAttribute("aria-expanded", String(isOpen));

    });

    document.addEventListener("click", (event) => {
        if (!catalog.contains(event.target)) {
            catalog.classList.remove("is-open");
            trigger.setAttribute("aria-expanded", "false");
        }
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            catalog.classList.remove("is-open");
            trigger.setAttribute("aria-expanded", "false");
        }
    });

    menu.addEventListener("click", event => {
        if (event.target.closest("a")) {
            catalog.classList.remove("is-open");
            trigger.setAttribute("aria-expanded", "false");
        }
    });

    GIKI.products().then(products => {
        const all = menu.querySelector(".catalog-mega-menu__all");
        for (const link of menu.querySelectorAll(".catalog-mega-menu__categories a:not(.catalog-mega-menu__all)")) {
            link.remove();
        }
        for (const category of new Set(products.map(product => product.category).filter(Boolean))) {
            const link = document.createElement("a");
            link.href = `/catalog.html?category=${encodeURIComponent(category)}`;
            link.textContent = GIKI.categoryLabel(category);
            all.before(link);
        }
    }).catch(() => {});

    const search = document.getElementById("product-search");
    search?.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.isComposing) {
            location.href = `/catalog.html?q=${encodeURIComponent(search.value.trim())}`;
        }
    });
});
