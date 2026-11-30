# E-commerce API

Express + TypeScript + Prisma + PostgreSQL backend for the React client in `../client`. Product data is proxied from dummyjson; auth (one seeded user), cart and orders are persisted in Postgres.

## Setup
```bash
npm install
cp .env.example .env            # fill in DATABASE_URL, JWT_SECRET, seed user
npm run db:migrate              # applies migrations (dev DB)
npm run db:seed                 # creates the single user from SEED_USER_*
npm run dev
```
Tests use a separate database via `.env.test` (see `.env.test.example`); apply migrations to it with
`DATABASE_URL=<test url> npx prisma migrate deploy`. The test DB is truncated on every run.
`npm test` runs the suite.

## Environment
| Var | Notes |
|---|---|
| `DATABASE_URL` | Postgres URL |
| `JWT_SECRET` | ≥ 16 chars |
| `CLIENT_ORIGIN` | Allowed CORS origin (credentials enabled) |
| `TAX_RATE` | Percent, 0–100, default 0 |
| `PORT` | default 3000 |
| `SEED_USER_EMAIL` / `SEED_USER_PASSWORD` / `SEED_USER_FIRST_NAME` / `SEED_USER_LAST_NAME` | used by `db:seed` (all four required) |

## Endpoints (`/api`)
| Method & path | Auth | |
|---|---|---|
| GET `/health` | – | liveness |
| GET `/products/front-page` | – | one product from beauty, groceries, smartphones, mens-watches |
| GET `/products?category=all\|groceries\|smartphones&limit=10&skip=0` | – | paginated list |
| GET `/products/:id` | – | product detail |
| POST `/auth/login` | – | sets httpOnly `token` cookie (rate limited: 10/min) |
| POST `/auth/logout`, GET `/auth/me` | ✓ | `/me` returns names, `phone`, `dateOfBirth`, `country`, `hasAvatar` (never the image) |
| PATCH `/auth/me` | ✓ | any of `firstName`, `lastName`, `phone` (E.164, e.g. `+919876543210`), `dateOfBirth` (`YYYY-MM-DD`, not future, ≥ 1900), `country` (ISO code from `/countries`); `null` clears phone/dob/country |
| PUT/GET/DELETE `/auth/me/avatar` | ✓ | PUT `{ "image": "data:image/png;base64,…" }` (png/jpeg/webp, ≤ 1 MB decoded, stored as base64 in PG); GET returns the image bytes |
| GET `/countries` | – | `[{ code, name }]` sorted by name, for the country dropdown |
| GET `/cart`, POST `/cart/items`, PATCH/DELETE `/cart/items/:productId` | ✓ | quantities 1–99 per line. PATCH `{quantity}` **adds** to the current quantity (negative subtracts; exactly 0 removes the line; going below 0 → 400 `INSUFFICIENT_QUANTITY`) |
| POST `/cart/checkout` | ✓ | creates an order with a random status, clears cart; card fields are validated and never stored |
| GET `/orders`, GET `/orders/:id` | ✓ | |

Errors: `{ "error": { "code", "message" } }`.
