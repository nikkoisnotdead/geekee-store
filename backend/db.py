import os
from contextlib import contextmanager
from pathlib import Path

import psycopg
from argon2 import PasswordHasher
from argon2.low_level import Type
from psycopg.rows import dict_row

# Argon2id parameters required by the current technical specification.
PASSWORD_HASHER = PasswordHasher(time_cost=2, memory_cost=19 * 1024, parallelism=1, type=Type.ID)


@contextmanager
def db():
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn:
        yield conn


def hash_password(password: str) -> str:
    return PASSWORD_HASHER.hash(password)


def verify(password: str, stored: str) -> bool:
    try:
        return PASSWORD_HASHER.verify(stored, password)
    except Exception:
        return False


def init():
    passwords = {
        role: os.environ.get(f"GIKI_{role.upper()}_PASSWORD", "")
        for role in ("catalog", "orders", "manager", "admin")
    }
    if any(not value or len(value) < 12 for value in passwords.values()):
        raise ValueError("Set four different GIKI_*_PASSWORD values of at least 12 characters")
    if len(set(passwords.values())) != len(passwords):
        raise ValueError("Use different passwords for each employee role")

    with db() as c:
        c.execute(__import__("pathlib").Path(__file__).with_name("schema.sql").read_text(encoding="utf-8"))
        for role, password in passwords.items():
            row = c.execute(
                """INSERT INTO staff(login, password_hash, role, blocked)
                   VALUES(%s,%s,%s,false)
                   ON CONFLICT(login) DO UPDATE SET password_hash=excluded.password_hash,
                       role=excluded.role, blocked=false
                   RETURNING id""",
                (role, hash_password(password), role),
            ).fetchone()
            c.execute(
                """INSERT INTO staff_roles(staff_id, role) VALUES(%s,%s)
                   ON CONFLICT DO NOTHING""",
                (row["id"], role),
            )

        languages = [("ru", "Русский"), ("en", "English"), ("kk", "Қазақша"), ("uz", "O‘zbekcha"), ("de", "Deutsch")]
        for code, name in languages:
            c.execute(
                "INSERT INTO languages(code,name,active) VALUES(%s,%s,true) ON CONFLICT(code) DO NOTHING",
                (code, name),
            )
        methods = [("sdek", "СДЭК"), ("russian_post", "Почта России")]
        for code, name in methods:
            c.execute(
                "INSERT INTO delivery_methods(code,name,active) VALUES(%s,%s,true) ON CONFLICT(code) DO NOTHING",
                (code, name),
            )
            c.execute(
                "INSERT INTO delivery_translations(method_code,language_code,name) VALUES(%s,%s,%s) ON CONFLICT DO NOTHING",
                (code, "ru", name),
            )

        # The prototype uses manual carrier settings in the first queue.
        defaults = [
            ("sdek", "pickup", "*", 10000, 20000),
            ("sdek", "courier", "*", 10000, 35000),
            ("russian_post", "standard", "*", 20000, 20000),
        ]
        for method, service, destination_key, max_weight, cost in defaults:
            c.execute(
                """INSERT INTO delivery_rules(method_code,service,destination_key,max_weight_grams,active)
                   SELECT %s,%s,%s,%s,true
                   WHERE NOT EXISTS (
                       SELECT 1 FROM delivery_rules WHERE method_code=%s AND service=%s AND destination_key=%s
                   )""",
                (method, service, destination_key, max_weight, method, service, destination_key),
            )
            c.execute(
                """INSERT INTO delivery_tariffs(method_code,service,destination_key,min_weight_grams,max_weight_grams,cost,active)
                   SELECT %s,%s,%s,0,%s,%s,true
                   WHERE NOT EXISTS (
                       SELECT 1 FROM delivery_tariffs WHERE method_code=%s AND service=%s AND destination_key=%s
                   )""",
                (method, service, destination_key, max_weight, cost, method, service, destination_key),
            )

        seed_catalog(c)
        # Existing catalog rows from the earlier prototype receive the current
        # delivery relation without rewriting their historical attributes.
        c.execute(
            """INSERT INTO product_delivery_methods(product_id,method_code)
               SELECT p.id,m.code FROM products p CROSS JOIN delivery_methods m
               WHERE p.active AND m.code IN ('sdek','russian_post')
               ON CONFLICT DO NOTHING"""
        )


def seed_catalog(c):
    """Load the sample assortment without changing existing products or stock."""
    category_ids = {}
    for code, name in [("bracelets", "Браслеты"), ("chains", "Цепи"), ("rings", "Кольца"),
                       ("necklaces", "Колье"), ("accessories", "Аксессуары")]:
        c.execute("INSERT INTO categories(code,name) VALUES(%s,%s) ON CONFLICT(code) DO NOTHING", (code, name))
        category_ids[code] = c.execute("SELECT id FROM categories WHERE code=%s", (code,)).fetchone()["id"]

    # Names for extra models follow the image filenames. Prices, weights and stock are for the demo only.
    rows = [
        ("GIKI-01", "Браслет № 01", "bracelets", 249000, 3, 80, "bracelet-1", "jpg"),
        ("GIKI-02", "Браслет № 02", "bracelets", 299000, 1, 95, "bracelet-2", "jpg"),
        ("GIKI-CHAIN-01", "Цепь № 01", "chains", 289000, 3, 90, "giki-chain-1", "png"),
        ("GIKI-CHAIN-02", "Цепь № 02", "chains", 319000, 3, 100, "giki-chain-2", "png"),
        ("GIKI-ALBA", "Цепь Alba", "chains", 249000, 3, 80, "demo-alba", "jpg"),
        ("GIKI-ARC", "Браслет Arc", "bracelets", 199000, 3, 65, "demo-arc", "jpg"),
        ("GIKI-FACET", "Браслет Facet", "bracelets", 179000, 3, 55, "demo-facet", "jpg"),
        ("GIKI-HALO", "Колье Halo", "necklaces", 299000, 3, 90, "demo-halo", "jpg"),
        ("GIKI-ORBIT", "Кольцо Orbit", "rings", 159000, 3, 35, "demo-orbit", "jpg"),
        ("GIKI-PIN", "Брошь Pin", "accessories", 129000, 3, 35, "demo-pin", "jpg"),
        ("GIKI-RAY", "Серьги Ray", "accessories", 189000, 3, 40, "demo-ray", "jpg"),
        ("GIKI-SABLE", "Цепь Sable", "chains", 269000, 3, 85, "demo-sable", "jpg"),
        ("GIKI-SLATE", "Кольцо Slate", "rings", 219000, 3, 45, "demo-slate", "jpg"),
        ("GIKI-TIDE", "Колье Tide", "necklaces", 289000, 3, 85, "demo-tide", "jpg"),
    ]
    description = "Украшение из коллекции ГИКИ."
    information = "В галерее можно посмотреть украшение с разных ракурсов."
    images_dir = Path(__file__).resolve().parents[1] / "images"
    for sku, name, category, price, qty, weight, slug, extension in rows:
        photos = [f"{slug}-{position}.{extension}" for position in range(1, 5)]
        if not all((images_dir / photo).is_file() for photo in photos):
            raise ValueError(f"Incomplete photo set for {sku}")
        row = c.execute(
            """INSERT INTO products(category_id,sku,name,description,price,active,weight_grams)
               VALUES(%s,%s,%s,%s,%s,true,%s)
               ON CONFLICT(sku) DO NOTHING RETURNING id""",
            (category_ids[category], sku, name, description, price, weight),
        ).fetchone()
        if not row:
            # Replace only the original seed copy, not text edited by staff.
            c.execute(
                "UPDATE products SET description=%s WHERE sku=%s AND description=%s",
                (description, sku, "Учебная карточка товара ГИКИ. Цена и остаток демонстрационные."),
            )
            c.execute(
                """UPDATE product_info_tabs AS tab SET content=%s
                   FROM products AS product
                   WHERE tab.product_id=product.id AND product.sku=%s
                     AND tab.code='information' AND tab.content=%s""",
                (information, sku, "Демонстрационная карточка товара."),
            )
            continue
        pid = row["id"]
        for position, photo in enumerate(photos, start=1):
            c.execute(
                "INSERT INTO product_images(product_id,position,path) VALUES(%s,%s,%s)",
                (pid, position, f"/images/{photo}"),
            )
        for code, content in {
            "delivery": "СДЭК или Почта России.",
            "size": "Размер уточняется в карточке товара.",
            "care": "Беречь от воды и бытовой химии.",
            "materials": "Материалы указаны в описании изделия.",
            "information": information,
        }.items():
            c.execute(
                "INSERT INTO product_info_tabs(product_id,code,content) VALUES(%s,%s,%s)",
                (pid, code, content),
            )
        for method in ("sdek", "russian_post"):
            c.execute(
                "INSERT INTO product_delivery_methods(product_id,method_code) VALUES(%s,%s) ON CONFLICT DO NOTHING",
                (pid, method),
            )
        c.execute("INSERT INTO stock_balances(product_id,on_hand,reserved,bad) VALUES(%s,%s,0,0)", (pid, qty))
        c.execute(
            "INSERT INTO inventory_operations(product_id,kind,qty,reason) VALUES(%s,'receipt',%s,%s)",
            (pid, qty, "Начальный остаток"),
        )


if __name__ == "__main__":
    init()
