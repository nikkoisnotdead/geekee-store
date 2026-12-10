CREATE TABLE IF NOT EXISTS languages (
    code text PRIMARY KEY CHECK (code ~ '^[a-z]{2,8}$'),
    name text NOT NULL,
    active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS staff (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    login text UNIQUE NOT NULL,
    password_hash text NOT NULL,
    role text NOT NULL DEFAULT 'orders' CHECK (role IN ('catalog','orders','manager','admin')),
    blocked boolean NOT NULL DEFAULT false
);
ALTER TABLE staff ADD COLUMN IF NOT EXISTS blocked boolean NOT NULL DEFAULT false;
ALTER TABLE staff DROP CONSTRAINT IF EXISTS staff_role_check;
ALTER TABLE staff ADD CONSTRAINT staff_role_check CHECK(role IN ('catalog','orders','manager','admin'));
CREATE TABLE IF NOT EXISTS staff_roles (
    staff_id bigint NOT NULL REFERENCES staff(id),
    role text NOT NULL CHECK(role IN ('catalog','orders','manager','admin')),
    PRIMARY KEY(staff_id, role)
);

CREATE TABLE IF NOT EXISTS users (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email text UNIQUE NOT NULL,
    name text NOT NULL,
    password_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS categories (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code text UNIQUE,
    name text NOT NULL
);
ALTER TABLE categories ADD COLUMN IF NOT EXISTS code text;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'categories'::regclass AND conname = 'categories_code_key'
    ) THEN
        BEGIN
            ALTER TABLE categories ADD CONSTRAINT categories_code_key UNIQUE (code);
        EXCEPTION WHEN duplicate_object THEN
            NULL;
        END;
    END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS categories_code_uq ON categories(code) WHERE code IS NOT NULL;

CREATE TABLE IF NOT EXISTS category_translations (
    category_id bigint NOT NULL REFERENCES categories(id),
    language_code text NOT NULL REFERENCES languages(code),
    name text NOT NULL,
    PRIMARY KEY(category_id, language_code)
);

CREATE TABLE IF NOT EXISTS products (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_id bigint NOT NULL REFERENCES categories(id),
    sku text UNIQUE NOT NULL,
    name text NOT NULL,
    description text NOT NULL DEFAULT '',
    price bigint NOT NULL CHECK(price >= 0),
    active boolean NOT NULL DEFAULT true,
    weight_grams integer NOT NULL DEFAULT 1 CHECK(weight_grams > 0),
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE products ADD COLUMN IF NOT EXISTS weight_grams integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS product_translations (
    product_id bigint NOT NULL REFERENCES products(id),
    language_code text NOT NULL REFERENCES languages(code),
    name text NOT NULL,
    description text NOT NULL DEFAULT '',
    delivery text NOT NULL DEFAULT '',
    size text NOT NULL DEFAULT '',
    care text NOT NULL DEFAULT '',
    materials text NOT NULL DEFAULT '',
    information text NOT NULL DEFAULT '',
    PRIMARY KEY(product_id, language_code)
);
CREATE TABLE IF NOT EXISTS product_images (
    product_id bigint NOT NULL REFERENCES products(id),
    position integer NOT NULL CHECK(position BETWEEN 1 AND 4),
    path text NOT NULL,
    PRIMARY KEY(product_id,position)
);
CREATE TABLE IF NOT EXISTS product_info_tabs (
    product_id bigint NOT NULL REFERENCES products(id),
    code text NOT NULL CHECK(code IN ('delivery','size','care','materials','information')),
    content text NOT NULL,
    PRIMARY KEY(product_id,code)
);

CREATE TABLE IF NOT EXISTS delivery_methods (
    code text PRIMARY KEY,
    name text NOT NULL,
    active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS delivery_translations (
    method_code text NOT NULL REFERENCES delivery_methods(code),
    language_code text NOT NULL REFERENCES languages(code),
    name text NOT NULL,
    PRIMARY KEY(method_code,language_code)
);
CREATE TABLE IF NOT EXISTS product_delivery_methods (
    product_id bigint NOT NULL REFERENCES products(id),
    method_code text NOT NULL REFERENCES delivery_methods(code),
    PRIMARY KEY(product_id,method_code)
);
CREATE TABLE IF NOT EXISTS delivery_rules (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    method_code text NOT NULL REFERENCES delivery_methods(code),
    service text NOT NULL,
    destination_key text NOT NULL DEFAULT '*',
    max_weight_grams integer CHECK(max_weight_grams > 0),
    active boolean NOT NULL DEFAULT true,
    version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS delivery_tariffs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    method_code text NOT NULL REFERENCES delivery_methods(code),
    service text NOT NULL,
    destination_key text NOT NULL DEFAULT '*',
    min_weight_grams integer NOT NULL DEFAULT 0 CHECK(min_weight_grams >= 0),
    max_weight_grams integer NOT NULL CHECK(max_weight_grams > min_weight_grams),
    cost bigint NOT NULL CHECK(cost >= 0),
    version integer NOT NULL DEFAULT 1,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS carts (
    id text PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS cart_items (
    cart_id text NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
    product_id bigint NOT NULL REFERENCES products(id),
    qty integer NOT NULL CHECK(qty > 0),
    PRIMARY KEY(cart_id, product_id)
);

CREATE TABLE IF NOT EXISTS orders (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_key text UNIQUE NOT NULL,
    request_hash text NOT NULL,
    user_id bigint REFERENCES users(id),
    language_code text NOT NULL DEFAULT 'ru' REFERENCES languages(code),
    name text NOT NULL,
    phone text NOT NULL,
    email text NOT NULL,
    status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','shipped','complete','cancelled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
    cancelled_at timestamptz
);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS language_code text NOT NULL DEFAULT 'ru';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE orders ADD COLUMN IF NOT EXISTS expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours');
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS terms_version text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS terms_confirmed_at timestamptz;
CREATE INDEX IF NOT EXISTS orders_status_created_idx ON orders(status,created_at);
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders(user_id,id DESC);

CREATE TABLE IF NOT EXISTS order_items (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id bigint NOT NULL REFERENCES orders(id),
    product_id bigint NOT NULL REFERENCES products(id),
    name_snapshot text NOT NULL,
    price bigint NOT NULL CHECK(price >= 0),
    qty integer NOT NULL CHECK(qty > 0),
    UNIQUE(order_id,product_id)
);
CREATE TABLE IF NOT EXISTS deliveries (
    order_id bigint PRIMARY KEY REFERENCES orders(id),
    method text NOT NULL REFERENCES delivery_methods(code),
    destination jsonb NOT NULL DEFAULT '{}'::jsonb,
    destination_legacy text,
    cost bigint NOT NULL CHECK(cost >= 0),
    tariff_id bigint REFERENCES delivery_tariffs(id),
    tariff_version integer,
    tracking text,
    handed_at timestamptz,
    return_notice_given boolean NOT NULL DEFAULT false,
    return_notice_version text
);
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS destination jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS destination_legacy text;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS tariff_id bigint;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS tariff_version integer;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS handed_at timestamptz;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS return_notice_given boolean NOT NULL DEFAULT false;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS return_notice_version text;

CREATE TABLE IF NOT EXISTS stock_balances (
    product_id bigint PRIMARY KEY REFERENCES products(id),
    on_hand integer NOT NULL DEFAULT 0 CHECK(on_hand >= 0),
    reserved integer NOT NULL DEFAULT 0 CHECK(reserved >= 0),
    bad integer NOT NULL DEFAULT 0 CHECK(bad >= 0),
    CHECK(reserved <= on_hand)
);
ALTER TABLE stock_balances ADD COLUMN IF NOT EXISTS bad integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS inventory_operations (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id bigint NOT NULL REFERENCES products(id),
    order_item_id bigint REFERENCES order_items(id),
    staff_id bigint REFERENCES staff(id),
    kind text NOT NULL CHECK(kind IN ('receipt','reserve','release','ship','return_good','return_bad','writeoff','adjust')),
    qty integer NOT NULL CHECK(qty > 0),
    reason text,
    created_at timestamptz NOT NULL DEFAULT now(),
    idempotency_key text UNIQUE
);
ALTER TABLE inventory_operations ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE inventory_operations ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE inventory_operations ADD COLUMN IF NOT EXISTS idempotency_key text;
CREATE INDEX IF NOT EXISTS inventory_product_time_idx ON inventory_operations(product_id,created_at);

CREATE TABLE IF NOT EXISTS returns (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id bigint NOT NULL REFERENCES orders(id),
    basis text NOT NULL DEFAULT 'quality' CHECK(basis IN ('quality','defect')),
    demand text NOT NULL DEFAULT '',
    requested_on date NOT NULL DEFAULT CURRENT_DATE,
    delivered_on date,
    warranty text,
    reverse_method text,
    status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','checking','accepted','rejected')),
    rejection_reason text,
    completed_at timestamptz
);
ALTER TABLE returns ADD COLUMN IF NOT EXISTS basis text NOT NULL DEFAULT 'quality';
ALTER TABLE returns ADD COLUMN IF NOT EXISTS demand text NOT NULL DEFAULT '';
ALTER TABLE returns ADD COLUMN IF NOT EXISTS requested_on date NOT NULL DEFAULT CURRENT_DATE;
ALTER TABLE returns ADD COLUMN IF NOT EXISTS delivered_on date;
ALTER TABLE returns ADD COLUMN IF NOT EXISTS warranty text;
ALTER TABLE returns ADD COLUMN IF NOT EXISTS reverse_method text;
ALTER TABLE returns ADD COLUMN IF NOT EXISTS rejection_reason text;
ALTER TABLE returns ADD COLUMN IF NOT EXISTS completed_at timestamptz;
CREATE TABLE IF NOT EXISTS return_items (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    return_id bigint NOT NULL REFERENCES returns(id),
    order_item_id bigint NOT NULL REFERENCES order_items(id),
    reason text NOT NULL,
    qty integer NOT NULL CHECK(qty > 0),
    good integer,
    bad integer,
    UNIQUE(return_id,order_item_id),
    CHECK((good IS NULL AND bad IS NULL) OR (good IS NOT NULL AND bad IS NOT NULL AND good >= 0 AND bad >= 0 AND good + bad = qty))
);
CREATE INDEX IF NOT EXISTS return_item_order_idx ON return_items(order_item_id);
ALTER TABLE inventory_operations ADD COLUMN IF NOT EXISTS return_item_id bigint REFERENCES return_items(id);
CREATE UNIQUE INDEX IF NOT EXISTS inventory_return_once ON inventory_operations(return_item_id,kind) WHERE return_item_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS payments (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id bigint NOT NULL REFERENCES orders(id),
    return_id bigint REFERENCES returns(id),
    order_item_id bigint REFERENCES order_items(id),
    kind text NOT NULL CHECK(kind IN ('pay','refund','compensation','expense','cancel')),
    amount bigint NOT NULL CHECK(amount >= 0),
    status text NOT NULL DEFAULT 'recorded',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS order_payment_once ON payments(order_id,kind) WHERE return_id IS NULL AND kind IN ('pay','cancel');
CREATE UNIQUE INDEX IF NOT EXISTS return_refund_once ON payments(return_id,kind) WHERE return_id IS NOT NULL AND kind='refund';

CREATE TABLE IF NOT EXISTS audit_log (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id bigint REFERENCES staff(id),
    actor_type text NOT NULL DEFAULT 'staff',
    action text NOT NULL,
    object_type text NOT NULL,
    object_id text,
    before_data jsonb,
    after_data jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_time_idx ON audit_log(created_at);
CREATE INDEX IF NOT EXISTS audit_object_idx ON audit_log(object_type,object_id);

CREATE TABLE IF NOT EXISTS idempotency_keys (
    scope text NOT NULL,
    operation text NOT NULL,
    key_hash text NOT NULL,
    request_hash text NOT NULL,
    status text NOT NULL DEFAULT 'processing',
    response_status integer,
    response jsonb,
    object_type text,
    object_id text,
    created_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz,
    PRIMARY KEY(scope,operation,key_hash)
);

CREATE TABLE IF NOT EXISTS personal_data_subjects (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text,
    phone text,
    email text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS consent_versions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    version text NOT NULL,
    text_body text NOT NULL,
    purpose text NOT NULL,
    data_categories text NOT NULL,
    checksum text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(version,purpose)
);
CREATE TABLE IF NOT EXISTS consent_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    subject_id bigint NOT NULL REFERENCES personal_data_subjects(id),
    version_id bigint NOT NULL REFERENCES consent_versions(id),
    action text NOT NULL CHECK(action IN ('granted','withdrawn')),
    occurred_at timestamptz NOT NULL DEFAULT now(),
    channel text NOT NULL,
    audit_id bigint REFERENCES audit_log(id)
);
