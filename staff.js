(() => {
    const byId = id => document.getElementById(id);
    const content = byId("staff-content");
    const workspace = byId("staff-workspace");
    const status = byId("staff-status");
    const nav = byId("staff-nav");
    const menuToggle = byId("staff-menu-toggle");
    const signIn = byId("staff-sign-in");
    const login = byId("staff-login");
    const logout = byId("staff-logout");
    const accountLabel = byId("staff-account");
    const roleLabel = byId("staff-role");
    const base = "/api/staff";
    const tabs = { delivery: "Доставка", size: "Размер", care: "Уход", materials: "Состав", information: "Информация" };
    const roleNames = { catalog: "Менеджер каталога", orders: "Менеджер по заказам", manager: "Руководитель", admin: "Администратор" };
    const orderLabels = { pending: "Ожидает оплаты", paid: "Оплачен", shipped: "Передан в доставку", complete: "Выполнен", cancelled: "Отменён" };
    const returnLabels = { open: "Зарегистрирован", checking: "На проверке", accepted: "Завершён", rejected: "Отклонён" };
    const inventoryLabels = { receipt: "Поступление", reserve: "Резерв", release: "Снятие резерва", ship: "Отгрузка", return: "Годный возврат", return_good: "Годный возврат", return_bad: "Бракованный возврат", writeoff: "Списание", adjust: "Корректировка" };
    const methodLabels = { courier: "Курьер", pickup: "Самовывоз", sdek: "СДЭК", russian_post: "Почта России" };
    let token = "";
    let roles = [];
    let selected = "";
    let version = 0;
    let busy = false;

    function el(tag, text, className) {
        const node = document.createElement(tag);
        if (text !== undefined && text !== null) node.textContent = text;
        if (className) node.className = className;
        return node;
    }
    function button(text, primary = false, extra = "") {
        return el("button", text, `staff-button${primary ? " staff-button--primary" : ""}${extra ? ` ${extra}` : ""}`);
    }
    function field(parent, name, label, options = {}) {
        const wrap = el("label", undefined, options.labelClass);
        wrap.append(el("span", label));
        const control = el(options.tag || "input");
        control.name = name;
        if (options.type) control.type = options.type;
        if (options.value !== undefined && options.value !== null) control.value = options.value;
        for (const [key, value] of Object.entries(options.attrs || {})) control[key] = value;
        if (options.placeholder) control.placeholder = options.placeholder;
        if (options.required) control.required = true;
        wrap.append(control);
        parent.append(wrap);
        return control;
    }
    function check(parent, name, label, checked = false) {
        const wrap = el("label");
        const input = el("input");
        input.type = "checkbox"; input.name = name; input.checked = checked;
        wrap.append(input, ` ${label}`); parent.append(wrap); return input;
    }
    function form() { return el("form", undefined, "staff-form staff-editor"); }
    function columns() { return el("div", undefined, "staff-columns"); }
    function actions() { return el("div", undefined, "staff-actions"); }
    function section(title) { const node = el("section", undefined, "staff-section"); node.append(el("h2", title)); return node; }
    function disclosure(title, open = false) { const node = el("details", undefined, "staff-record"); node.open = open; node.append(el("summary", title)); return node; }
    function money(value) { return Number.isFinite(Number(value)) ? GIKI.money(Number(value)) : "—"; }
    function date(value) { if (!value) return "—"; const parsed = new Date(value); return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleString("ru-RU"); }
    function formatDestination(delivery) {
        const destination = delivery.destination;
        if (typeof destination === "string" && destination.trim()) return destination;
        const { point, city, postal_code, address } = destination || {};
        return [point, postal_code, city, address].filter(Boolean).join(", ") || delivery.destination_legacy || "—";
    }
    function textValue(control) { return String(control.value || "").trim(); }
    function numberValue(control, fallback = 0) { return control.value === "" ? fallback : Number(control.value); }
    function setStatus(message) { status.textContent = message || ""; status.hidden = !message; }
    function validation(message) { throw new Error(message); }
    function api(path, method = "GET", body) {
        return GIKI.request(`${base}${path}`, { method, body, token });
    }
    function formSubmit(node, handler) { node.addEventListener("submit", event => { event.preventDefault(); handler(event.submitter); }); }
    function describeError(error) { if (error.status === 401) endSession("Сеанс завершён. Войдите снова."); else setStatus(error.message || "Операция не выполнена."); }

    function endSession(message = "") {
        token = ""; roles = []; selected = ""; version++; busy = false;
        content.replaceChildren();
        nav.replaceChildren();
        workspace.hidden = logout.hidden = true;
        signIn.hidden = false;
        menuToggle.setAttribute("aria-expanded", "false");
        accountLabel.textContent = roleLabel.textContent = "";
        setStatus(message);
        login.elements.namedItem("login").focus();
    }
    async function mutate(path, method, makeBody, message, trigger, reloadKey = selected, reloadArg) {
        if (busy || !token) return;
        const currentToken = token; const currentVersion = version;
        try {
            const body = makeBody(); busy = true; if (trigger) trigger.disabled = true; setStatus("Сохраняем изменения…");
            await api(path, method, body);
            if (token !== currentToken) return;
            await openSection(reloadKey, message, reloadArg);
        } catch (error) {
            if (token === currentToken && (version === currentVersion || error.status === 401)) describeError(error);
        } finally { if (token === currentToken) busy = false; if (trigger?.isConnected) trigger.disabled = false; }
    }
    function optionSelect(parent, name, label, values, selectedValue = "", required = false) {
        const select = field(parent, name, label, { tag: "select", required });
        for (const [value, title] of values) { const option = el("option", title); option.value = value; option.selected = String(value) === String(selectedValue); select.append(option); }
        return select;
    }
    function table(headers, rows) {
        const scroll = el("div", undefined, "staff-table-scroll"); scroll.tabIndex = 0;
        const tableNode = el("table", undefined, "staff-table"); const head = tableNode.createTHead().insertRow();
        headers.forEach(title => { const th = el("th", title); th.scope = "col"; head.append(th); });
        const body = tableNode.createTBody(); rows.forEach(values => { const row = body.insertRow(); values.forEach(value => row.insertCell().append(value instanceof Node ? value : el("span", value === undefined || value === null ? "—" : String(value)))); });
        scroll.append(tableNode); return scroll;
    }
    function empty(parent, message) { parent.append(el("p", message, "staff-note")); }

    function productEditor(product, categories, languages) {
        const title = product ? `${product.name || "Без названия"} / ${product.sku || "без артикула"}${product.active ? "" : " (скрыт)"}` : "Новый товар";
        const details = disclosure(title);
        const editor = form(); const row = columns();
        const sku = field(row, "sku", "Артикул", { value: product?.sku || "", required: true });
        const name = field(row, "name", "Название", { value: product?.name || "", required: true });
        const category = optionSelect(row, "category_id", "Категория", categories.map(item => [item.id, item.name]), product?.category_id || "", true);
        const price = field(row, "price_minor", "Цена, ₽", { type: "number", value: product ? (Number(product.price_minor || 0) / 100).toFixed(2) : "", attrs: { min: "0", step: "0.01" }, required: true });
        const weight = field(row, "weight_grams", "Вес, г", { type: "number", value: product?.weight_grams ?? "", attrs: { min: "1", step: "1" }, required: true });
        editor.append(row);
        const description = field(editor, "description", "Краткое описание", { tag: "textarea", value: product?.description || "", attrs: { rows: 3 } });
        const images = field(editor, "images", "Пути к фотографиям — по одному на строку", { tag: "textarea", value: (product?.images || []).join("\n"), attrs: { rows: 3 }, placeholder: "/images/bracelet-1-1.jpg" });
        const methods = field(editor, "delivery_methods", "Допустимые способы доставки — по одному коду на строку", { tag: "textarea", value: (product?.delivery_methods || []).join("\n"), attrs: { rows: 2 }, placeholder: "sdek\nrussian_post" });
        const tabRow = columns(); const tabFields = {};
        Object.entries(tabs).forEach(([code, label]) => { tabFields[code] = field(tabRow, code, label, { tag: "textarea", value: product?.tabs?.[code] || "", attrs: { rows: 2 } }); }); editor.append(tabRow);
        const activeLine = el("label", undefined, "flow-option"); const active = el("input"); active.type = "checkbox"; active.checked = product?.active ?? true; activeLine.append(active, " Показывать в магазине"); editor.append(activeLine);
        const submit = button(product ? "Сохранить товар" : "Добавить товар", true); editor.append(submit);
        formSubmit(editor, trigger => mutate(`/products/${product?.id ?? 0}`, "PUT", () => {
            const priceMinor = Math.round(Number(price.value) * 100); const weightGrams = numberValue(weight);
            if (!textValue(sku) || !textValue(name)) validation("Укажите название и артикул товара.");
            if (!Number.isSafeInteger(priceMinor) || priceMinor < 0) validation("Укажите корректную цену.");
            if (!Number.isSafeInteger(weightGrams) || weightGrams <= 0) validation("Укажите положительный вес товара.");
            if (!category.value) validation("Выберите категорию.");
            return { sku: textValue(sku), name: textValue(name), category_id: Number(category.value), description: textValue(description), price_minor: priceMinor, weight_grams: weightGrams, active: active.checked, images: textValue(images).split(/\r?\n/).map(item => item.trim()).filter(Boolean), delivery_methods: textValue(methods).split(/\r?\n/).map(item => item.trim()).filter(Boolean), tabs: Object.fromEntries(Object.entries(tabFields).map(([code, input]) => [code, textValue(input)])) };
        }, product ? "Товар сохранён." : "Товар добавлен.", trigger));
        details.append(editor);
        if (product && languages?.length) details.append(translationEditor("Переводы товара", `/products/${product.id}/translations`, product.translations || {}, languages, true));
        return details;
    }
    function translationEditor(title, path, existing, languages, product) {
        const details = disclosure(title); const editor = form();
        const lang = optionSelect(editor, "lang", "Язык", languages.map(item => [item.code, item.name]), languages[0]?.code || "", true);
        const name = field(editor, "name", "Название", { value: "", required: true });
        const description = product ? field(editor, "description", "Описание", { tag: "textarea", attrs: { rows: 3 } }) : null;
        const tabFields = {};
        if (product) { const row = columns(); Object.entries(tabs).forEach(([code, label]) => { tabFields[code] = field(row, code, label, { tag: "textarea", attrs: { rows: 2 } }); }); editor.append(row); }
        function load() { const value = existing[lang.value] || {}; name.value = value.name || ""; if (description) description.value = value.description || ""; Object.entries(tabFields).forEach(([code, input]) => { input.value = value.tabs?.[code] || ""; }); }
        lang.addEventListener("change", load); load(); const save = button("Сохранить перевод", true); editor.append(save);
        formSubmit(editor, trigger => mutate(path + `/${encodeURIComponent(lang.value)}`, "PUT", () => ({ name: textValue(name), ...(product ? { description: textValue(description), tabs: Object.fromEntries(Object.entries(tabFields).map(([code, input]) => [code, textValue(input)])) } : {}) }), "Перевод сохранён.", trigger));
        details.append(editor); return details;
    }
    function categoryTranslation(category, languages) {
        if (!languages.length) return null;
        return translationEditor("Переводы категории", `/categories/${category.id}/translations`, category.translations || {}, languages, false);
    }
    function renderCatalog(products, categories, languages) {
        const panel = section("Товары");
        if (categories.length) panel.append(productEditor(null, categories, languages)); else empty(panel, "Добавьте категорию в разделе «Категории», чтобы создать товар.");
        if (!products.length) empty(panel, "В каталоге пока нет товаров.");
        products.forEach(product => panel.append(productEditor(product, categories, languages)));
        content.append(panel);
    }
    function renderCategories(categories, languages) {
        const panel = section("Категории"); const editor = form(); const name = field(editor, "name", "Название новой категории", { required: true }); editor.append(button("Добавить категорию", true));
        formSubmit(editor, trigger => mutate("/categories", "POST", () => { if (!textValue(name)) validation("Введите название категории."); return { name: textValue(name) }; }, "Категория добавлена.", trigger)); panel.append(editor);
        if (!categories.length) empty(panel, "Категорий пока нет.");
        categories.forEach(category => { const record = disclosure(category.name); record.append(el("p", `ID: ${category.id}`, "staff-note")); const translation = categoryTranslation(category, languages); if (translation) record.append(translation); panel.append(record); }); content.append(panel);
    }
    function renderLanguages(languages) {
        const panel = section("Языки"); const editor = form(); const row = columns(); const code = field(row, "code", "Код языка", { placeholder: "en", required: true }); const name = field(row, "name", "Название", { required: true }); editor.append(row, button("Добавить язык", true));
        formSubmit(editor, trigger => mutate("/languages", "POST", () => { if (!/^[a-z]{2,8}$/i.test(textValue(code))) validation("Код языка должен содержать 2–8 латинских букв."); return { code: textValue(code).toLowerCase(), name: textValue(name) }; }, "Язык добавлен.", trigger)); panel.append(editor); panel.append(languages.length ? table(["Код", "Название"], languages.map(item => [item.code, item.name])) : el("p", "Языков пока нет.", "staff-note")); content.append(panel);
    }

    function renderStock(stock, canWrite = true) {
        const panel = section("Остатки"); if (!stock.length) empty(panel, "Нет товаров для учёта остатков.");
        stock.forEach(product => { const record = disclosure(`${product.name} / ${product.sku} — доступно ${product.available} шт.`); record.append(el("p", `Физический остаток: ${product.on_hand ?? 0} шт.   В резерве: ${product.reserved ?? 0} шт.   Брак: ${product.bad ?? 0} шт.`)); if (canWrite) { const editor = form(); const row = columns(); const action = optionSelect(row, "action", "Операция", [["receipt", "Поступление"], ["writeoff", "Списание брака"], ["adjust", "Корректировка физического остатка"]], "receipt", true); const qty = field(row, "qty", "Количество / фактический остаток", { type: "number", value: 1, attrs: { min: "0", step: "1" }, required: true }); editor.append(row); const reason = field(editor, "reason", "Причина", { required: true, placeholder: "Поставка, брак или результат пересчёта" }); editor.append(button("Записать операцию", true)); formSubmit(editor, trigger => mutate("/stock", "POST", () => { const amount = numberValue(qty, 0); if (!Number.isInteger(amount) || amount < 0) validation("Укажите целое неотрицательное количество."); if (!textValue(reason)) validation("Укажите причину операции."); return { id: product.id, qty: amount, action: action.value, reason: textValue(reason) }; }, "Складская операция записана.", trigger)); record.append(editor); } panel.append(record); }); content.append(panel);
    }
    function renderInventory(inventory, stock) {
        const names = new Map(stock.map(item => [item.id, item.name])); const panel = section("Складской журнал");
        if (!inventory.length) empty(panel, "Складских операций пока нет.");
        else {
            const rows = inventory.map(item => {
                const initialStock = item.kind === "receipt" && item.staff_id == null && item.reason === "Начальное наполнение стенда";
                const reason = initialStock ? "Начальный остаток" : item.reason || "—";
                return [names.get(item.product_id) || `Товар №${item.product_id}`, inventoryLabels[item.kind] || item.kind, item.qty, reason, date(item.created_at)];
            });
            panel.append(table(["Товар", "Операция", "Количество", "Причина", "Дата"], rows));
        }
        content.append(panel);
    }

    function orderActions(order, panel, canWrite = true) {
        if (!canWrite) return;
        const controls = actions();
        function simpleAction(code, title, message, confirmText) { const control = button(title); control.addEventListener("click", () => { if (!confirmText || window.confirm(confirmText)) mutate(`/orders/${order.id}/action`, "POST", () => ({ action: code, tracking: "" }), message, control, "orders", order.id); }); controls.append(control); }
        if (order.status === "pending") simpleAction("pay", "Отметить оплату", "Оплата отмечена.");
        if (["pending", "paid"].includes(order.status)) simpleAction("cancel", "Отменить заказ", "Заказ отменён.", `Отменить заказ №${order.id}?`);
        if (order.status === "shipped") simpleAction("complete", "Завершить заказ", "Заказ завершён.");
        if (controls.childElementCount) panel.append(controls);
        if (order.status === "paid") { const editor = form(); const row = columns(); const tracking = field(row, "tracking", "Трек-номер", { required: true }); const notice = check(row, "return_notice_given", "Информация о возврате вручена", Boolean(order.delivery?.return_notice_given)); editor.append(row); const noticeVersion = field(editor, "return_notice_version", "Версия информации о возврате", { value: order.delivery?.return_notice_version || "", required: true }); editor.append(noticeVersion, button("Передать в доставку", true)); formSubmit(editor, trigger => mutate(`/orders/${order.id}/action`, "POST", () => { if (!textValue(tracking)) validation("Введите трек-номер."); if (!notice.checked || !textValue(noticeVersion)) validation("Подтвердите вручение информации о возврате и укажите её версию."); return { action: "ship", tracking: textValue(tracking), return_notice_given: notice.checked, return_notice_version: textValue(noticeVersion) }; }, "Заказ передан в доставку.", trigger, "orders", order.id)); panel.append(editor); }
    }
    function createReturn(order, panel) {
        const record = disclosure("Зарегистрировать возврат"); const editor = form(); const meta = columns(); const basis = optionSelect(meta, "basis", "Основание", [["quality", "Товар надлежащего качества"], ["defect", "Товар с недостатком"]], "quality", true); const demand = field(meta, "demand", "Требование покупателя", { required: true, placeholder: "Возврат денег, замена…" }); const requested = field(meta, "requested_on", "Дата требования", { type: "date", value: new Date().toISOString().slice(0, 10), required: true }); const delivered = field(meta, "delivered_on", "Дата передачи", { type: "date" }); editor.append(meta); const info = columns(); const warranty = field(info, "warranty", "Гарантия / срок годности", { placeholder: "Не установлен" }); const reverse = field(info, "reverse_method", "Способ обратной передачи", { required: true }); editor.append(info);
        const inputs = []; order.items.forEach(item => { const remaining = item.qty - (order.returns || []).filter(r => r.status !== "rejected").flatMap(r => r.items || []).filter(line => line.order_item_id === item.id).reduce((sum, line) => sum + line.qty, 0); if (remaining <= 0) return; const group = el("fieldset", undefined, "staff-columns"); group.append(el("legend", item.name_snapshot)); const qty = field(group, "qty", `Количество (до ${remaining})`, { type: "number", value: 0, attrs: { min: "0", max: String(remaining), step: "1" } }); const reason = field(group, "reason", "Причина для возвращаемой позиции"); inputs.push({ id: item.id, qty, reason }); editor.append(group); });
        if (!inputs.length) empty(record, "Нет позиций, доступных для нового возврата."); else { editor.append(button("Создать возврат", true)); formSubmit(editor, trigger => mutate(`/orders/${order.id}/returns`, "POST", () => { const items = inputs.filter(item => numberValue(item.qty) > 0).map(item => ({ order_item_id: item.id, qty: numberValue(item.qty), reason: textValue(item.reason) })); if (!items.length || items.some(item => !item.reason)) validation("Укажите количество и причину хотя бы для одной позиции."); return { basis: basis.value, demand: textValue(demand), requested_on: requested.value, delivered_on: delivered.value || null, warranty: textValue(warranty), reverse_method: textValue(reverse), items }; }, "Возврат зарегистрирован.", trigger, "orders", order.id)); record.append(editor); } panel.append(record);
    }
    function returnEditor(order, item, canWrite = true) {
        const paid = item.refunded || item.refunded === true; const record = disclosure(`Возврат №${item.id} — ${returnLabels[item.status] || item.status}${paid ? ", деньги возвращены" : ""}`); const info = [item.basis && `Основание: ${item.basis === "defect" ? "недостаток" : "качество"}`, item.demand && `Требование: ${item.demand}`, item.requested_on && `Дата требования: ${item.requested_on}`, item.delivered_on && `Дата передачи: ${item.delivered_on}`, item.warranty && `Гарантия: ${item.warranty}`, item.reverse_method && `Обратная передача: ${item.reverse_method}`].filter(Boolean); if (info.length) record.append(el("p", info.join(" · "), "staff-note"));
        const editor = form(); const inspections = [];
        (item.items || []).forEach(line => { const name = order.items.find(orderItem => orderItem.id === line.order_item_id)?.name_snapshot || `Позиция №${line.order_item_id}`; const group = el("fieldset", undefined, "staff-columns"); group.append(el("legend", `${name} × ${line.qty}`)); group.append(el("p", `Причина: ${line.reason || "—"}`)); if (["open", "checking"].includes(item.status)) { const good = field(group, "good", "Годных", { type: "number", value: line.good ?? line.qty, attrs: { min: "0", max: String(line.qty), step: "1" } }); const bad = field(group, "bad", "Бракованных", { type: "number", value: line.bad ?? 0, attrs: { min: "0", max: String(line.qty), step: "1" } }); inspections.push({ id: line.id, qty: line.qty, good, bad }); } else { group.append(el("p", `Годных: ${line.good ?? 0}. Бракованных: ${line.bad ?? 0}.`)); } editor.append(group); });
        const controls = actions();
        if (canWrite && item.status === "open") { const inspect = button("Принять на проверку"); inspect.addEventListener("click", () => mutate(`/returns/${item.id}/action`, "POST", () => ({ action: "inspect", items: [] }), "Возврат передан на проверку.", inspect, "orders", order.id)); controls.append(inspect); }
        if (canWrite && ["open", "checking"].includes(item.status)) { const accept = button("Завершить возврат", true); accept.addEventListener("click", () => mutate(`/returns/${item.id}/action`, "POST", () => { const values = inspections.map(line => { const good = numberValue(line.good); const bad = numberValue(line.bad); if (good < 0 || bad < 0 || good + bad !== line.qty) validation("Годное и бракованное количество должны в сумме равняться возврату."); return { id: line.id, good, bad }; }); return { action: "accept", items: values }; }, "Возврат завершён.", accept, "orders", order.id)); controls.append(accept); const reject = button("Отклонить возврат", false, "staff-button--danger"); reject.addEventListener("click", () => { const reason = window.prompt("Причина отклонения возврата:"); if (reason?.trim()) mutate(`/returns/${item.id}/action`, "POST", () => ({ action: "reject", reason: reason.trim(), items: [] }), "Возврат отклонён.", reject, "orders", order.id); }); controls.append(reject); }
        if (canWrite && item.status === "accepted" && !paid) { const refund = button("Зафиксировать денежную операцию"); refund.addEventListener("click", () => { const amount = window.prompt("Сумма в копейках:", String((item.items || []).reduce((sum, line) => { const orderItem = order.items.find(itemLine => itemLine.id === line.order_item_id); return sum + Number(orderItem?.price || 0) * Number(line.qty || 0); }, 0))); if (amount === null || !/^\d+$/.test(amount)) return setStatus("Укажите неотрицательную сумму в копейках."); const kind = window.prompt("Основание: refund, compensation или expense", "refund"); if (!/^(refund|compensation|expense)$/.test(kind || "")) return setStatus("Укажите payment_kind: refund, compensation или expense."); const lineId = item.items?.length > 1 ? window.prompt("ID позиции заказа для операции:", String(item.items[0].order_item_id)) : item.items?.[0]?.order_item_id; if (lineId === null || lineId === undefined) return; mutate(`/returns/${item.id}/action`, "POST", () => ({ action: "refund", amount_minor: Number(amount), payment_kind: kind, ...(lineId ? { order_item_id: Number(lineId) } : {}) }), "Денежная операция записана.", refund, "orders", order.id); }); controls.append(refund); }
        if (controls.childElementCount) editor.append(controls); record.append(editor); return record;
    }
    function renderOrders(orders, orderId) {
        const panel = section("Заказы"); const canWrite = roles.includes("orders"); if (!orders.length) empty(panel, "Заказов пока нет.");
        orders.forEach(order => { const record = disclosure(`№${order.id} — ${order.name || "Без имени"} / ${orderLabels[order.status] || order.status}`, order.id === orderId); const body = el("div", undefined, "staff-order-body"); body.append(el("p", [order.phone, order.email].filter(Boolean).join(" / ") || "Контактные данные не указаны.")); if (order.delivery) { const delivery = order.delivery; body.append(el("p", `${methodLabels[delivery.method] || GIKI.deliveryLabel?.(delivery.method) || delivery.method}: ${formatDestination(delivery)} (${money(delivery.cost)})`)); if (delivery.tracking) body.append(el("p", `Трек-номер: ${delivery.tracking}`)); if (delivery.handed_at) body.append(el("p", `Передан: ${date(delivery.handed_at)}`)); }
            const lines = el("ul", undefined, "staff-lines"); (order.items || []).forEach(item => { const line = el("li"); line.append(el("span", `${item.name_snapshot} × ${item.qty}`), el("span", money(Number(item.price || 0) * Number(item.qty || 0)))); lines.append(line); }); body.append(lines); orderActions(order, body, canWrite);
            if ((order.returns || []).length || (order.status === "complete" && canWrite)) { const returns = section("Возвраты"); (order.returns || []).forEach(item => returns.append(returnEditor(order, item, canWrite))); if (order.status === "complete" && canWrite) createReturn(order, returns); body.append(returns); }
            record.append(body); panel.append(record); }); content.append(panel);
    }

    function dateRange(formNode) { const start = formNode.elements.namedItem("start").value; const end = formNode.elements.namedItem("end").value; if (!start || !end || start > end) validation("Укажите корректный период."); return `?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`; }
    function rangeForm() { const editor = form(); const row = columns(); field(row, "start", "Начало периода", { type: "date", value: new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10), required: true }); field(row, "end", "Конец периода", { type: "date", value: new Date().toISOString().slice(0, 10), required: true }); editor.append(row); return editor; }
    async function renderReports() {
        const panel = section("Отчётность"); const editor = rangeForm(); const run = button("Сформировать отчёт", true); editor.append(run); panel.append(editor); content.append(panel);
        formSubmit(editor, async trigger => { try { const query = dateRange(editor); trigger.disabled = true; setStatus("Формируем отчёт…"); const report = await api(`/reports${query}`); renderReportData(panel, report); setStatus(""); } catch (error) { describeError(error); } finally { trigger.disabled = false; } });
    }
    function renderReportData(panel, report) { panel.querySelector(".staff-report-result")?.remove(); const result = el("div", undefined, "staff-report-result"); const returns = report.returns || {}; const kpi = el("div", undefined, "staff-kpi"); [["Заказы", (report.orders || []).reduce((sum, item) => sum + Number(item.count || 0), 0)], ["Доставки", (report.deliveries || []).reduce((sum, item) => sum + Number(item.count || 0), 0)], ["Возвраты", returns.count ?? 0], ["Выручка", money(report.revenue_minor || 0)]].forEach(([label, value]) => { const card = el("div"); card.append(el("strong", String(value)), el("span", label)); kpi.append(card); }); result.append(kpi); result.append(el("h3", "Заказы по статусам", "staff-subheading"), table(["Статус", "Количество"], (report.orders || []).map(item => [orderLabels[item.status] || item.status, item.count]))); result.append(el("h3", "Доставки по способам", "staff-subheading"), table(["Способ", "Количество"], (report.deliveries || []).map(item => [methodLabels[item.method] || item.method, item.count]))); result.append(el("p", `Возвраты: ${returns.count ?? 0}; годных: ${returns.good ?? 0}; бракованных: ${returns.bad ?? 0}.`, "staff-note")); panel.append(result); }

    function renderAudit() {
        const panel = section("Журнал действий");
        const editor = rangeForm();
        const row = columns();
        const staffId = field(row, "staff_id", "ID сотрудника", { type: "number", attrs: { min: "1", step: "1" } });
        const objectType = field(row, "object_type", "Тип объекта", { placeholder: "product, order…" });
        editor.append(row, button("Показать записи", true));
        formSubmit(editor, async trigger => {
            try {
                trigger.disabled = true;
                const filters = new URLSearchParams(dateRange(editor));
                if (staffId.value) filters.set("staff_id", staffId.value);
                if (textValue(objectType)) filters.set("object_type", textValue(objectType));
                const data = await api(`/audit?${filters}`);
                if (!panel.isConnected) return;
                panel.querySelector(".staff-audit-result")?.remove();
                const result = el("div", undefined, "staff-audit-result");
                if (data.length) {
                    result.append(table(["Дата", "Сотрудник", "Действие", "Объект", "Изменение"], data.map(item => {
                        const details = el("details");
                        details.append(el("summary", "Подробнее"), el("pre", JSON.stringify({ до: item.before_data, после: item.after_data }, null, 2)));
                        return [date(item.created_at), item.staff_id, item.action, [item.object_type, item.object_id].filter(Boolean).join(" №"), details];
                    })));
                } else empty(result, "Записей за период нет.");
                panel.append(result);
                setStatus("");
            } catch (error) {
                if (panel.isConnected) describeError(error);
            } finally { trigger.disabled = false; }
        });
        panel.append(editor);
        content.append(panel);
    }

    function roleChecks(available, selectedRoles = []) { const wrap = el("div", undefined, "staff-checks"); available.forEach(role => check(wrap, role, roleNames[role] || role, selectedRoles.includes(role))); return wrap; }
    function renderUsers(users) { const panel = section("Сотрудники"); const editor = form(); const row = columns(); const loginInput = field(row, "login", "Логин", { required: true }); const password = field(row, "password", "Пароль", { type: "password", required: true }); editor.append(row, el("span", "Роли", "staff-note")); const newRoles = roleChecks(["catalog", "orders", "manager", "admin"]); editor.append(newRoles, button("Создать сотрудника", true)); formSubmit(editor, trigger => mutate("/users", "POST", () => ({ login: textValue(loginInput), password: password.value, roles: [...newRoles.querySelectorAll("input:checked")].map(input => input.name) }), "Сотрудник создан.", trigger, "users")); panel.append(editor);
        users.forEach(user => { const record = disclosure(`${user.login} — ${user.blocked ? "заблокирован" : "активен"}`); const edit = form(); const rolesControl = roleChecks(["catalog", "orders", "manager", "admin"], user.roles || (user.role ? [user.role] : [])); edit.append(el("span", "Роли", "staff-note"), rolesControl); const blocked = check(edit, "blocked", "Заблокирован", Boolean(user.blocked)); edit.append(button("Сохранить доступ", true)); formSubmit(edit, trigger => mutate(`/users/${user.id}`, "PUT", () => ({ roles: [...rolesControl.querySelectorAll("input:checked")].map(input => input.name), blocked: blocked.checked }), "Доступ сотрудника обновлён.", trigger, "users")); record.append(edit); panel.append(record); }); content.append(panel); }

    function renderDelivery(options) { const panel = section("Настройки доставки"); const methods = options.methods || []; if (!methods.length) empty(panel, "Способы доставки пока не настроены."); methods.forEach(method => { const code = method.code || method; const record = disclosure(method.name || method.label || code); record.append(el("p", `Код: ${code}`, "staff-note")); const translations = translationEditor("Перевод способа", `/delivery-options/${encodeURIComponent(code)}/translations`, options.translations?.[code] || {}, currentLanguages, false); record.append(translations); panel.append(record); });
        const rulesTitle = el("h3", "Правила доступности"); panel.append(rulesTitle); const ruleEditor = form(); const ruleRow = columns(); optionSelect(ruleRow, "method", "Способ", methods.map(item => [item.code || item, item.name || item.label || item]), "", true); field(ruleRow, "service", "Услуга", { required: true }); field(ruleRow, "destination_key", "Ключ назначения", { required: true }); field(ruleRow, "max_weight_grams", "Максимальный вес, г", { type: "number", attrs: { min: "1" }, required: true }); ruleEditor.append(ruleRow); check(ruleEditor, "active", "Правило активно", true); ruleEditor.append(button("Добавить правило", true)); formSubmit(ruleEditor, trigger => mutate("/delivery-rules", "POST", () => ({ method: ruleRow.querySelector("select").value, service: textValue(ruleRow.querySelector("input[name=service]")), destination_key: textValue(ruleRow.querySelector("input[name=destination_key]")), max_weight_grams: numberValue(ruleRow.querySelector("input[name=max_weight_grams]")), active: ruleEditor.elements.namedItem("active").checked }), "Правило добавлено.", trigger, "delivery")); panel.append(ruleEditor);
        panel.append(el("h3", "Тарифы")); const tariff = form(); const tariffRow = columns(); optionSelect(tariffRow, "method", "Способ", methods.map(item => [item.code || item, item.name || item.label || item]), "", true); field(tariffRow, "service", "Услуга", { required: true }); field(tariffRow, "destination_key", "Ключ назначения", { required: true }); field(tariffRow, "min_weight_grams", "От веса, г", { type: "number", attrs: { min: "0" }, required: true }); field(tariffRow, "max_weight_grams", "До веса, г", { type: "number", attrs: { min: "1" }, required: true }); field(tariffRow, "cost_minor", "Стоимость, коп.", { type: "number", attrs: { min: "0" }, required: true }); tariff.append(tariffRow, button("Добавить тариф", true)); formSubmit(tariff, trigger => mutate("/delivery-tariffs", "POST", () => ({ method: tariffRow.querySelector("select").value, service: textValue(tariffRow.querySelector("input[name=service]")), destination_key: textValue(tariffRow.querySelector("input[name=destination_key]")), min_weight_grams: numberValue(tariffRow.querySelector("input[name=min_weight_grams]")), max_weight_grams: numberValue(tariffRow.querySelector("input[name=max_weight_grams]")), cost_minor: numberValue(tariffRow.querySelector("input[name=cost_minor]")) }), "Тариф добавлен.", trigger, "delivery")); panel.append(tariff);
        if (options.rules?.length) panel.append(el("h3", "Сохранённые правила", "staff-subheading"), table(["Способ", "Услуга", "Назначение", "Вес до", "Статус"], options.rules.map(item => [methodLabels[item.method_code] || item.method_code, item.service, item.destination_key, item.max_weight_grams, item.active ? "Активно" : "Выключено"]))); if (options.tariffs?.length) panel.append(el("h3", "Сохранённые тарифы", "staff-subheading"), table(["Способ", "Услуга", "Назначение", "Диапазон веса", "Стоимость"], options.tariffs.map(item => [item.method, item.service, item.destination_key, `${item.min_weight_grams}–${item.max_weight_grams} г`, money(item.cost_minor)]))); content.append(panel); }

    let currentLanguages = [];
    const routes = {
        products: { paths: ["/products", "/categories", "/languages"], render: renderCatalog },
        categories: { paths: ["/categories", "/languages"], render: renderCategories },
        languages: { paths: ["/languages"], render: renderLanguages },
        orders: { paths: ["/orders"], render: data => renderOrders(data, pendingOrderId) },
        stock: { paths: ["/stock"], render: data => renderStock(data, roles.includes("orders")) },
        inventory: { paths: ["/inventory", "/stock"], render: renderInventory },
        reports: { paths: [], render: renderReports },
        audit: { paths: [], render: renderAudit },
        users: { paths: ["/users"], render: renderUsers },
        delivery: { paths: ["/delivery-options", "/languages"], render: (options, languages) => { currentLanguages = languages || []; renderDelivery(options); } }
    };
    let pendingOrderId;
    async function openSection(name, message, orderId, focusHeading = false) {
        const route = routes[name];
        if (!route) return;
        selected = name;
        pendingOrderId = orderId;
        const current = ++version;
        content.replaceChildren();
        setStatus(route.paths.length ? "Загружаем данные…" : "");
        for (const control of nav.querySelectorAll("button[data-page]")) {
            if (control.dataset.page === name) {
                control.setAttribute("aria-current", "page");
                menuToggle.textContent = `Разделы: ${control.textContent}`;
            } else control.removeAttribute("aria-current");
        }
        try {
            const data = await Promise.all(route.paths.map(path => api(path)));
            if (current !== version) return;
            await route.render(...data);
            if (current !== version) return;
            setStatus(message || "");
            const focusTarget = message ? status : focusHeading ? content.querySelector("h2") : null;
            if (focusTarget) {
                focusTarget.tabIndex = -1;
                focusTarget.focus();
            }
        } catch (error) {
            if (current !== version) return;
            describeError(error);
            if (error.status === 401) return;
            const retry = button("Повторить загрузку");
            retry.addEventListener("click", () => openSection(name, undefined, orderId, true));
            content.append(retry);
            if (focusHeading) retry.focus();
        }
    }

    function setupPages() {
        const groups = {};
        if (roles.includes("catalog")) groups["Каталог"] = [["products", "Товары"], ["categories", "Категории"]];
        if (roles.includes("orders") || roles.includes("manager")) {
            groups["Продажи и склад"] = [["orders", "Заказы"], ["stock", "Остатки"], ["inventory", "Журнал склада"]];
            if (roles.includes("orders")) groups["Продажи и склад"].push(["delivery", "Доставка"]);
        }
        if (roles.includes("manager")) groups["Аналитика"] = [["reports", "Отчётность"]];
        if (roles.includes("admin")) groups["Управление"] = [["users", "Сотрудники"], ["languages", "Языки"], ["audit", "Журнал действий"]];

        nav.replaceChildren();
        for (const [group, pages] of Object.entries(groups)) {
            const container = el("div");
            const title = el("h3", group, "staff-nav__title");
            const list = el("ul", undefined, "staff-nav__group");
            for (const [name, label] of pages) {
                const item = el("li");
                const control = el("button", label, "staff-nav__item");
                control.type = "button";
                control.dataset.page = name;
                control.addEventListener("click", () => {
                    if (busy || selected === name) return;
                    if (menuToggle.offsetWidth) {
                        menuToggle.setAttribute("aria-expanded", "false");
                        menuToggle.focus();
                    }
                    openSection(name, undefined, undefined, true);
                });
                item.append(control);
                list.append(item);
            }
            container.append(title, list);
            nav.append(container);
        }
        return nav.querySelector("button[data-page]")?.dataset.page;
    }

    menuToggle.addEventListener("click", () => {
        const expanded = menuToggle.getAttribute("aria-expanded") === "true";
        menuToggle.setAttribute("aria-expanded", String(!expanded));
    });
    logout.addEventListener("click", () => endSession());
    formSubmit(login, async submit => {
        if (submit.disabled) return;
        submit.disabled = true;
        const values = new FormData(login);
        const username = values.get("login").trim();
        setStatus("Проверяем учётную запись…");
        try {
            const session = await GIKI.request("/api/login", {
                method: "POST", body: { login: username, password: values.get("password") }
            });
            const assigned = Array.isArray(session?.roles) ? session.roles : [session?.role];
            roles = assigned.filter(role => Object.hasOwn(roleNames, role));
            if (!session?.token || !roles.length) throw new Error("Не удалось определить доступ к панели.");
            token = session.token;
            const firstPage = setupPages();
            accountLabel.textContent = username;
            roleLabel.textContent = roles.map(role => roleNames[role]).join(", ");
            login.reset();
            signIn.hidden = true;
            workspace.hidden = logout.hidden = false;
            await openSection(firstPage, undefined, undefined, true);
        } catch (error) { setStatus(error.message); }
        finally { submit.disabled = false; }
    });
})();
