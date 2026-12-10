(async () => {
    const get = id => document.getElementById(id);
    const params = new URLSearchParams(location.search);
    const direct = params.get("mode") === "buy";
    const productId = Number(params.get("id"));
    const form = get("checkout-form");
    const status = get("checkout-status");
    const submit = get("checkout-submit");
    const layout = get("checkout-layout");
    const destinationFields = get("checkout-destination-fields");
    const deliveryOptions = get("checkout-delivery-options");
    const retryQuote = get("checkout-quote-retry");
    const terms = get("checkout-terms");

    function setStatus(message) {
        status.textContent = message;
        status.hidden = !message;
    }

    try {
        const giki = window.GIKI;
        if (!giki?.request || !giki?.products || !giki?.t || !giki?.lang || (!direct && !giki?.cart?.read)) {
            throw new Error("Не загрузились скрипты оформления. Обновите страницу через Ctrl+F5.");
        }
        const lang = giki.lang();
        setStatus("Проверяем наличие товаров…");

        if (direct) {
            if (!Number.isSafeInteger(productId) || productId <= 0) {
                setStatus(GIKI.t("productNotFound"));
                return;
            }
            get("checkout-back").textContent = GIKI.t("backCatalog");
            get("checkout-back").href = GIKI.productLink(productId);
        }

        const cartItems = direct ? [{ id: productId, quantity: 1 }] : await GIKI.cart.read();
        if (!cartItems.length) { setStatus(GIKI.t("emptyCart")); return; }
        const [products, options] = await Promise.all([
            GIKI.products(),
            GIKI.request(`/api/delivery-options?lang=${lang}`)
        ]);
        const productsById = new Map(products.map(product => [Number(product.id), product]));
        if (cartItems.some(item => (productsById.get(item.id)?.available ?? 0) < item.quantity)) {
            setStatus(GIKI.t(direct ? "unavailable" : "cartBlocked"));
            return;
        }
        const allowedOptions = options.filter(option => cartItems.every(item =>
            productsById.get(item.id).delivery_methods.includes(option.code)
        ));
        if (!allowedOptions.length) { setStatus(GIKI.t("noDelivery")); return; }

        let subtotal = 0;
        const items = cartItems.map(({ id, quantity }) => {
            const product = productsById.get(id);
            const total = product.price_minor * quantity;
            const line = document.createElement("li");
            const name = document.createElement("span");
            const price = document.createElement("span");
            name.textContent = `${product.name} × ${quantity}`;
            price.textContent = GIKI.money(total);
            line.append(name, price);
            get("checkout-items").append(line);
            subtotal += total;
            return { id, qty: quantity, price_minor: product.price_minor };
        });

        for (const [index, option] of allowedOptions.entries()) {
            const label = document.createElement("label");
            label.className = "flow-option";
            const radio = document.createElement("input");
            radio.type = "radio";
            radio.name = "method";
            radio.value = option.code;
            radio.checked = index === 0;
            label.append(radio, ` ${option.label}`);
            deliveryOptions.append(label);
        }
        const method = () => deliveryOptions.querySelector("input:checked").value;
        function drawFields() {
            destinationFields.replaceChildren();
            for (const field of allowedOptions.find(option => option.code === method()).fields) {
                const label = document.createElement("label");
                label.dataset.when = field.when || "";
                label.textContent = field.label;
                const input = document.createElement(field.type === "select" ? "select" : "input");
                input.name = field.key;
                if (field.type === "select") {
                    for (const option of field.options) input.add(new Option(option.label, option.code));
                } else {
                    input.type = field.type;
                }
                input.required = Boolean(field.required || field.when);
                label.append(input);
                destinationFields.append(label);
            }
        }

        function updateVisibleFields() {
            const service = destinationFields.querySelector("[name=service]")?.value;
            for (const label of destinationFields.querySelectorAll("label[data-when]")) {
                label.hidden = Boolean(label.dataset.when && label.dataset.when !== service);
                label.firstElementChild.disabled = label.hidden;
            }
        }

        function quotePayload() {
            const destination = {};
            for (const field of destinationFields.querySelectorAll("input, select")) {
                if (!field.disabled && field.value.trim()) destination[field.name] = field.value.trim();
            }
            return { method: method(), destination, items, lang };
        }

        let quoted = null;
        let quoteVersion = 0;
        let quoteTimer;
        let placingOrder = false;
        const requestKeys = new Map();

        function scheduleQuote() {
            const current = ++quoteVersion;
            clearTimeout(quoteTimer);
            quoted = null;
            retryQuote.hidden = true;
            submit.disabled = true;
            get("checkout-total").textContent = GIKI.money(subtotal);
            get("checkout-delivery").textContent = GIKI.t("quoteRequired");
            const missing = [...destinationFields.querySelectorAll("input[required], select[required]")]
                .some(field => !field.disabled && !field.value.trim());
            if (missing) return;

            const payload = quotePayload();
            get("checkout-delivery").textContent = GIKI.t("quoteLoading");
            quoteTimer = setTimeout(async () => {
                try {
                    const quote = await GIKI.request("/api/delivery-quote", { method: "POST", body: payload });
                    if (current !== quoteVersion) return;
                    quoted = { signature: JSON.stringify(payload), cost: quote.cost_minor };
                    get("checkout-delivery").textContent = GIKI.money(quoted.cost);
                    get("checkout-total").textContent = GIKI.money(subtotal + quoted.cost);
                    submit.disabled = placingOrder;
                } catch (error) {
                    if (current !== quoteVersion) return;
                    get("checkout-delivery").textContent = error.message;
                    retryQuote.hidden = false;
                }
            }, 300);
        }

        // A group of radios can be a RadioNodeList, so listen on the form instead.
        form.addEventListener("change", event => {
            if (event.target.name === "method") {
                drawFields();
            } else if (event.target.name !== "service") {
                return;
            }
            setStatus("");
            updateVisibleFields();
            scheduleQuote();
        });
        destinationFields.addEventListener("input", event => {
            if (event.target.tagName !== "INPUT") return;
            setStatus("");
            scheduleQuote();
        });

        retryQuote.addEventListener("click", scheduleQuote);
        form.addEventListener("submit", async event => {
            event.preventDefault();
            if (placingOrder || submit.disabled) return;
            if (!terms.checked) {
                terms.reportValidity();
                return;
            }
            const payload = quotePayload();
            if (!quoted || quoted.signature !== JSON.stringify(payload)) {
                setStatus(GIKI.t("staleQuote"));
                scheduleQuote();
                return;
            }
            const values = new FormData(form);
            const body = {
                ...payload,
                name: values.get("name").trim(),
                phone: values.get("phone").trim(),
                email: values.get("email").trim(),
                delivery_cost_minor: quoted.cost,
                from_cart: !direct,
                terms_version: values.get("terms_version")
            };
            const signature = JSON.stringify(body);
            if (!requestKeys.has(signature)) {
                const key = crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
                requestKeys.set(signature, key);
            }
            body.request_key = requestKeys.get(signature);
            placingOrder = true;
            submit.disabled = true;
            form.inert = true;
            terms.disabled = true;
            setStatus("");
            try {
                const order = await GIKI.request("/api/orders", { method: "POST", body });
                get("checkout-receipt").textContent = GIKI.t("orderNumber", { id: order.id, total: GIKI.money(order.total_minor) });
                layout.hidden = true;
                get("checkout-confirmation").hidden = false;
                get("checkout-confirmation-title").focus();
            } catch (error) {
                setStatus(error.message);
                form.inert = false;
                terms.disabled = false;
                placingOrder = false;
                if (error.status === 409) scheduleQuote();
                else submit.disabled = false;
            }
        });

        drawFields();
        updateVisibleFields();
        get("checkout-subtotal").textContent = GIKI.money(subtotal);
        scheduleQuote();
        setStatus("");
        layout.hidden = false;
    } catch (error) {
        console.error("Не удалось открыть оформление заказа:", error);
        setStatus(error.message || "Не удалось открыть оформление. Обновите страницу или вернитесь в корзину.");
    }
})();
