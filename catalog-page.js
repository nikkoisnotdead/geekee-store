
const grid = document.querySelector("#catalog-page-grid");
const count = document.querySelector("#catalog-count");
const empty = document.querySelector("#catalog-empty");
const search = document.querySelector("#catalog-search");

if (!grid || !window.GIKI_PRODUCTS) {
    console.error("Не удалось загрузить каталог или товары");
} else {
    const products = Object.values(window.GIKI_PRODUCTS);

    function renderProducts(items) {
        grid.innerHTML = "";

        count.textContent = `${items.length} ТОВАРА`;

        empty.hidden = items.length !== 0;

        items.forEach(product => {
            const card = document.createElement("article");
            card.className = "catalog-page__card";

            const link = document.createElement("a");
            link.className = "catalog-page__image-link";
            link.href = `product.html?id=${product.id}`;

            const image = document.createElement("img");
            image.className = "catalog-page__image";
            image.src = product.images[0];
            image.alt = product.name;
            image.loading = "lazy";

            link.appendChild(image);

            const info = document.createElement("div");
            info.className = "catalog-page__info";

            const name = document.createElement("h2");
            name.className = "catalog-page__name";
            name.textContent = product.name;

            const price = document.createElement("p");
            price.className = "catalog-page__price";
            price.textContent = product.price;

            info.append(name, price);
            card.append(link, info);

            grid.appendChild(card);
        });
    }

    renderProducts(products);

    if (search) {
        search.addEventListener("input", () => {
            const query = search.value.trim().toLowerCase();

            const filtered = products.filter(product =>
                product.name.toLowerCase().includes(query)
            );

            renderProducts(filtered);
        });
    }
}
