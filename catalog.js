
const catalog = document.querySelector(".catalog__grid");

if (!catalog || !window.GIKI_PRODUCTS) {
    console.error("Каталог или товары не найдены");
} else {
    const products = Object.values(window.GIKI_PRODUCTS);

    catalog.innerHTML = "";

    products.forEach(product => {
        const card = document.createElement("article");
        card.className = "product-card";

        // Ссылка и фотографии товара
        const imageLink = document.createElement("a");
        imageLink.className = "product-card__image-link";
        imageLink.href = `product.html?id=${product.id}`;

        product.images.forEach((src, index) => {
            const image = document.createElement("img");

            image.src = src;
            image.alt = product.name;
            image.className = "product-card__photo";
            image.loading = "lazy";

            if (index === 0) {
                image.classList.add("is-active");
            }

            imageLink.appendChild(image);
        });

        // Название и цена
        const info = document.createElement("div");
        info.className = "product-card__info";

        const name = document.createElement("h3");
        name.className = "product-card__name";
        name.textContent = product.name;

        const price = document.createElement("p");
        price.className = "product-card__price";
        price.textContent = product.price;

        info.append(name, price);

        card.append(imageLink, info);
        catalog.appendChild(card);
    });
}
