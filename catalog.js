(async () => {
    const catalog = document.querySelector(".catalog__grid"), status = document.querySelector("#home-catalog-status");
    try {
        const products = await GIKI.products();
        if (!products.length) { status.textContent = GIKI.t("nothingFound"); return; }
        products.slice(0, 8).forEach(product => {
            const card = document.createElement("article"); card.className = "product-card";
            const link = document.createElement("a"); link.className = "product-card__image-link"; link.href = GIKI.productLink(product.id); link.setAttribute("aria-label", product.name);
            product.images.map(GIKI.imagePath).filter(Boolean).slice(0, 4).forEach((src, index) => { const image = document.createElement("img"); image.src = src; image.alt = product.name; image.className = "product-card__photo"; image.loading = "lazy"; if (!index) image.classList.add("is-active"); link.append(image); });
            if (product.images.length >= 4) link.classList.add("product-card__image-link--cycle");
            const info = document.createElement("div"); info.className = "product-card__info"; const name = document.createElement("h3"); name.className = "product-card__name"; name.textContent = product.name; const price = document.createElement("p"); price.className = "product-card__price"; price.textContent = GIKI.money(product.price_minor); info.append(name, price); card.append(link, info); catalog.append(card);
        });
        status.hidden = true; catalog.hidden = false;
    } catch (error) { status.textContent = `${GIKI.t("errors")} ${error.message}`; }
})();
