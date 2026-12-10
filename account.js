(() => {
    const get = id => document.getElementById(id);
    const forms = get("account-forms");
    const panel = get("account-panel");
    const empty = get("account-status");
    const retry = get("account-retry");
    const logout = get("account-logout");
    const history = get("account-orders");
    const labels = {
        pending: "Ожидает оплаты", paid: "Оплачен", shipped: "Отправлен",
        complete: "Выполнен", cancelled: "Отменён"
    };
    let busy = false;

    function text(tag, value, className = "") {
        const node = document.createElement(tag);
        node.textContent = value;
        node.className = className;
        return node;
    }

    function setStatus(message) {
        empty.textContent = message;
        empty.hidden = !message;
    }

    function render({ profile, orders }) {
        get("account-name").textContent = profile.name;
        get("account-email").textContent = profile.email;
        if (!orders.length) {
            const placeholder = text("div", "", "account-empty");
            const link = text("a", "Перейти в каталог", "flow-button flow-button--primary");
            link.href = "/catalog.html";
            placeholder.append(text("h3", "Заказов пока нет"), text("p", "Здесь появятся заказы, оформленные после входа в аккаунт."), link);
            history.append(placeholder);
        }
        for (const order of orders) {
            const record = text("details", "", "account-record");
            const heading = text("summary", "");
            heading.append(
                text("span", `Заказ №${order.id}`, "account-order-number"),
                text("span", labels[order.status] || order.status, "account-order-status"),
                text("span", GIKI.money(order.total_minor), "account-order-total")
            );
            record.append(heading);
            const lines = text("ul", "", "flow-lines");
            for (const item of order.items) {
                const row = document.createElement("li");
                row.append(text("span", `${item.name} × ${item.qty}`), text("span", GIKI.money(item.qty * item.price_minor)));
                lines.append(row);
            }
            const details = text("div", "", "account-order-details");
            details.append(lines, text("p", GIKI.deliveryLabel(order.method)));
            if (order.tracking) details.append(text("p", `Трек-номер: ${order.tracking}`));
            record.append(details);
            history.append(record);
        }
        panel.hidden = false;
    }

    async function load(focus = false) {
        forms.hidden = panel.hidden = retry.hidden = true;
        history.replaceChildren();
        get("account-name").textContent = get("account-email").textContent = "";
        setStatus("Проверяем вход…");
        try {
            render(await GIKI.request("/api/customer/account"));
            setStatus("");
            if (focus) get("account-name").focus();
        } catch (error) {
            if (error.status === 401) {
                forms.hidden = false;
                setStatus(focus ? error.message : "");
            } else {
                setStatus(error.message);
                retry.hidden = false;
            }
        }
    }

    for (const action of ["login", "register"]) {
        const form = get(`customer-${action}`);
        form.addEventListener("submit", async event => {
            event.preventDefault();
            if (busy) return;
            const submit = form.querySelector("button");
            busy = submit.disabled = true;
            const body = Object.fromEntries(new FormData(form));
            setStatus(action === "login" ? "Входим…" : "Создаём аккаунт…");
            try {
                await GIKI.request(`/api/customer/${action}`, { method: "POST", body });
                for (const other of forms.querySelectorAll("form")) other.reset();
                await load(true);
            } catch (error) {
                setStatus(error.message);
            } finally {
                form.elements.password.value = "";
                busy = submit.disabled = false;
            }
        });
    }
    logout.addEventListener("click", async () => {
        logout.disabled = true;
        try {
            await GIKI.request("/api/customer/logout", { method: "POST" });
            await load();
            if (!forms.hidden) get("customer-login").elements.email.focus();
        } catch (error) {
            setStatus(error.message);
        } finally {
            logout.disabled = false;
        }
    });
    retry.addEventListener("click", () => load(true));
    window.addEventListener("pageshow", event => { if (event.persisted) load(); });
    load();
})();
