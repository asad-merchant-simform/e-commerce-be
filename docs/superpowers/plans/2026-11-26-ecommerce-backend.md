# E-commerce Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an Express + TypeScript + Prisma + PostgreSQL backend that proxies dummyjson products, authenticates one seeded user, and persists cart and orders.

**Architecture:** Feature modules (`products`, `auth`, `cart`, `orders`), each with `routes → controller → service` and a zod `schema`. A thin `lib/dummyjson.ts` client is the only code that touches the upstream API. Prisma is the only code that touches PG. Money maths lives in one pure function (`cart/pricing.ts`).

**Tech Stack:** Node 20+, Express 4, TypeScript, Prisma 6 (pin `prisma@^6`, `@prisma/client@^6`), PostgreSQL, zod, jsonwebtoken, bcryptjs, cookie-parser, helmet, cors, express-rate-limit, morgan, vitest, supertest, tsx.

**Spec:** `docs/superpowers/specs/2026-11-26-ecommerce-backend-design.md`

## Global Constraints

- All routes under `/api`. Error body is always `{ error: { code, message } }`; never include stack traces or upstream error text.
- Status mapping: validation 400, unauthenticated 401, upstream 404 → 404, other upstream failure/timeout → 502.
- Upstream base `https://dummyjson.com`, fetch timeout 5s.
- JWT expiry 7d; cookie `httpOnly`, `sameSite=lax`, `secure` only when `NODE_ENV=production`.
- Shipping 20 flat; 0 when subtotal ≥ 500 or cart empty.
- `TAX_RATE` is a percent (0–100, default 0). Tax = subtotal × TAX_RATE / 100, rounded to 2 decimals.
- Card number/expiry/CVC/name are validated then discarded: never stored, never logged. Card number is 12 digits, expiry `MM/YY` (FE sends `MM / YY`-style input, accept optional spaces around `/`), CVC 3 digits.
- Cart stores only `productId` + `quantity`; Order items snapshot title/thumbnail/price.
- `OrderStatus`: `PENDING, IN_PROGRESS, SHIPPED, DELIVERED, CANCELLED`, picked at random at checkout via an injectable picker, never changed afterwards.
- Env vars: `DATABASE_URL, JWT_SECRET, CLIENT_ORIGIN, TAX_RATE, SEED_USER_EMAIL, SEED_USER_PASSWORD, PORT, NODE_ENV`.
- Commit after each task. The directory is not yet a git repo; Task 1 runs `git init`.

## Review Focus

1. `GET /products/abc` (non-numeric id) → 400, not a 502 from upstream. Owned by Task 4.
2. `GET /products?limit=-5` or `limit=100000` or `skip=abc` → 400. Owned by Task 4.
3. Tampered, expired or missing JWT cookie on any protected route → 401 (never 500). Owned by Task 5.
4. Cart `quantity` of 0, negative, fractional, or > 99 on add/patch; adding a product id that upstream 404s must not create a `CartItem`. Owned by Task 7.
5. Checkout with an empty cart → 400 and no `Order` row; a failure mid-transaction leaves the cart intact; subtotal exactly 500 gives free shipping; money never shows float artefacts (e.g. 0.1+0.2). Owned by Tasks 6 and 8.

---

### Task 1: Project scaffold, config, app skeleton

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `.env.example`, `.env.test.example`
- Create: `src/config/env.ts`, `src/app.ts`, `src/server.ts`, `src/lib/errors.ts`, `src/middleware/error.ts`, `src/middleware/validate.ts`
- Test: `src/app.test.ts`

**Interfaces:**
- Produces:
  - `env: { DATABASE_URL: string; JWT_SECRET: string; CLIENT_ORIGIN: string; TAX_RATE: number; PORT: number; NODE_ENV: 'development'|'test'|'production'; SEED_USER_EMAIL?: string; SEED_USER_PASSWORD?: string }` from `config/env.ts` (zod-parsed at import; throws on invalid, e.g. `TAX_RATE=150`).
  - `class AppError extends Error { constructor(status: number, code: string, message: string) }` in `lib/errors.ts`.
  - `createApp(): express.Express` in `app.ts` (helmet, cors with `credentials:true` and origin `env.CLIENT_ORIGIN`, `express.json()`, cookie-parser, morgan skipped in test, `/api` router mount point, 404 handler, error middleware).
  - `validate(schema: ZodSchema, source: 'body'|'query'|'params'): RequestHandler` — on failure calls `next(new AppError(400,'VALIDATION_ERROR',msg))`; on success replaces `req[source]` with parsed data.
  - `errorHandler` converts `AppError` to `{error:{code,message}}`; unknown errors → 500 `INTERNAL_ERROR` with generic message.

- [ ] **Step 1:** `git init`; create `package.json` with scripts `dev` (tsx watch src/server.ts), `build` (tsc), `start`, `test` (vitest run), `db:migrate`, `db:seed`; install the stack above. Add `.gitignore` (`node_modules`, `dist`, `.env`, `.env.test`).
- [ ] **Step 2: Write failing tests** in `src/app.test.ts` using supertest: `GET /api/health` → 200 `{status:'ok'}`; `GET /api/nope` → 404 `{error:{code:'NOT_FOUND'}}`; a route that throws a plain `Error` → 500 with body not containing the thrown message; `validate` with a bad body → 400 `VALIDATION_ERROR`.
- [ ] **Step 3: Run** `npx vitest run src/app.test.ts` — Expected: FAIL (modules missing).
- [ ] **Step 4: Implement** the files in Interfaces. `env.ts` coerces `TAX_RATE` with `z.coerce.number().min(0).max(100).default(0)`; `.env.test` is loaded by vitest config (`test.env` or `dotenv`).
- [ ] **Step 5: Run** the same command — Expected: PASS.
- [ ] **Step 6: Commit** `chore: scaffold express ts app with config and error handling`.

### Task 2: Prisma schema, migration, seed

**Files:**
- Create: `prisma/schema.prisma`, `prisma/seed.ts`, `src/lib/prisma.ts`, `src/test/db.ts`
- Test: `prisma/seed.test.ts`

**Interfaces:**
- Produces: `prisma: PrismaClient` singleton from `lib/prisma.ts`; `resetDb(): Promise<void>` from `test/db.ts` (truncates all tables `RESTART IDENTITY CASCADE`); `seedUser(prisma: PrismaClient, email: string, password: string): Promise<User>` exported from `prisma/seed.ts` (upsert by email, bcrypt hash cost 10, `userName = email.split('@')[0]`).

- [ ] **Step 1:** Write `schema.prisma` per spec Data model: `User`, `Cart` (userId unique), `CartItem` (`@@unique([cartId, productId])`, onDelete Cascade), `Order` (`orderNumber String @unique`, Decimal(10,2) for subtotal/shippingCharge/tax/total, `delivery` as enum `DeliveryMethod {STANDARD EXPRESS}`, `status OrderStatus`), `OrderItem` (Decimal(10,2) price, onDelete Cascade). Order numbers come from a Postgres sequence: add `orderSeq Int @default(autoincrement())` as a unique column on `Order` and derive `orderNumber = 'VT-' + (10000 + orderSeq)` in the orders service (my call; resolves the spec's builder choice).
- [ ] **Step 2: Write failing test** `seed.test.ts`: `seedUser` twice with the same email yields one `User` row; `passwordHash !== password`; `bcrypt.compare(password, hash)` is true.
- [ ] **Step 3:** Run `npx prisma migrate dev --name init` against the dev DB, and confirm test DB with `npx prisma migrate deploy` using `.env.test`. Run `npx vitest run prisma/seed.test.ts` — Expected: FAIL then PASS after Step 4.
- [ ] **Step 4: Implement** `seedUser`, `prisma.ts`, `resetDb`; seed script main reads `SEED_USER_EMAIL`/`SEED_USER_PASSWORD` and exits non-zero if missing. Wire `"prisma": {"seed": "tsx prisma/seed.ts"}`.
- [ ] **Step 5:** Run the test — Expected: PASS.
- [ ] **Step 6: Commit** `feat: add prisma schema, migration and seed`.

### Task 3: dummyjson client

**Files:**
- Create: `src/lib/dummyjson.ts`, `src/lib/dummyjson.types.ts`
- Test: `src/lib/dummyjson.test.ts`

**Interfaces:**
- Produces:
  - `type Product = { id:number; title:string; description:string; category:string; price:number; thumbnail:string; [k:string]:unknown }`
  - `type ProductList = { products: Product[]; total:number; skip:number; limit:number }`
  - `getProduct(id: number): Promise<Product>` — upstream 404 → `AppError(404,'PRODUCT_NOT_FOUND',…)`.
  - `listProducts(opts:{ category?: string; limit:number; skip:number }): Promise<ProductList>` — `category` absent/`all` hits `/products`, else `/products/category/{category}`.
  - `getProductsByIds(ids:number[]): Promise<Map<number, Product|null>>` — parallel `getProduct`, a 404 maps to `null`, other errors propagate.
  - All upstream non-404 failures and timeouts → `AppError(502,'UPSTREAM_ERROR','Product service unavailable')`.

- [ ] **Step 1: Write failing tests** (stub global `fetch` with `vi.stubGlobal`): correct URLs for all/category; 404 → 404 AppError; 500 → 502; fetch rejecting/aborting → 502; `getProductsByIds` returns `null` for a 404 id and the product for others; request uses an `AbortSignal` with 5s timeout.
- [ ] **Step 2:** Run `npx vitest run src/lib/dummyjson.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** with a private `request<T>(path)` using `AbortSignal.timeout(5000)`.
- [ ] **Step 4:** Run — Expected: PASS.
- [ ] **Step 5: Commit** `feat: add dummyjson client`.

### Task 4: Products module

**Files:**
- Create: `src/modules/products/{schema,service,controller,routes}.ts`, `src/routes.ts` (mounts module routers at `/api`)
- Test: `src/modules/products/products.test.ts`

**Interfaces:**
- Consumes: `listProducts`, `getProduct` (Task 3); `validate` (Task 1).
- Produces: `productsRouter` mounted at `/api/products`; `getFrontPage(): Promise<{beauty:ProductList; groceries:ProductList; smartphones:ProductList; watches:ProductList}>` (categories beauty, groceries, smartphones, `mens-watches`, limit 1, in parallel).
- Query schema: `category` enum `all|groceries|smartphones` default `all`; `limit` int 1–100 default 10; `skip` int ≥ 0 default 0. Params: `id` positive int.
- Route order: `/front-page` must be registered before `/:id`.

- [ ] **Step 1: Write failing supertest tests** (mock `lib/dummyjson`): front-page returns 4 keys and calls upstream once per category with limit 1; list defaults to limit 10 skip 0; `?category=groceries&skip=10` passes through; `limit=-5`, `limit=100000`, `skip=abc`, `category=toys` → 400; `/products/abc` → 400; `/products/1` → 200; upstream-404 id → 404; upstream failure → 502.
- [ ] **Step 2:** Run `npx vitest run src/modules/products` — Expected: FAIL.
- [ ] **Step 3: Implement** the module and mount in `src/routes.ts` / `app.ts`.
- [ ] **Step 4:** Run — Expected: PASS.
- [ ] **Step 5: Commit** `feat: add products endpoints`.

### Task 5: Auth module

**Files:**
- Create: `src/modules/auth/{schema,service,controller,routes}.ts`, `src/middleware/auth.ts`
- Test: `src/modules/auth/auth.test.ts`

**Interfaces:**
- Consumes: `prisma`, `resetDb`, `seedUser` (Task 2); `env.JWT_SECRET`.
- Produces:
  - `requireAuth: RequestHandler` — reads cookie `token`, verifies JWT `{sub: userId}`; sets `req.userId: number`; any missing/invalid/expired token → `AppError(401,'UNAUTHENTICATED',…)`. Add `declare global { namespace Express { interface Request { userId?: number } } }`.
  - `login(email: string, password: string): Promise<{ token: string; user: { userId:number; userName:string; email:string } }>` — same `401 INVALID_CREDENTIALS` for unknown email and wrong password (no user enumeration; compare against a dummy hash when user missing).
  - Routes: `POST /api/auth/login` (body `{email: email, password: string min 1}`, rate-limited 10 req/min/IP via express-rate-limit, disabled when `NODE_ENV=test` unless the test opts in), `POST /api/auth/logout` (requireAuth, clears cookie), `GET /api/auth/me` (requireAuth).

- [ ] **Step 1: Write failing tests:** login success sets `httpOnly` cookie and returns user; wrong password and unknown email both 401 with identical body; invalid email format → 400; `/me` with cookie → 200; `/me` without cookie, with garbage token, with token signed by another secret, and with an expired token → 401; logout clears cookie and a following `/me` (without cookie) → 401; 11th rapid login → 429.
- [ ] **Step 2:** Run `npx vitest run src/modules/auth` — Expected: FAIL.
- [ ] **Step 3: Implement** (bcryptjs compare, `jsonwebtoken` sign with `expiresIn:'7d'`).
- [ ] **Step 4:** Run — Expected: PASS.
- [ ] **Step 5: Commit** `feat: add cookie-jwt auth for seeded user`.

### Task 6: Pricing (pure money maths)

**Files:**
- Create: `src/modules/cart/pricing.ts`
- Test: `src/modules/cart/pricing.test.ts`

**Interfaces:**
- Produces: `type Totals = { totalItems:number; subtotal:number; shippingCharge:number; tax:number; total:number }`; `computeTotals(lines:{price:number; quantity:number}[], taxRatePercent:number): Totals`. Internally integer cents; outputs numbers with ≤ 2 decimals.

- [ ] **Step 1: Write failing tests:** empty lines → all zeros incl. shipping 0; subtotal 499.99 → shipping 20; subtotal exactly 500 → shipping 0; subtotal 500.01 → 0; tax rate 8 on 100 → 8; tax rate 0 → 0; `0.1 + 0.2` priced lines give subtotal exactly `0.3`; tax rounding (e.g. 19.99 × 7.5% = 1.50 after round-half-up); `totalItems` sums quantities; `total = subtotal + shipping + tax`.
- [ ] **Step 2:** Run `npx vitest run src/modules/cart/pricing.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** with cents; tax = `Math.round(subtotalCents * rate / 100)`.
- [ ] **Step 4:** Run — Expected: PASS.
- [ ] **Step 5: Commit** `feat: add cart pricing`.

### Task 7: Cart module

**Files:**
- Create: `src/modules/cart/{schema,service,controller,routes}.ts`
- Test: `src/modules/cart/cart.test.ts`

**Interfaces:**
- Consumes: `requireAuth`, `req.userId` (Task 5); `getProduct`, `getProductsByIds` (Task 3); `computeTotals` (Task 6); `env.TAX_RATE`.
- Produces:
  - `type CartView = { items: {id:number; title:string; description:string; category:string; price:number; thumbnail:string; quantity:number}[]; totalItems:number; subtotal:number; shippingCharge:number; tax:number; total:number }`
  - `getCart(userId:number): Promise<CartView>` — lazily creates the `Cart` row; items whose product is `null` upstream are omitted from `items` and totals (my call, resolves spec builder choice).
  - `addItem(userId:number, productId:number, quantity:number): Promise<CartView>` — verifies product exists via `getProduct` before writing; upserts and increments; resulting quantity capped at 99 → `400 QUANTITY_LIMIT`.
  - `setQuantity(userId, productId, quantity): Promise<CartView>` — `0` deletes; item not in cart → 404 `ITEM_NOT_IN_CART`.
  - `removeItem(userId, productId): Promise<CartView>` — idempotent.
  - Schemas: `quantity` int 1–99 for add; int 0–99 for patch; `productId` positive int.
  - Routes under `/api/cart`, all behind `requireAuth`. `/checkout` is added in Task 8.

- [ ] **Step 1: Write failing tests** (DB real, dummyjson mocked): empty cart view; add creates item and totals match `computeTotals`; adding same product twice increments; quantities `0`, `-1`, `1.5`, `100`, `"a"` → 400 on add; PATCH `0` removes; PATCH on absent item → 404; adding a product upstream 404s → 404 and no `CartItem` row; product vanishing upstream after add is omitted from view; DELETE twice → 200 both times; every route 401 without cookie; two users' carts are independent (create a second user directly via prisma).
- [ ] **Step 2:** Run `npx vitest run src/modules/cart/cart.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run — Expected: PASS.
- [ ] **Step 5: Commit** `feat: add persistent cart`.

### Task 8: Checkout and orders

**Files:**
- Create: `src/modules/orders/{schema,service,controller,routes}.ts`, `src/modules/orders/status.ts`
- Modify: `src/modules/cart/routes.ts` (add `POST /checkout` delegating to orders service)
- Test: `src/modules/orders/orders.test.ts`, `src/modules/orders/status.test.ts`

**Interfaces:**
- Consumes: `getCart` (Task 7); `prisma`; `requireAuth`.
- Produces:
  - `type StatusPicker = () => OrderStatus`; `pickRandomStatus: StatusPicker` in `status.ts` using weights (my call): PENDING 15, IN_PROGRESS 30, SHIPPED 25, DELIVERED 25, CANCELLED 5.
  - `checkout(userId:number, input: CheckoutInput, pick?: StatusPicker): Promise<OrderDetail>` — one `prisma.$transaction`: read cart view, reject empty (`400 CART_EMPTY`), create `Order` + `OrderItem` snapshots with computed totals and `orderNumber`, delete the user's `CartItem` rows. Card fields are validated by the schema and are **not** passed beyond the controller.
  - `type CheckoutInput = { email:string; firstName:string; lastName:string; address:string; city:string; postal:string; delivery:'standard'|'express'; card:string; expiry:string; cvc:string; cardName:string }` (zod; all non-empty trimmed; card `/^\d{12}$/`, expiry `/^(0[1-9]|1[0-2])\s*\/\s*\d{2}$/`, cvc `/^\d{3}$/`).
  - `type OrderSummary = { id:number; orderNumber:string; createdAt:string; status:OrderStatus; total:number; title:string; extraItems:number }` (`title` = first item's title, `extraItems` = itemCount − 1).
  - `type OrderDetail = OrderSummary & { subtotal:number; shippingCharge:number; tax:number; delivery:string; shipping:{email,firstName,lastName,address,city,postal}; items:{productId:number; title:string; thumbnail:string; price:number; quantity:number}[] }`
  - `listOrders(userId): Promise<OrderSummary[]>` newest first; `getOrder(userId, id): Promise<OrderDetail>` (404 `ORDER_NOT_FOUND` if missing or another user's).
  - Routes: `GET /api/orders`, `GET /api/orders/:id` (id positive int), `POST /api/cart/checkout`. Make the status picker injectable for tests via `createApp({ pickStatus })` option (default `pickRandomStatus`).

- [ ] **Step 1: Write failing tests:** `status.test.ts`: over 2000 draws with a seeded `Math.random` stub every returned value is a valid enum member and all five occur. `orders.test.ts`: checkout with a cart of 2 products returns an order with the injected status, snapshot item prices, totals equal to `computeTotals`, `orderNumber` matching `/^VT-\d{5,}$/`, and the user's cart is empty afterwards; two checkouts get different, increasing order numbers; empty cart → 400 `CART_EMPTY` and zero `Order` rows; invalid card (11 digits, `13/25`, 2-digit cvc) → 400 and no order, cart untouched; a thrown error inside the transaction (force by mocking `prisma.orderItem.createMany` to reject) leaves cart items intact and no order; a spy on `console`/morgan output and the DB row JSON never contains the card number or CVC; `GET /orders` returns newest first with `title`/`extraItems`; `GET /orders/:id` for another user's order → 404; later price change upstream does not change a stored order; unauthenticated → 401.
- [ ] **Step 2:** Run `npx vitest run src/modules/orders` — Expected: FAIL.
- [ ] **Step 3: Implement.** Prices for the snapshot come from the cart view read inside the transaction.
- [ ] **Step 4:** Run — Expected: PASS.
- [ ] **Step 5: Commit** `feat: add checkout and orders`.

### Task 9: End-to-end smoke test, README, final verification

**Files:**
- Create: `README.md`, `src/e2e.test.ts`
- Modify: `.env.example` (complete list of env vars)

- [ ] **Step 1: Write failing/novel test** `e2e.test.ts` using one supertest agent: login → add two items → GET cart → checkout → GET /orders shows it → GET /orders/:id → GET cart empty → logout → protected route 401. Also assert CORS: request with `Origin: CLIENT_ORIGIN` gets `access-control-allow-credentials: true`, and a different origin gets no `access-control-allow-origin`.
- [ ] **Step 2:** Run `npx vitest run` — Expected: whole suite PASS after fixing any wiring gaps.
- [ ] **Step 3:** Write `README.md`: setup (`cp .env.example .env`, create DB, `npm run db:migrate`, `npm run db:seed`, `npm run dev`), endpoint table, env var table.
- [ ] **Step 4:** Run `npx tsc --noEmit` and `npx vitest run` — Expected: no type errors, all tests pass. Start the server with `npm run dev` and `curl localhost:$PORT/api/health` → `{"status":"ok"}`; then `curl` the real `/api/products/1` to confirm the live dummyjson path.
- [ ] **Step 5: Commit** `docs: add readme and e2e test`.
