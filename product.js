
// Данные товаров

const products = {

    1: {
        name: "Браслет № 01",
        price: "2 490 ₽",

        description:
            "Украшение, которое дополнит твой повседневный образ. Минималистичный дизайн и внимание к деталям.",

        fullDescription:
            "Браслет из коллекции ГИКИ. Подходит для повседневного использования и сочетания с другими украшениями.",

        materials:
            "Информация о материалах будет добавлена после уточнения характеристик изделия.",

        care:
            "Рекомендации по уходу за изделием будут добавлены отдельно.",

        images: [
            "images/bracelet-1-1.jpg",
            "images/bracelet-1-2.jpg",
            "images/bracelet-1-3.jpg",
            "images/bracelet-1-4.jpg"
        ]
    },


    2: {
        name: "Браслет № 02",
        price: "2 990 ₽",

        description:
            "Украшение, которое дополнит твой повседневный образ. Минималистичный дизайн и внимание к деталям.",

        fullDescription:
            "Браслет из коллекции ГИКИ. Подходит для повседневного использования и сочетания с другими украшениями.",

        materials:
            "Информация о материалах будет добавлена после уточнения характеристик изделия.",

        care:
            "Рекомендации по уходу за изделием будут добавлены отдельно.",

        images: [
            "images/bracelet-2-1.jpg",
            "images/bracelet-2-2.jpg",
            "images/bracelet-2-3.jpg",
            "images/bracelet-2-4.jpg"
        ]
    }

};


// Получаем ID товара из адресной строки

const urlParams = new URLSearchParams(window.location.search);
const productId = urlParams.get("id");


// Находим товар по ID

const product = products[productId];


// Проверяем, существует ли товар

if (!product) {

    document.getElementById("product-layout").hidden = true;
    document.getElementById("product-not-found").hidden = false;

} else {

    // Подставляем информацию о товаре

    document.title = `${product.name} — ГИКИ`;

    document.getElementById("product-breadcrumb").textContent = product.name;
    document.getElementById("product-title").textContent = product.name;
    document.getElementById("product-price").textContent = product.price;
    document.getElementById("product-description").textContent = product.description;

    document.getElementById("product-full-description").textContent =
        product.fullDescription;

    document.getElementById("product-materials").textContent =
        product.materials;

    document.getElementById("product-care").textContent =
        product.care;


    // Создаём большую фотографию и миниатюры

    const mainImages = document.getElementById("product-main-images");
    const thumbnails = document.getElementById("product-thumbnails");


    // Большие фотографии

    product.images.forEach((image, index) => {

        const img = document.createElement("img");

        img.src = image;
        img.alt = `${product.name}, вид ${index + 1}`;
        img.className = `product-gallery__main-image main-image-${index + 1}`;

        mainImages.appendChild(img);

    });


    // Миниатюры

    product.images.forEach((image, index) => {

        const thumbnailSet = document.createElement("div");

        thumbnailSet.className =
            `product-gallery__thumbnail-set thumbnails-for-${index + 1}`;


        product.images.forEach((thumbnailImage, thumbnailIndex) => {

            if (index === thumbnailIndex) {
                return;
            }

            const label = document.createElement("label");

            label.htmlFor = `photo-${thumbnailIndex + 1}`;

            const img = document.createElement("img");

            img.src = thumbnailImage;
            img.alt = `${product.name}, вид ${thumbnailIndex + 1}`;

            label.appendChild(img);
            thumbnailSet.appendChild(label);

        });


        thumbnails.appendChild(thumbnailSet);

    });

}
