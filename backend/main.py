import hashlib
import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from secrets import token_urlsafe
from threading import Lock
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StringConstraints
from psycopg.errors import ForeignKeyViolation, UniqueViolation
from psycopg.types.json import Jsonb

from .db import db, hash_password, verify

app = FastAPI(title="ГИКИ — интернет-магазин")
ROOT = Path(__file__).resolve().parents[1]
TABS = ("delivery", "size", "care", "materials", "information")
SUPPORTED_LANGUAGES = ("ru", "en", "kk", "uz", "de")
CART_COOKIE = "giki_cart"
SESSION_LIFETIME = 3600
CURRENT_TERMS_VERSION = "1"

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
LongText = Annotated[str, StringConstraints(max_length=4000)]
Qty = Annotated[int, Field(strict=True, ge=1, le=10000)]
Count = Annotated[int, Field(strict=True, ge=0, le=1000000)]
Money = Annotated[int, Field(strict=True, ge=0, le=10000000000)]
Key = Annotated[str, StringConstraints(min_length=16, max_length=200)]

class Login(BaseModel):
    login: Text
    password: Annotated[str, StringConstraints(min_length=1, max_length=256)]

class CustomerLogin(BaseModel):
    email: Text
    password: Annotated[str, StringConstraints(min_length=1, max_length=256)]

class CustomerRegistration(CustomerLogin):
    name: Text
    password: Annotated[str, StringConstraints(min_length=12, max_length=256)]

class CategoryInput(BaseModel):
    name: Text

class ProductInput(BaseModel):
    sku: Text
    name: Text
    category_id: int = Field(gt=0)
    description: LongText = ""
    price_minor: Money
    weight_grams: int = Field(gt=0, le=1000000)
    active: bool = True
    images: list[Text] = Field(default_factory=list, max_length=4)
    delivery_methods: list[Text] = Field(default_factory=list, max_length=20)
    tabs: dict[str, LongText] = Field(default_factory=dict, max_length=5)

class TranslationInput(BaseModel):
    name: Text
    description: LongText = ""
    tabs: dict[str, LongText] = Field(default_factory=dict, max_length=5)

class CategoryTranslationInput(BaseModel):
    name: Text

class CartInput(BaseModel):
    qty: Count

class Line(BaseModel):
    id: int = Field(gt=0)
    qty: Qty
    price_minor: Money

class DeliveryQuote(BaseModel):
    method: Text
    destination: dict[str, Text] = Field(default_factory=dict)
    items: list[Line] = Field(min_length=1, max_length=50)
    lang: str = "ru"

class OrderInput(BaseModel):
    request_key: Key | None = None
    name: Text
    phone: Text
    email: Text
    lang: str = "ru"
    method: Text
    destination: dict[str, Text] = Field(default_factory=dict)
    items: list[Line] = Field(min_length=1, max_length=50)
    delivery_cost_minor: Money | None = None
    from_cart: bool = True
    terms_version: Annotated[str, StringConstraints(max_length=16)] | None = None

class Receipt(BaseModel):
    id: int = Field(gt=0)
    qty: Count
    action: Literal["receipt", "writeoff", "adjust"] = "receipt"
    reason: Text

class OrderAction(BaseModel):
    action: Literal["pay", "cancel", "ship", "complete"]
    tracking: str = Field(default="", max_length=120)
    return_notice_given: bool = False
    return_notice_version: str = Field(default="", max_length=100)

class ReturnLine(BaseModel):
    order_item_id: int = Field(gt=0)
    reason: Text
    qty: Qty

class ReturnRequest(BaseModel):
    basis: Literal["quality", "defect"] = "quality"
    demand: Text
    requested_on: str | None = None
    delivered_on: str | None = None
    warranty: str = Field(default="", max_length=500)
    reverse_method: Text
    items: list[ReturnLine] = Field(min_length=1, max_length=50)

class Inspection(BaseModel):
    id: int = Field(gt=0)
    good: Count = 0
    bad: Count = 0

class ReturnAction(BaseModel):
    action: Literal["inspect", "accept", "reject", "refund"]
    reason: str = Field(default="", max_length=500)
    items: list[Inspection] = Field(default_factory=list, max_length=50)
    amount_minor: Money | None = None
    payment_kind: Literal["refund", "compensation", "expense"] = "refund"
    order_item_id: int | None = Field(default=None, gt=0)

class EmployeeInput(BaseModel):
    login: Text
    password: Annotated[str, StringConstraints(min_length=12, max_length=256)]
    roles: list[Literal["catalog", "orders", "manager", "admin"]] = Field(min_length=1)

class EmployeeUpdate(BaseModel):
    roles: list[Literal["catalog", "orders", "manager", "admin"]] = Field(min_length=1)
    blocked: bool

class LanguageInput(BaseModel):
    code: Annotated[str, StringConstraints(pattern=r"^[a-z]{2,8}$")]
    name: Text

class DeliveryRuleInput(BaseModel):
    method: Text
    service: Text
    destination_key: str = "*"
    max_weight_grams: int | None = Field(default=None, gt=0)
    active: bool = True

class DeliveryTariffInput(BaseModel):
    method: Text
    service: Text
    destination_key: str = "*"
    min_weight_grams: int = Field(ge=0)
    max_weight_grams: int = Field(gt=0)
    cost_minor: Money

class DeliveryTranslationInput(BaseModel):
    name: Text

sessions: dict[str, tuple[int, list[str], float]] = {}
session_lock = Lock()

def fail(status: int, message: str):
    raise HTTPException(status_code=status, detail=message)

@app.exception_handler(UniqueViolation)
@app.exception_handler(ForeignKeyViolation)
async def conflict(request: Request, exc):
    return JSONResponse(status_code=409, content={"detail": "Запись уже существует или связанный объект не найден."})

@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    return await request_validation_exception_handler(request, exc)

def start_session(staff_id: int, roles: list[str]) -> str:
    token = token_urlsafe(32)
    now = time.monotonic()
    with session_lock:
        for key in list(sessions):
            if sessions[key][2] <= now:
                del sessions[key]
        sessions[token] = (staff_id, roles, now + SESSION_LIFETIME)
    return token

def staff_roles(c, staff_id: int) -> list[str]:
    rows = c.execute("SELECT role FROM staff_roles WHERE staff_id=%s ORDER BY role", (staff_id,)).fetchall()
    if rows:
        return [row["role"] for row in rows]
    row = c.execute("SELECT role FROM staff WHERE id=%s", (staff_id,)).fetchone()
    return [row["role"]] if row else []

def permission(*required_roles: str):
    def authenticate(authorization: Annotated[str, Header()] = ""):
        scheme, _, token = authorization.partition(" ")
        with session_lock:
            entry = sessions.get(token) if scheme.lower() == "bearer" else None
        if not entry or entry[2] <= time.monotonic():
            fail(401, "Войдите в панель сотрудников.")
        if not set(required_roles).intersection(entry[1]):
            fail(403, "Эта операция недоступна вашей роли.")
        return {"id": entry[0], "roles": entry[1]}
    return authenticate

def optional_customer(request: Request) -> int | None:
    token = request.cookies.get("giki_customer")
    if not token:
        return None
    with session_lock:
        entry = sessions.get(token)
    if not entry or "customer" not in entry[1] or entry[2] <= time.monotonic():
        fail(401, "Сеанс покупателя завершён.")
    return entry[0]

def normalized_email(value: str) -> str:
    value = value.strip().lower()
    if len(value) > 254 or not re.fullmatch(r"[^\s@\x00]+@[^\s@\x00]+\.[^\s@\x00]+", value):
        fail(422, "Укажите корректный адрес электронной почты.")
    return value

def json_hash(value) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False, default=str).encode()).hexdigest()

def audit(c, staff_id, action, object_type, object_id, before=None, after=None, actor_type="staff"):
    def snapshot(value):
        return None if value is None else Jsonb(value, dumps=lambda data: json.dumps(data, default=str))

    c.execute("INSERT INTO audit_log(staff_id,actor_type,action,object_type,object_id,before_data,after_data) VALUES(%s,%s,%s,%s,%s,%s,%s)", (staff_id, actor_type, action, object_type, str(object_id) if object_id is not None else None, snapshot(before), snapshot(after)))

def language_code(value: str | None) -> str:
    return value if value in SUPPORTED_LANGUAGES else "ru"

def localized_product(c, row, lang="ru"):
    lang = language_code(lang)
    translation = c.execute("SELECT * FROM product_translations WHERE product_id=%s AND language_code IN (%s,'ru') ORDER BY (language_code=%s) DESC LIMIT 1", (row["id"], lang, lang)).fetchone()
    category = c.execute("SELECT c.code,c.name,COALESCE(ct.name,c.name) AS category_label FROM categories c LEFT JOIN category_translations ct ON ct.category_id=c.id AND ct.language_code=%s WHERE c.id=%s", (lang, row["category_id"])).fetchone()
    saved_tabs = c.execute("SELECT code,content FROM product_info_tabs WHERE product_id=%s", (row["id"],)).fetchall()
    contents = {tab["code"]: tab["content"] for tab in saved_tabs}
    tabs = {code: (translation and translation.get(code)) or contents.get(code, "") for code in TABS}
    images = [item["path"] for item in c.execute("SELECT path FROM product_images WHERE product_id=%s ORDER BY position", (row["id"],)).fetchall()]
    methods = [item["method_code"] for item in c.execute("SELECT method_code FROM product_delivery_methods WHERE product_id=%s ORDER BY method_code", (row["id"],)).fetchall()]
    result = dict(row)
    result.update({"name": translation["name"] if translation else row["name"], "description": translation["description"] if translation else row["description"], "category": category["code"] if category else None, "category_label": category["category_label"] if category else None, "images": images, "tabs": tabs, "delivery_methods": methods, "price_minor": row["price"], "available": row.get("available", 0), "bad": row.get("bad", 0)})
    result.pop("price", None)
    return result

def product_rows(c, show_hidden=False, lang="ru"):
    rows = c.execute("SELECT p.*,s.on_hand,s.reserved,s.bad,s.on_hand-s.reserved AS available FROM products p JOIN stock_balances s ON s.product_id=p.id WHERE p.active OR %s ORDER BY p.id", (show_hidden,)).fetchall()
    return [localized_product(c, row, lang) for row in rows]

def method_label(c, code, lang="ru"):
    row = c.execute("SELECT COALESCE(dt.name,m.name) AS name FROM delivery_methods m LEFT JOIN delivery_translations dt ON dt.method_code=m.code AND dt.language_code=%s WHERE m.code=%s", (language_code(lang), code)).fetchone()
    return row["name"] if row else code

def delivery_fields(code, lang="ru"):
    if code == "sdek":
        return [{"key":"service","label":"Услуга","type":"select","required":True,"options":[{"code":"pickup","label":"Пункт выдачи"},{"code":"courier","label":"Курьер"}]},{"key":"point","label":"Код пункта выдачи","type":"text","required":False,"when":"pickup"},{"key":"city","label":"Населённый пункт","type":"text","required":False,"when":"courier"},{"key":"address","label":"Адрес","type":"text","required":False,"when":"courier"}]
    return [{"key":"postal_code","label":"Почтовый индекс","type":"text","required":True},{"key":"address","label":"Полный почтовый адрес","type":"text","required":True}]

def validate_destination(method: str, destination: dict[str, str]):
    if method == "sdek":
        service = destination.get("service")
        if service not in {"pickup", "courier"}: fail(422, "Для СДЭК выберите услугу.")
        if service == "pickup" and not destination.get("point", "").strip(): fail(422, "Укажите код пункта выдачи СДЭК.")
        if service == "courier" and (not destination.get("city", "").strip() or not destination.get("address", "").strip()): fail(422, "Укажите населённый пункт и адрес для курьерской доставки СДЭК.")
    elif method == "russian_post":
        if not re.fullmatch(r"\d{6}", destination.get("postal_code", "")): fail(422, "Укажите шестизначный почтовый индекс.")
        if not destination.get("address", "").strip(): fail(422, "Укажите полный почтовый адрес.")
    else: fail(422, "Выберите настроенный способ доставки.")

def quote(c, method: str, destination: dict[str, str], items: list[Line], lang="ru"):
    validate_destination(method, destination)
    ids = sorted({line.id for line in items})
    if len(ids) != len(items): fail(422, "Товар не должен повторяться в заказе.")
    placeholders = ",".join(["%s"] * len(ids))
    rows = c.execute(f"SELECT p.id,p.weight_grams FROM products p WHERE p.id IN ({placeholders})", ids).fetchall()
    if len(rows) != len(ids): fail(409, "Один из товаров больше недоступен.")
    allowed_sets = []
    for pid in ids:
        allowed_sets.append({r["method_code"] for r in c.execute("SELECT method_code FROM product_delivery_methods WHERE product_id=%s", (pid,)).fetchall()})
    allowed = set.intersection(*allowed_sets) if allowed_sets else set()
    if method not in allowed: fail(409, "Выбранный способ доставки недоступен для всех товаров.")
    total_weight = sum(line.qty * next(row["weight_grams"] for row in rows if row["id"] == line.id) for line in items)
    service = destination.get("service", "standard")
    destination_key = destination.get("point") or destination.get("postal_code") or destination.get("city") or "*"
    tariff = c.execute("SELECT * FROM delivery_tariffs WHERE method_code=%s AND service=%s AND active AND min_weight_grams <= %s AND max_weight_grams >= %s AND (destination_key='*' OR destination_key=%s) ORDER BY (destination_key='*'),version DESC,id DESC LIMIT 1", (method, service, total_weight, total_weight, destination_key)).fetchone()
    if not tariff: fail(409, f"Для способа «{method_label(c, method, lang)}» нет применимого тарифа.")
    return {"cost_minor": tariff["cost"], "tariff_id": tariff["id"], "tariff_version": tariff["version"], "weight_grams": total_weight}

def movement(c, pid, kind, qty, staff_id=None, order_item=None, return_item=None, reason=None, idempotency_key=None):
    if qty <= 0: fail(422, "Количество должно быть положительным.")
    changes = {"receipt":(qty,0,0),"reserve":(0,qty,0),"release":(0,-qty,0),"ship":(-qty,-qty,0),"return_good":(qty,0,0),"return_bad":(0,0,qty),"writeoff":(0,0,-qty)}
    if kind not in changes: fail(422, "Неизвестная складская операция.")
    on_hand,reserved,bad = changes[kind]
    row = c.execute("UPDATE stock_balances SET on_hand=on_hand+%s,reserved=reserved+%s,bad=bad+%s WHERE product_id=%s AND on_hand+%s >= 0 AND reserved+%s >= 0 AND bad+%s >= 0 AND reserved+%s <= on_hand+%s RETURNING on_hand,reserved,bad", (on_hand,reserved,bad,pid,on_hand,reserved,bad,reserved,on_hand)).fetchone()
    if not row: fail(409, "Операция нарушает ограничение остатка.")
    c.execute("INSERT INTO inventory_operations(product_id,order_item_id,return_item_id,staff_id,kind,qty,reason,idempotency_key) VALUES(%s,%s,%s,%s,%s,%s,%s,%s)", (pid,order_item,return_item,staff_id,kind,qty,reason,idempotency_key))
    return row

def set_balance(c, pid, actual, staff_id, reason):
    if actual < 0: fail(422, "Остаток не может быть отрицательным.")
    row = c.execute("SELECT on_hand,reserved FROM stock_balances WHERE product_id=%s FOR UPDATE", (pid,)).fetchone()
    if not row or actual < row["reserved"]: fail(409, "Физический остаток не может быть меньше резерва.")
    delta = actual-row["on_hand"]
    if delta:
        c.execute("UPDATE stock_balances SET on_hand=%s WHERE product_id=%s", (actual,pid))
        c.execute("INSERT INTO inventory_operations(product_id,staff_id,kind,qty,reason) VALUES(%s,%s,'adjust',%s,%s)", (pid,staff_id,abs(delta),reason))
    return c.execute("SELECT * FROM stock_balances WHERE product_id=%s", (pid,)).fetchone()

def summary(c, oid):
    row = c.execute("SELECT o.id,o.status,o.language_code,o.created_at,o.expires_at,d.cost AS delivery_cost_minor,COALESCE((SELECT sum(price*qty) FROM order_items WHERE order_id=o.id),0) AS items_total,d.cost+COALESCE((SELECT sum(price*qty) FROM order_items WHERE order_id=o.id),0) AS total_minor FROM orders o JOIN deliveries d ON d.order_id=o.id WHERE o.id=%s", (oid,)).fetchone()
    if not row: fail(404, "Заказ не найден.")
    return dict(row)

@app.post("/api/login")
def login(data: Login):
    with db() as c:
        row = c.execute("SELECT * FROM staff WHERE login=%s", (data.login,)).fetchone()
        if not row or row["blocked"] or not verify(data.password, row["password_hash"]): fail(401, "Проверьте логин и пароль.")
        roles = staff_roles(c, row["id"])
    return {"token":start_session(row["id"],roles),"roles":roles,"role":roles[0] if roles else row["role"]}

@app.get("/api/languages")
def languages():
    with db() as c: return c.execute("SELECT code,name FROM languages WHERE active ORDER BY code").fetchall()

@app.post("/api/customer/register", status_code=201)
def register_customer(data: CustomerRegistration, request: Request, response: Response):
    email=normalized_email(data.email)
    with db() as c:
        row=c.execute("INSERT INTO users(email,name,password_hash) VALUES(%s,%s,%s) ON CONFLICT(email) DO NOTHING RETURNING id",(email,data.name,hash_password(data.password))).fetchone()
        if not row: fail(409,"Этот адрес уже зарегистрирован.")
        token=start_session(row["id"],["customer"])
    response.set_cookie("giki_customer",token,max_age=SESSION_LIFETIME,httponly=True,secure=request.url.scheme=="https",samesite="strict")
    return {"role":"customer"}

@app.post("/api/customer/login")
def login_customer(data: CustomerLogin, request: Request, response: Response):
    email=normalized_email(data.email)
    with db() as c:
        row=c.execute("SELECT id,password_hash FROM users WHERE email=%s",(email,)).fetchone()
        if not row or not verify(data.password,row["password_hash"]): fail(401,"Проверьте электронную почту и пароль.")
        token=start_session(row["id"],["customer"])
    response.set_cookie("giki_customer",token,max_age=SESSION_LIFETIME,httponly=True,secure=request.url.scheme=="https",samesite="strict")
    return {"role":"customer"}

@app.post("/api/customer/logout", status_code=204)
def logout_customer(request: Request):
    token=request.cookies.get("giki_customer")
    with session_lock: sessions.pop(token,None)
    response=Response(status_code=204)
    response.delete_cookie("giki_customer",httponly=True,secure=request.url.scheme=="https",samesite="strict")
    return response

@app.get("/api/customer/account")
def customer_account(user_id: int|None=Depends(optional_customer)):
    if user_id is None: fail(401,"Войдите в личный кабинет.")
    with db() as c:
        profile=c.execute("SELECT name,email FROM users WHERE id=%s",(user_id,)).fetchone()
        orders=[]
        for row in c.execute("SELECT id FROM orders WHERE user_id=%s ORDER BY id DESC",(user_id,)).fetchall():
            item=summary(c,row["id"]); item["items"]=c.execute("SELECT name_snapshot AS name,qty,price AS price_minor FROM order_items WHERE order_id=%s ORDER BY id",(row["id"],)).fetchall(); item["delivery"]=c.execute("SELECT method,tracking,cost FROM deliveries WHERE order_id=%s",(row["id"],)).fetchone(); orders.append(item)
    return {"profile":profile,"orders":orders}

@app.get("/api/products")
def get_products(lang: str="ru"):
    with db() as c: return product_rows(c,False,lang)

@app.get("/api/products/{pid}")
def get_product(pid:int,lang:str="ru"):
    with db() as c:
        row=c.execute("SELECT p.*,s.on_hand,s.reserved,s.bad,s.on_hand-s.reserved AS available FROM products p JOIN stock_balances s ON s.product_id=p.id WHERE p.id=%s AND p.active",(pid,)).fetchone()
        if not row: fail(404,"Товар не найден.")
        return localized_product(c,row,lang)

@app.get("/api/cart")
def get_cart(request:Request,response:Response):
    cart_id=request.cookies.get(CART_COOKIE)
    if not cart_id: return {"items":[]}
    with db() as c: rows=c.execute("SELECT product_id AS id,qty FROM cart_items WHERE cart_id=%s ORDER BY product_id",(cart_id,)).fetchall()
    response.headers["Cache-Control"]="no-store"; return {"items":rows}

@app.put("/api/cart/{pid}")
def set_cart(pid:int,data:CartInput,request:Request,response:Response,_customer:int|None=Depends(optional_customer)):
    cart_id=request.cookies.get(CART_COOKIE) or token_urlsafe(24)
    with db() as c:
        if not c.execute("SELECT id FROM products WHERE id=%s AND active",(pid,)).fetchone(): fail(404,"Товар не найден.")
        c.execute("INSERT INTO carts(id) VALUES(%s) ON CONFLICT(id) DO UPDATE SET updated_at=now()",(cart_id,))
        if data.qty==0: c.execute("DELETE FROM cart_items WHERE cart_id=%s AND product_id=%s",(cart_id,pid))
        else: c.execute("INSERT INTO cart_items(cart_id,product_id,qty) VALUES(%s,%s,%s) ON CONFLICT(cart_id,product_id) DO UPDATE SET qty=excluded.qty",(cart_id,pid,data.qty))
        c.execute("UPDATE carts SET updated_at=now() WHERE id=%s",(cart_id,)); rows=c.execute("SELECT product_id AS id,qty FROM cart_items WHERE cart_id=%s ORDER BY product_id",(cart_id,)).fetchall()
    response.set_cookie(CART_COOKIE,cart_id,max_age=30*86400,httponly=True,samesite="lax"); return {"items":rows}

@app.get("/api/delivery-options")
def get_delivery_options(lang:str="ru"):
    with db() as c: return [{"code":row["code"],"label":method_label(c,row["code"],lang),"fields":delivery_fields(row["code"],lang)} for row in c.execute("SELECT code FROM delivery_methods WHERE active ORDER BY code").fetchall()]

@app.post("/api/delivery-quote")
def delivery_quote(data:DeliveryQuote):
    with db() as c: return quote(c,data.method,data.destination,data.items,data.lang)

@app.post("/api/orders",status_code=201)
def create_order(data:OrderInput,request:Request,response:Response,user_id:int|None=Depends(optional_customer),idempotency_key:Annotated[str,Header(alias="Idempotency-Key")]=""):
    if not data.terms_version:
        fail(422, "Подтвердите, что прочитали пользовательское соглашение.")
    if data.terms_version != CURRENT_TERMS_VERSION:
        fail(422, "Соглашение обновилось. Обновите страницу и прочитайте новую версию.")
    request_key=data.request_key or idempotency_key
    if not request_key: fail(422,"Для оформления нужен ключ идемпотентности.")
    if not re.fullmatch(r"[+0-9 ()-]{7,30}",data.phone) or sum(ch.isdigit() for ch in data.phone)<7: fail(422,"Проверьте телефон.")
    email=normalized_email(data.email); lines=sorted(data.items,key=lambda item:item.id)
    if len({line.id for line in lines})!=len(lines): fail(422,"Товар не должен повторяться в заказе.")
    payload={"name":data.name,"phone":data.phone,"email":email,"lang":language_code(data.lang),"method":data.method,"destination":data.destination,"items":[line.model_dump() for line in lines]}
    if not data.from_cart: payload["from_cart"] = False
    payload["terms_version"] = data.terms_version
    signature = json_hash(payload)
    cart_id = request.cookies.get(CART_COOKIE) if data.from_cart else None
    with db() as c:
        existing=c.execute("SELECT id,request_hash,user_id FROM orders WHERE request_key=%s FOR UPDATE",(request_key,)).fetchone()
        if existing:
            if existing["request_hash"]!=signature or existing["user_id"]!=user_id: fail(409,"Этот ключ уже использован для другого заказа.")
            return summary(c,existing["id"])
        quote_data=quote(c,data.method,data.destination,lines,data.lang)
        if data.delivery_cost_minor is not None and data.delivery_cost_minor != quote_data["cost_minor"]:
            fail(409,"Стоимость доставки изменилась. Проверьте новый итог и подтвердите заказ.")
        oid = c.execute(
            """INSERT INTO orders(request_key,request_hash,user_id,language_code,name,phone,email,terms_version,terms_confirmed_at)
               VALUES(%s,%s,%s,%s,%s,%s,%s,%s,now()) RETURNING id""",
            (request_key, signature, user_id, language_code(data.lang), data.name, data.phone, email, data.terms_version),
        ).fetchone()["id"]
        c.execute("INSERT INTO deliveries(order_id,method,destination,cost,tariff_id,tariff_version) VALUES(%s,%s,%s,%s,%s,%s)",(oid,data.method,Jsonb(data.destination),quote_data["cost_minor"],quote_data["tariff_id"],quote_data["tariff_version"]))
        for line in lines:
            product=c.execute("SELECT p.*,s.on_hand,s.reserved FROM products p JOIN stock_balances s ON s.product_id=p.id WHERE p.id=%s FOR UPDATE OF s",(line.id,)).fetchone()
            if not product or not product["active"]: fail(409,"Один из товаров больше недоступен.")
            if product["price"]!=line.price_minor: fail(409,f"Цена изменилась: {product['name']}. Обновите корзину.")
            if product["on_hand"]-product["reserved"]<line.qty: fail(409,f"Недостаточно товара: {product['name']}.")
            item=c.execute("INSERT INTO order_items(order_id,product_id,name_snapshot,price,qty) VALUES(%s,%s,%s,%s,%s) RETURNING id",(oid,line.id,product["name"],product["price"],line.qty)).fetchone()
            movement(c,line.id,"reserve",line.qty,order_item=item["id"],reason="Резерв при оформлении",idempotency_key=f"reserve:{item['id']}")
        audit(c,None,"create","order",oid,None,{"status":"pending","user_id":user_id},actor_type="customer" if user_id else "anonymous")
        if cart_id: c.execute("DELETE FROM cart_items WHERE cart_id=%s",(cart_id,))
        result=summary(c,oid)
    if data.from_cart:
        response.delete_cookie(CART_COOKIE)
    return result

# Staff endpoints are intentionally kept in a compact form; all writes are role checked and audited.
@app.get("/api/staff/products",dependencies=[Depends(permission("catalog","manager","admin"))])
def staff_products():
    with db() as c:
        products = product_rows(c, True, "ru")
        translations = {}
        for row in c.execute("SELECT * FROM product_translations").fetchall():
            translations.setdefault(row["product_id"], {})[row["language_code"]] = {
                "name": row["name"], "description": row["description"],
                "tabs": {code: row[code] for code in TABS},
            }
        for product in products:
            product["translations"] = translations.get(product["id"], {})
        return products

@app.get("/api/staff/categories",dependencies=[Depends(permission("catalog","manager","admin"))])
def get_categories():
    with db() as c:
        rows=c.execute("SELECT id,code,name FROM categories ORDER BY id").fetchall()
        for row in rows: row["translations"]={item["language_code"]:{"name":item["name"]} for item in c.execute("SELECT language_code,name FROM category_translations WHERE category_id=%s",(row["id"],)).fetchall()}
        return rows

@app.post("/api/staff/categories",status_code=201)
def new_category(data:CategoryInput,actor=Depends(permission("catalog","admin"))):
    with db() as c:
        code=re.sub(r"[^a-z0-9]+","-",data.name.lower()).strip("-") or token_urlsafe(6); row=c.execute("INSERT INTO categories(code,name) VALUES(%s,%s) RETURNING id,code,name",(code,data.name)).fetchone(); audit(c,actor["id"],"create","category",row["id"],None,row); return row

@app.put("/api/staff/products/{pid}")
def save_product(pid:int,data:ProductInput,actor=Depends(permission("catalog","admin"))):
    if set(data.tabs)-set(TABS): fail(422,"Неизвестный раздел карточки.")
    images=[f"/{value.lstrip('/')}" for value in data.images]
    if any(not re.fullmatch(r"/images/[a-zA-Z0-9_.-]+\.(jpg|jpeg|png|webp)",value,re.I) or not(ROOT/value[1:]).is_file() for value in images): fail(422,"Укажите существующие файлы из папки images.")
    if data.active and (len(set(images))!=4 or any(not data.tabs.get(code,"").strip() for code in TABS) or not data.delivery_methods): fail(422,"Для публикации нужны четыре разных фото, пять разделов и способ доставки.")
    with db() as c:
        before=c.execute("SELECT * FROM products WHERE id=%s",(pid,)).fetchone() if pid else None
        if pid==0:
            pid=c.execute("INSERT INTO products(category_id,sku,name,description,price,active,weight_grams) VALUES(%s,%s,%s,%s,%s,%s,%s) RETURNING id",(data.category_id,data.sku,data.name,data.description,data.price_minor,data.active,data.weight_grams)).fetchone()["id"]; c.execute("INSERT INTO stock_balances(product_id) VALUES(%s)",(pid,))
        elif not before: fail(404,"Товар не найден.")
        else: c.execute("UPDATE products SET category_id=%s,sku=%s,name=%s,description=%s,price=%s,active=%s,weight_grams=%s WHERE id=%s",(data.category_id,data.sku,data.name,data.description,data.price_minor,data.active,data.weight_grams,pid))
        c.execute("DELETE FROM product_images WHERE product_id=%s",(pid,)); c.execute("DELETE FROM product_info_tabs WHERE product_id=%s",(pid,)); c.execute("DELETE FROM product_delivery_methods WHERE product_id=%s",(pid,))
        for position,path in enumerate(images,1): c.execute("INSERT INTO product_images(product_id,position,path) VALUES(%s,%s,%s)",(pid,position,path))
        for code,content in data.tabs.items(): c.execute("INSERT INTO product_info_tabs(product_id,code,content) VALUES(%s,%s,%s)",(pid,code,content.strip()))
        for method in data.delivery_methods:
            if not c.execute("SELECT code FROM delivery_methods WHERE code=%s",(method,)).fetchone(): fail(422,f"Способ доставки не настроен: {method}.")
            c.execute("INSERT INTO product_delivery_methods(product_id,method_code) VALUES(%s,%s)",(pid,method))
        audit(c,actor["id"],"update" if before else "create","product",pid,before,data.model_dump()); return {"id":pid}

@app.put("/api/staff/products/{pid}/translations/{lang}")
def save_product_translation(pid:int,lang:str,data:TranslationInput,actor=Depends(permission("catalog","admin"))):
    if lang not in SUPPORTED_LANGUAGES or set(data.tabs)-set(TABS): fail(422,"Неизвестный язык или раздел карточки.")
    with db() as c:
        values=[data.tabs.get(code,"") for code in TABS]; c.execute("INSERT INTO product_translations(product_id,language_code,name,description,delivery,size,care,materials,information) VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT(product_id,language_code) DO UPDATE SET name=excluded.name,description=excluded.description,delivery=excluded.delivery,size=excluded.size,care=excluded.care,materials=excluded.materials,information=excluded.information",(pid,lang,data.name,data.description,*values)); audit(c,actor["id"],"update","product_translation",f"{pid}:{lang}",None,data.model_dump())
    return {"ok":True}

@app.put("/api/staff/categories/{cid}/translations/{lang}")
def save_category_translation(cid:int,lang:str,data:CategoryTranslationInput,actor=Depends(permission("catalog","admin"))):
    if lang not in SUPPORTED_LANGUAGES: fail(422,"Неизвестный язык.")
    with db() as c: c.execute("INSERT INTO category_translations(category_id,language_code,name) VALUES(%s,%s,%s) ON CONFLICT(category_id,language_code) DO UPDATE SET name=excluded.name",(cid,lang,data.name)); return {"ok":True}

@app.get("/api/staff/stock",dependencies=[Depends(permission("orders","manager","admin"))])
def stock():
    with db() as c: return c.execute("SELECT p.id,p.sku,p.name,s.on_hand,s.reserved,s.bad,s.on_hand-s.reserved AS available FROM products p JOIN stock_balances s ON s.product_id=p.id ORDER BY p.id").fetchall()

@app.get("/api/staff/inventory",dependencies=[Depends(permission("orders","manager","admin"))])
def inventory():
    with db() as c: return c.execute("SELECT * FROM inventory_operations ORDER BY id DESC").fetchall()

@app.post("/api/staff/stock")
def stock_action(data:Receipt,actor=Depends(permission("orders","admin"))):
    with db() as c:
        result=set_balance(c,data.id,data.qty,actor["id"],data.reason) if data.action=="adjust" else movement(c,data.id,{"receipt":"receipt","writeoff":"writeoff"}[data.action],data.qty,actor["id"],reason=data.reason)
        audit(c,actor["id"],data.action,"stock",data.id,None,result); return result

@app.get("/api/staff/orders",dependencies=[Depends(permission("orders","manager","admin"))])
def list_orders():
    with db() as c:
        result=c.execute("SELECT id,name,phone,email,status,language_code,created_at,expires_at FROM orders ORDER BY id DESC").fetchall()
        for order in result:
            order["items"]=c.execute("SELECT * FROM order_items WHERE order_id=%s ORDER BY id",(order["id"],)).fetchall(); order["delivery"]=c.execute("SELECT * FROM deliveries WHERE order_id=%s",(order["id"],)).fetchone(); order["returns"]=c.execute("SELECT r.*,EXISTS(SELECT 1 FROM payments p WHERE p.return_id=r.id) AS refunded FROM returns r WHERE r.order_id=%s ORDER BY r.id",(order["id"],)).fetchall()
            for ret in order["returns"]: ret["items"]=c.execute("SELECT * FROM return_items WHERE return_id=%s ORDER BY id",(ret["id"],)).fetchall()
        return result

def lock_order(c,oid):
    row=c.execute("SELECT * FROM orders WHERE id=%s FOR UPDATE",(oid,)).fetchone()
    if not row: fail(404,"Заказ не найден.")
    return row

@app.post("/api/staff/orders/{oid}/action")
def order_action(oid:int,data:OrderAction,actor=Depends(permission("orders","admin"))):
    with db() as c:
        order=lock_order(c,oid); transitions={"pay":("paid",{"pending"}),"cancel":("cancelled",{"pending","paid"}),"ship":("shipped",{"paid"}),"complete":("complete",{"shipped"})}; target,allowed=transitions[data.action]
        if order["status"] not in allowed: fail(409,"Действие недоступно для текущего состояния заказа.")
        if data.action=="pay": c.execute("INSERT INTO payments(order_id,kind,amount) VALUES(%s,'pay',%s)",(oid,summary(c,oid)["total_minor"]))
        if data.action=="cancel":
            for line in c.execute("SELECT id,product_id,qty FROM order_items WHERE order_id=%s ORDER BY product_id",(oid,)).fetchall(): movement(c,line["product_id"],"release",line["qty"],actor["id"],order_item=line["id"],reason="Отмена заказа")
            if order["status"]=="paid": c.execute("INSERT INTO payments(order_id,kind,amount) VALUES(%s,'cancel',%s)",(oid,summary(c,oid)["total_minor"]))
        if data.action=="ship":
            if not data.tracking.strip() or not data.return_notice_given or not data.return_notice_version.strip(): fail(422,"Укажите трек-номер и версию вручённой информации о возврате.")
            c.execute("UPDATE deliveries SET tracking=%s,handed_at=now(),return_notice_given=true,return_notice_version=%s WHERE order_id=%s",(data.tracking.strip(),data.return_notice_version.strip(),oid))
            for line in c.execute("SELECT id,product_id,qty FROM order_items WHERE order_id=%s ORDER BY product_id",(oid,)).fetchall(): movement(c,line["product_id"],"ship",line["qty"],actor["id"],order_item=line["id"],reason="Передача в доставку")
        c.execute("UPDATE orders SET status=%s,cancelled_at=CASE WHEN %s='cancelled' THEN now() ELSE cancelled_at END WHERE id=%s",(target,target,oid)); audit(c,actor["id"],data.action,"order",oid,{"status":order["status"]},{"status":target}); return summary(c,oid)

@app.post("/api/staff/orders/{oid}/returns",status_code=201)
def open_return(oid:int,data:ReturnRequest,actor=Depends(permission("orders","admin"))):
    if len({item.order_item_id for item in data.items})!=len(data.items): fail(422,"Позиция не должна повторяться в обращении.")
    with db() as c:
        order=lock_order(c,oid)
        if order["status"] not in {"shipped","complete"}: fail(409,"Возврат регистрируется после передачи заказа в доставку.")
        rid=c.execute("INSERT INTO returns(order_id,basis,demand,requested_on,delivered_on,warranty,reverse_method) VALUES(%s,%s,%s,COALESCE(%s::date,CURRENT_DATE),%s::date,%s,%s) RETURNING id",(oid,data.basis,data.demand,data.requested_on,data.delivered_on,data.warranty,data.reverse_method)).fetchone()["id"]
        for item in data.items:
            row=c.execute("SELECT i.qty-COALESCE((SELECT sum(ri.qty) FROM return_items ri JOIN returns r ON r.id=ri.return_id WHERE ri.order_item_id=i.id AND r.status<>'rejected'),0) AS remaining FROM order_items i WHERE i.order_id=%s AND i.id=%s",(oid,item.order_item_id)).fetchone()
            if not row or row["remaining"]<item.qty: fail(409,"Количество в возврате превышает доступный лимит позиции.")
            c.execute("INSERT INTO return_items(return_id,order_item_id,reason,qty) VALUES(%s,%s,%s,%s)",(rid,item.order_item_id,item.reason,item.qty))
        audit(c,actor["id"],"create","return",rid,None,{"order_id":oid,"basis":data.basis}); return {"id":rid,"status":"open"}

@app.post("/api/staff/returns/{rid}/action")
def return_action(rid:int,data:ReturnAction,actor=Depends(permission("orders","admin"))):
    with db() as c:
        ret=c.execute("SELECT * FROM returns WHERE id=%s FOR UPDATE",(rid,)).fetchone()
        if not ret: fail(404,"Возврат не найден.")
        lock_order(c,ret["order_id"]); state=ret["status"]
        if data.action=="inspect":
            if state!="open": fail(409,"Обращение уже обработано.")
            c.execute("UPDATE returns SET status='checking' WHERE id=%s",(rid,)); return {"status":"checking"}
        if data.action=="reject":
            if state not in {"open","checking"}: fail(409,"Обращение уже обработано.")
            c.execute("UPDATE returns SET status='rejected',rejection_reason=%s WHERE id=%s",(data.reason,rid)); return {"status":"rejected"}
        if data.action=="refund":
            if state!="accepted": fail(409,"Сначала завершите осмотр возврата.")
            amount=data.amount_minor if data.amount_minor is not None else sum(row["price"]*row["qty"] for row in c.execute("SELECT oi.price,ri.qty FROM return_items ri JOIN order_items oi ON oi.id=ri.order_item_id WHERE ri.return_id=%s",(rid,)).fetchall())
            c.execute("INSERT INTO payments(order_id,return_id,order_item_id,kind,amount) VALUES(%s,%s,%s,%s,%s)",(ret["order_id"],rid,data.order_item_id,data.payment_kind,amount)); return {"status":state,"refunded":True}
        if state not in {"open","checking"}: fail(409,"Обращение уже обработано.")
        actual=c.execute("SELECT ri.id,ri.qty,oi.product_id FROM return_items ri JOIN order_items oi ON oi.id=ri.order_item_id WHERE ri.return_id=%s ORDER BY oi.product_id",(rid,)).fetchall(); checks={item.id:item for item in data.items}
        if set(checks)!={item["id"] for item in actual} or any(checks[item["id"]].good+checks[item["id"]].bad!=item["qty"] for item in actual): fail(422,"Заполните результат осмотра: годное + брак = принятое количество.")
        for item in actual:
            check=checks[item["id"]]; c.execute("UPDATE return_items SET good=%s,bad=%s WHERE id=%s",(check.good,check.bad,item["id"]))
            if check.good: movement(c,item["product_id"],"return_good",check.good,actor["id"],return_item=item["id"],reason="Приёмка годного возврата")
            if check.bad: movement(c,item["product_id"],"return_bad",check.bad,actor["id"],return_item=item["id"],reason="Приёмка бракованного возврата")
        c.execute("UPDATE returns SET status='accepted',completed_at=now() WHERE id=%s",(rid,)); return {"status":"accepted"}

@app.get("/api/staff/reports",dependencies=[Depends(permission("manager","admin"))])
def reports(start:str,end:str):
    with db() as c:
        orders=c.execute("SELECT status,count(*)::int AS count FROM orders WHERE created_at >= %s::date AND created_at < (%s::date + interval '1 day') GROUP BY status ORDER BY status",(start,end)).fetchall(); deliveries=c.execute("SELECT method,count(*)::int AS count FROM deliveries WHERE handed_at >= %s::date AND handed_at < (%s::date + interval '1 day') GROUP BY method ORDER BY method",(start,end)).fetchall(); returns=c.execute("SELECT count(*)::int AS count,COALESCE(sum(ri.good),0)::int AS good,COALESCE(sum(ri.bad),0)::int AS bad FROM returns r JOIN return_items ri ON ri.return_id=r.id WHERE r.status='accepted' AND r.completed_at >= %s::date AND r.completed_at < (%s::date + interval '1 day')",(start,end)).fetchone(); revenue=c.execute("SELECT COALESCE(sum(CASE WHEN kind='pay' THEN amount WHEN kind IN ('refund','cancel') THEN -amount ELSE 0 END),0)::bigint AS value FROM payments WHERE created_at >= %s::date AND created_at < (%s::date + interval '1 day')",(start,end)).fetchone()["value"]; return {"orders":orders,"deliveries":deliveries,"returns":returns,"revenue_minor":revenue}

@app.get("/api/staff/audit",dependencies=[Depends(permission("admin","manager"))])
def audit_records(start:str,end:str,staff_id:int|None=None,object_type:str|None=None):
    with db() as c:
        clauses=["created_at >= %s::date","created_at < (%s::date + interval '1 day')"]; params=[start,end]
        if staff_id: clauses.append("staff_id=%s"); params.append(staff_id)
        if object_type: clauses.append("object_type=%s"); params.append(object_type)
        return c.execute(f"SELECT * FROM audit_log WHERE {' AND '.join(clauses)} ORDER BY id DESC LIMIT 500",params).fetchall()

@app.get("/api/staff/users",dependencies=[Depends(permission("admin"))])
def get_staff_users():
    with db() as c:
        rows=c.execute("SELECT id,login,blocked,role FROM staff ORDER BY id").fetchall()
        for row in rows: row["roles"]=staff_roles(c,row["id"])
        return rows

@app.post("/api/staff/users",status_code=201)
def create_staff_user(data:EmployeeInput,actor=Depends(permission("admin"))):
    with db() as c:
        row=c.execute("INSERT INTO staff(login,password_hash,role) VALUES(%s,%s,%s) RETURNING id,login,blocked",(data.login,hash_password(data.password),data.roles[0])).fetchone()
        for role in set(data.roles): c.execute("INSERT INTO staff_roles(staff_id,role) VALUES(%s,%s)",(row["id"],role))
        audit(c,actor["id"],"create","staff",row["id"],None,{"login":data.login,"roles":data.roles}); return {**row,"roles":data.roles}

@app.put("/api/staff/users/{sid}")
def update_staff_user(sid:int,data:EmployeeUpdate,actor=Depends(permission("admin"))):
    with db() as c:
        before=c.execute("SELECT login,role,blocked FROM staff WHERE id=%s",(sid,)).fetchone()
        if not before: fail(404,"Сотрудник не найден.")
        c.execute("UPDATE staff SET role=%s,blocked=%s WHERE id=%s",(data.roles[0],data.blocked,sid)); c.execute("DELETE FROM staff_roles WHERE staff_id=%s",(sid,))
        for role in set(data.roles): c.execute("INSERT INTO staff_roles(staff_id,role) VALUES(%s,%s)",(sid,role))
        audit(c,actor["id"],"update","staff",sid,before,data.model_dump()); return {"id":sid,"roles":data.roles,"blocked":data.blocked}

@app.get("/api/staff/languages", dependencies=[Depends(permission("admin", "catalog", "orders"))])
def staff_languages():
    return languages()

@app.post("/api/staff/languages",status_code=201)
def create_language(data:LanguageInput,actor=Depends(permission("admin"))):
    with db() as c: row=c.execute("INSERT INTO languages(code,name) VALUES(%s,%s) RETURNING code,name",(data.code.lower(),data.name)).fetchone(); audit(c,actor["id"],"create","language",data.code,None,row); return row

@app.get("/api/staff/delivery-options",dependencies=[Depends(permission("orders","admin"))])
def delivery_settings():
    with db() as c:
        methods=c.execute("SELECT code,name,active FROM delivery_methods ORDER BY code").fetchall(); rules=c.execute("SELECT * FROM delivery_rules ORDER BY id DESC").fetchall(); tariffs=c.execute("SELECT id,method_code AS method,service,destination_key,min_weight_grams,max_weight_grams,cost AS cost_minor,version,active FROM delivery_tariffs ORDER BY id DESC").fetchall(); translations={}
        for method in methods: translations[method["code"]]={row["language_code"]:{"name":row["name"]} for row in c.execute("SELECT language_code,name FROM delivery_translations WHERE method_code=%s",(method["code"],)).fetchall()}
        return {"methods":methods,"rules":rules,"tariffs":tariffs,"translations":translations}

@app.post("/api/staff/delivery-rules")
def create_delivery_rule(data:DeliveryRuleInput,actor=Depends(permission("orders","admin"))):
    with db() as c: row=c.execute("INSERT INTO delivery_rules(method_code,service,destination_key,max_weight_grams,active) VALUES(%s,%s,%s,%s,%s) RETURNING *",(data.method,data.service,data.destination_key,data.max_weight_grams,data.active)).fetchone(); audit(c,actor["id"],"create","delivery_rule",row["id"],None,row); return row

@app.post("/api/staff/delivery-tariffs")
def create_delivery_tariff(data:DeliveryTariffInput,actor=Depends(permission("orders","admin"))):
    if data.max_weight_grams<=data.min_weight_grams: fail(422,"Верхняя граница веса должна быть больше нижней.")
    with db() as c: row=c.execute("INSERT INTO delivery_tariffs(method_code,service,destination_key,min_weight_grams,max_weight_grams,cost) VALUES(%s,%s,%s,%s,%s,%s) RETURNING id,method_code AS method,service,destination_key,min_weight_grams,max_weight_grams,cost AS cost_minor,version,active",(data.method,data.service,data.destination_key,data.min_weight_grams,data.max_weight_grams,data.cost_minor)).fetchone(); audit(c,actor["id"],"create","delivery_tariff",row["id"],None,row); return row

@app.put("/api/staff/delivery-options/{code}/translations/{lang}")
def save_delivery_translation(code:str,lang:str,data:DeliveryTranslationInput,actor=Depends(permission("orders","admin"))):
    if lang not in SUPPORTED_LANGUAGES: fail(422,"Неизвестный язык.")
    with db() as c: c.execute("INSERT INTO delivery_translations(method_code,language_code,name) VALUES(%s,%s,%s) ON CONFLICT(method_code,language_code) DO UPDATE SET name=excluded.name",(code,lang,data.name)); audit(c,actor["id"],"update","delivery_translation",f"{code}:{lang}",None,data.model_dump()); return {"ok":True}

app.mount("/images",StaticFiles(directory=ROOT/"images"),name="images")
PAGES={"index.html","cart.html","catalog.html","product.html","checkout.html","terms-v1.html","staff.html","style.css","flows.css","api.js","i18n.js","cart-storage.js","cart.js","catalog-page.js","catalog.js","checkout.js","mega-menu.js","products.js","product.js","staff.js","favorites.html","favorites.js","account.html","account.js"}

@app.get("/",include_in_schema=False)
def index(): return FileResponse(ROOT/"index.html")

@app.get("/{name}",include_in_schema=False)
def static(name:str):
    if name not in PAGES: fail(404,"Страница не найдена.")
    return FileResponse(ROOT/name)
