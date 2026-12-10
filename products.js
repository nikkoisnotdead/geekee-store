let catalogRequest;
let catalogLanguage;

GIKI.products = function () {
    const lang = GIKI.lang?.() || "ru";
    if (!catalogRequest || catalogLanguage !== lang) {
        catalogLanguage = lang;
        catalogRequest = GIKI.request(`/api/products?lang=${encodeURIComponent(lang)}`).then(products => {
            if (!Array.isArray(products)) throw new Error("Сервер не вернул список товаров.");
            return products.filter(product => product.active);
        }).catch(error => {
            catalogRequest = undefined;
            throw error;
        });
    }
    return catalogRequest;
};

GIKI.categoryLabel = function (category) {
    return new Map([
        ["bracelets", GIKI.t?.("bracelets") || "Браслеты"], ["chains", GIKI.t?.("chains") || "Цепи"],
        ["rings", GIKI.t?.("rings") || "Кольца"], ["necklaces", GIKI.t?.("necklaces") || "Колье"],
        ["accessories", GIKI.t?.("accessories") || "Аксессуары"]
    ]).get(category) || category;
};

GIKI.productLink = id => `/product.html?id=${encodeURIComponent(id)}`;

GIKI.imagePath = function (path) {
    if (typeof path !== "string" || !path.trim()) return "";
    try {
        const url = new URL(path, `${location.origin}/`);
        return url.origin === location.origin && /^https?:$/.test(url.protocol)
            ? url.pathname + url.search : "";
    } catch {
        return "";
    }
};
