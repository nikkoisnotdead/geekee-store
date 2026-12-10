(() => {
    const key = "giki-favorites-v1", storageError = "Не удалось открыть или сохранить избранное. Проверьте настройки браузера.";
    function read() { try { const ids = JSON.parse(localStorage.getItem(key)); return Array.isArray(ids) ? [...new Set(ids.filter(id => Number.isSafeInteger(id) && id > 0))] : []; } catch { return []; } }
    function set(id, saved) { const ids = new Set(read()); saved ? ids.add(Number(id)) : ids.delete(Number(id)); localStorage.setItem(key, JSON.stringify([...ids])); }
    GIKI.favorites = { read, set, storageError, key };
    const list = document.getElementById("favorites-list"); if (!list) return;
    const status = document.getElementById("favorites-status"), retry = document.getElementById("favorites-retry");
    const text = (tag, value, className = "") => { const node = document.createElement(tag); node.textContent = value; node.className = className; return node; };
    function card(id, product) {
        const node = text("article", "", "catalog-page__card favorite-card"), info = text("div", "", "catalog-page__info"), name = product?.name || GIKI.t("productNotFound");
        const title = text("h2", name, "catalog-page__name");
        if (product) { const href = GIKI.productLink(id), src = product.images.map(GIKI.imagePath).find(Boolean); if (src) { const imageLink = text("a", "", "catalog-page__image-link"); imageLink.href = href; const image = text("img", "", "catalog-page__image"); Object.assign(image, { src, alt: name, loading: "lazy" }); imageLink.append(image); node.append(imageLink); } const link = text("a", name); link.href = href; title.replaceChildren(link); info.append(title, text("p", GIKI.money(product.price_minor), "catalog-page__price")); if (!product.available) info.append(text("p", GIKI.t("unavailable"))); } else info.append(title);
        const remove = text("button", GIKI.t("favoriteRemove"), "flow-button"); remove.type = "button"; remove.addEventListener("click", () => { try { set(id, false); node.remove(); status.textContent = list.childElementCount ? GIKI.t("favoriteRemoved") : GIKI.t("favoritesEmpty"); } catch { status.textContent = storageError; } }); info.append(remove); node.append(info); return node;
    }
    async function render(refresh = false) { list.replaceChildren(); retry.hidden = true; const ids = read(); if (!ids.length) { status.textContent = GIKI.t("favoritesEmpty"); return; } status.textContent = GIKI.t("loading"); try { const products = refresh ? await GIKI.request(`/api/products?lang=${GIKI.lang?.() || "ru"}`) : await GIKI.products(); const active = new Map(products.filter(product => product.active).map(product => [Number(product.id), product])); list.replaceChildren(...ids.map(id => card(id, active.get(Number(id))))); status.textContent = ""; } catch (error) { status.textContent = error.message; retry.hidden = false; } }
    retry.addEventListener("click", () => render(true)); window.addEventListener("storage", event => { if (event.key === key || event.key === null) render(true); }); render();
})();
