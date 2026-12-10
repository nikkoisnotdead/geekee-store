GIKI.cart = {
    _items: [],
    _loaded: false,
    async read() {
        if (!this._loaded) await this.refresh();
        return this._items.map(item => ({ id: Number(item.id), quantity: Number(item.qty ?? item.quantity) }));
    },
    async refresh() {
        const data = await GIKI.request("/api/cart");
        this._items = Array.isArray(data?.items) ? data.items : [];
        this._loaded = true;
        return this._items;
    },
    async set(id, quantity) {
        const key = crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`;
        const data = await GIKI.request(`/api/cart/${encodeURIComponent(id)}`, { method: "PUT", body: { qty: quantity }, idempotencyKey: key });
        this._items = Array.isArray(data?.items) ? data.items : [];
        this._loaded = true;
        return this._items;
    },
    async add(product) {
        const items = await this.read();
        const item = items.find(row => row.id === Number(product.id));
        const quantity = (item?.quantity || 0) + 1;
        if (quantity > Number(product.available || 0)) return false;
        await this.set(product.id, quantity);
        return true;
    }
};
