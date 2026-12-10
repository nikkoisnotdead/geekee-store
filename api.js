window.GIKI = {
    async request(path, { method = "GET", body, token, idempotencyKey } = {}) {
        const headers = { Accept: "application/json" };
        if (body !== undefined) headers["Content-Type"] = "application/json";
        if (token) headers.Authorization = `Bearer ${token}`;
        if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

        let response;
        try {
            response = await fetch(path, {
                method, headers, body: body === undefined ? undefined : JSON.stringify(body),
                credentials: "same-origin", signal: AbortSignal.timeout(15000)
            });
        } catch (error) {
            if (error.name === "TimeoutError") throw new Error("Сервер слишком долго не отвечает. Повторите попытку.");
            throw new Error("Нет связи с сервером. Проверьте подключение и повторите попытку.");
        }

        const data = await response.json().catch(error => {
            if (error.name === "AbortError" || error.name === "TimeoutError") {
                throw new Error("Сервер слишком долго не отвечает. Повторите попытку.");
            }
            return null;
        });
        if (!response.ok) {
            const detail = data?.detail;
            const message = Array.isArray(detail)
                ? detail.map(item => item?.msg || item).join("; ")
                : typeof detail === "string" ? detail : detail ? JSON.stringify(detail) : "";
            const error = new Error(message || `Сервер не выполнил запрос (${response.status}).`);
            error.status = response.status;
            throw error;
        }
        return data;
    },

    money(minor) {
        return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(minor / 100) + " ₽";
    }
};

// Legacy orders retain their original delivery labels.
GIKI.deliveryLabel = code => new Map([
    ["courier", "Курьерская доставка"], ["pickup", "Самовывоз"],
    ["sdek", "СДЭК"], ["russian_post", "Почта России"]
]).get(code) ?? "Доставка";
