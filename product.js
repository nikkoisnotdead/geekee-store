(async () => {
    const byId = id => document.getElementById(id);
    const status = byId("product-status");
    const productId = new URLSearchParams(location.search).get("id");
    let product;
    try {
        const products = await GIKI.products();
        product = products.find(item => String(item.id) === productId);
    } catch (error) {
        status.textContent = `${GIKI.t("errors")} ${error.message}`;
        return;
    }
    status.hidden = true;
    if (!product) {
        byId("product-breadcrumb").textContent = GIKI.t("productNotFound");
        byId("product-not-found").hidden = false;
        return;
    }
    byId("product-layout").hidden = false;

    document.title = `${product.name} — ГИКИ`;

    document.getElementById("product-breadcrumb").textContent = product.name;
    document.getElementById("product-title").textContent = product.name;
    document.getElementById("product-price").textContent = GIKI.money(product.price_minor);
    document.getElementById("product-description").textContent = product.description;
    const labels = { "product-add": "addCart", "product-buy": "buyNow", "product-favorite": "favorite", "product-availability": product.available > 0 ? "available" : "unavailable" };
    Object.entries(labels).forEach(([id, key]) => byId(id).textContent = GIKI.t(key));

    for (const tab of ["delivery", "size", "care", "materials", "information"]) {
        const text = byId(`product-${tab}`);
        text.textContent = product.tabs?.[tab] || "";
        text.closest("details").hidden = !text.textContent.trim();
    }

    const add = byId("product-add");
    const buy = byId("product-buy");
    const cartStatus = byId("product-cart-status");
    const inStock = product.available > 0;
    add.disabled = buy.disabled = !inStock;
    byId("product-availability").textContent = GIKI.t(inStock ? "available" : "unavailable");
    add.addEventListener("click", () => {
        GIKI.cart.add(product)
            .then(added => { cartStatus.textContent = added ? GIKI.t("productAdded") : GIKI.t("cartBlocked"); })
            .catch(error => { cartStatus.textContent = error.message; });
    });
    buy.addEventListener("click", () => {
        location.href = `/checkout.html?mode=buy&id=${encodeURIComponent(product.id)}`;
    });

    const favorite = byId("product-favorite");
    const favoriteStatus = byId("product-favorite-status");
    function syncFavorite() {
        try {
            const saved = GIKI.favorites.read().includes(product.id);
            favorite.setAttribute("aria-pressed", String(saved));
            return saved;
        } catch {
            favoriteStatus.textContent = GIKI.favorites.storageError;
            return null;
        }
    }
    favorite.addEventListener("click", () => {
        const saved = syncFavorite();
        if (saved === null) return;
        try {
            GIKI.favorites.set(product.id, !saved);
            syncFavorite();
            favoriteStatus.textContent = saved ? GIKI.t("favoriteRemoved") : GIKI.t("favoriteAdded");
        } catch {
            favoriteStatus.textContent = GIKI.favorites.storageError;
        }
    });
    window.addEventListener("storage", event => {
        if (event.key === GIKI.favorites.key || event.key === null) syncFavorite();
    });
    window.addEventListener("pageshow", syncFavorite);
    syncFavorite();

    const mainImages = document.getElementById("product-main-images");
    const thumbnails = document.getElementById("product-thumbnails");

    const images = product.images.map(GIKI.imagePath).filter(Boolean);

    if (images.length === 0) {

        mainImages.textContent = "Фотографии товара пока не добавлены.";

    } else {

        images.forEach((image, index) => {

            const img = document.createElement("img");

            img.src = image;
            img.alt = `${product.name}, вид ${index + 1}`;
            img.className = "product-gallery__main-image";

            if (index === 0) {
                img.classList.add("is-active");
            }

            mainImages.appendChild(img);


            const thumbnail = document.createElement("button");

            thumbnail.type = "button";
            thumbnail.className = "product-gallery__thumbnail";
            thumbnail.setAttribute(
                "aria-label",
                `Показать фотографию ${index + 1}`
            );
            thumbnail.setAttribute(
                "aria-pressed",
                String(index === 0)
            );

            if (index === 0) {
                thumbnail.classList.add("is-active");
            }

            const thumbnailImage = document.createElement("img");

            thumbnailImage.src = image;
            thumbnailImage.alt = "";

            thumbnail.appendChild(thumbnailImage);

            thumbnail.addEventListener("click", () => {

                mainImages.querySelectorAll(".product-gallery__main-image")
                    .forEach((item, itemIndex) => {
                        item.classList.toggle("is-active", itemIndex === index);
                    });

                thumbnails.querySelectorAll(".product-gallery__thumbnail")
                    .forEach((item, itemIndex) => {
                        const isActive = itemIndex === index;

                        item.classList.toggle("is-active", isActive);
                        item.setAttribute("aria-pressed", String(isActive));
                    });

            });

            thumbnails.appendChild(thumbnail);

        });

        if (images.length <= 1) {
            thumbnails.hidden = true;
        }

    }

})();
