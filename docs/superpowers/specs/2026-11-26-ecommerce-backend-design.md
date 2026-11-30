# E-commerce Backend (Express + TS + Prisma + PG) — Design

## Intent
The React FE in `../client` calls dummyjson directly and keeps auth and cart only in Redux (lost on refresh, login is a stub). Build a BE that (1) proxies/reshapes dummyjson product data, (2) provides real login for one seeded user, and (3) persists the cart in PostgreSQL. The FE then talks only to this BE.

## Goals
- Product endpoints replacing the 3 FE dummyjson calls.
- Login/logout/me with a seeded user, JWT in httpOnly cookie.
- Persistent cart per user with server-computed totals.
- Typed, validated, tested, small codebase.

## Non-goals
- Registration, password reset, roles, multiple users.
- Real payments or real order fulfilment: order status is randomly assigned at creation purely for display (user decision). No status transitions over time.
- Caching/queueing of dummyjson responses.
- FE migration work (separate task; response shapes are kept close to dummyjson to minimise it).

## Anti-goals
- Storing product title/price in our DB as source of truth (stale-data risk).
- Leaking upstream error details or stack traces to the client.

## Constraints
- Express + TypeScript, PostgreSQL, Prisma (user decisions).
- Upstream: `https://dummyjson.com` (public, no key).
- Seeded single user; no signup route.

## Approaches considered
- **Auth:** (A) own users table + bcrypt + JWT cookie — **chosen by user**; (B) proxy dummyjson login — rejected (third-party dependency, not our password check).
- **Data access:** Prisma — **chosen by user**; TypeORM / raw `pg` rejected as heavier / more manual.

## API (all under `/api`)
| Method & path | Auth | Description |
|---|---|---|
| GET `/health` | no | Liveness |
| GET `/products/front-page` | no | 1 product each of beauty, groceries, smartphones, mens-watches (parallel upstream calls) → `{ beauty, groceries, smartphones, watches }` in dummyjson list shape |
| GET `/products?category=all\|groceries\|smartphones&limit=10&skip=0` | no | Paginated list; dummyjson shape `{products,total,skip,limit}` |
| GET `/products/:id` | no | Product detail; 404 if upstream 404 |
| POST `/auth/login` `{email,password}` | no | Verifies bcrypt hash, sets httpOnly cookie, returns `{userId,userName,email}` |
| POST `/auth/logout` | yes | Clears cookie |
| GET `/auth/me` | yes | Current user (FE uses on load to rehydrate auth state / Profile page) |
| GET `/cart` | yes | Cart with items enriched from dummyjson + totals |
| POST `/cart/items` `{productId,quantity}` | yes | Add (increments if exists) |
| PATCH `/cart/items/:productId` `{quantity}` | yes | **Adds** `quantity` (int, -99..99, not 0) to the current quantity; negative subtracts; result exactly 0 removes the line; result < 0 → 400 `INSUFFICIENT_QUANTITY` ("Cannot remove N items: only M in the cart"); result > 99 → 400; item not in cart → 404 (user decision 2026-11-26) |
| DELETE `/cart/items/:productId` | yes | Remove line |
| POST `/cart/checkout` | yes | Body: shipping + delivery + card fields (see below). Validates non-empty cart, creates an Order (snapshotting items/prices/totals) with a random status, clears the cart in one transaction, returns the order |
| GET `/orders` | yes | Current user's orders, newest first (for Profile > Orders): `{id, orderNumber, createdAt, status, total, title, thumbnail, extraItems}` (`title`/`thumbnail` are from the first item) |
| GET `/orders/:id` | yes | Order detail with items, totals, shipping info; 404 if not the user's |

Checkout request: `{email,firstName,lastName,address,city,postal,delivery,card,expiry,cvc,cardName}` (all required, matching the FE form).

Cart response: `{ items:[{id,title,description,category,price,thumbnail,quantity}], totalItems, subtotal, shippingCharge, tax, total }`.

## Data model (Prisma)
- `User`: id, email (unique), userName, firstName, lastName, passwordHash, createdAt. (firstName/lastName added 2026-11-30 at user request; returned by login and `/auth/me`.)
- `User` profile (added 2026-11-30): `phone` (E.164), `dateOfBirth` (date, 1900-01-01..today), `country` (ISO 3166-1 alpha-2), `avatarBase64` + `avatarMime` (png/jpeg/webp, ≤ 1 MB decoded; magic bytes must match declared mime). All optional. API: GET `/countries`, PATCH `/auth/me`, PUT/GET/DELETE `/auth/me/avatar`; `/auth/me` and login return `hasAvatar` but never the image; only the avatar route has a 1500kb JSON body limit.
- `Cart`: id, userId (unique, FK), updatedAt.
- `CartItem`: id, cartId (FK, cascade), productId (int), quantity (int > 0); unique(cartId, productId).
- `Order`: id, orderNumber (unique, e.g. `VT-10482`, sequential), userId (FK), status (enum), subtotal, shippingCharge, tax, total (Decimal), delivery (`standard|express`), email, firstName, lastName, address, city, postal, createdAt.
- `OrderItem`: id, orderId (FK, cascade), productId, title, thumbnail, price (snapshot at checkout), quantity.
- `OrderStatus` enum (my call): `PENDING, IN_PROGRESS, SHIPPED, DELIVERED, CANCELLED`. At checkout the service picks one at random (injectable picker so tests are deterministic). Weighted toward non-cancelled so the demo looks sensible (my call).
- **Card data is never stored or logged.** Card number/expiry/CVC/name are validated for format (same rules as FE: 12 digits as the FE currently checks, `MM/YY`, 3-digit CVC) and discarded. Rationale: storing PAN/CVC is a PCI problem and the data is not needed.
- Seed script creates the one user from env (`SEED_USER_EMAIL`, `SEED_USER_PASSWORD`), idempotent (upsert).

## Business rules (carried over from FE cart-slice)
- Shipping: 20 flat; free (0) when subtotal ≥ 500 or cart empty.
- Tax: `TAX_RATE` env is a **percent** (e.g. `8` = 8%), default 0 (user decision on units; default is my call since FE never set tax). Tax = subtotal × TAX_RATE / 100, rounded to 2 decimals; env validated as a number in 0–100.
- Prices come live from dummyjson at read time. If a product disappears upstream, line is flagged/dropped from totals (builder decides exact flag; keep simple).

## Structure & stack (my calls)
`src/{app.ts,server.ts,config/env.ts,modules/{products,auth,cart,orders}/{routes,controller,service,schema}.ts,lib/{dummyjson.ts,prisma.ts},middleware/{auth,error,validate}.ts}`, `prisma/{schema.prisma,seed.ts}`.
Libs: express, zod (validation + env), jsonwebtoken, bcryptjs, cookie-parser, helmet, cors (origin = `CLIENT_ORIGIN`, credentials true), pino-lite/morgan logging. Tests: vitest + supertest (dummyjson mocked; PG via a real test DB schema). Dev: tsx. JWT expiry 7d, cookie `httpOnly`, `sameSite=lax`, `secure` in prod. Login has basic rate limiting.

## Error handling
Single error middleware → `{ error: { code, message } }`. Upstream failure → 502; upstream 404 → 404; validation → 400; unauthenticated → 401. Upstream fetch has a timeout (5s).

## Left to the builder
Order number generation (DB sequence vs counter), status weights, exact folder tweaks, logging lib, handling of upstream-missing cart products, migration naming.
