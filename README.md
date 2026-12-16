<p align="center">
  <img src="./assets/void-dex-logo.svg" alt="VoidDex" width="200" />
</p>

<p align="center">
  Backend API for VoidDex, a privacy-first DEX aggregator. Finds swap routes across DEX pools, quotes them on-chain and returns ready-to-execute routes for the VoidDex router.
</p>

<p align="center">
  <strong>Sepolia testnet only. The VoidDex contracts are unaudited.</strong>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/pzzaworks/void-dex-api" alt="License: MIT" /></a>
  <a href="https://github.com/pzzaworks/void-dex-api/discussions"><img src="https://img.shields.io/github/discussions/pzzaworks/void-dex-api" alt="GitHub Discussions" /></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-%3E%3D20-brightgreen" alt="Node.js 20+" /></a>
  <a href="https://nestjs.com/"><img src="https://img.shields.io/badge/NestJS-E0234E?logo=nestjs&logoColor=white" alt="NestJS" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-007ACC?logo=typescript&logoColor=white" alt="TypeScript" /></a>
</p>

## Overview

VoidDex lets users swap tokens from a private Railgun balance. The [frontend](https://github.com/pzzaworks/void-dex-app) does all privacy work in the browser; this API serves the public data it needs: swap quotes and routes, token lists, supported DEXes and networks, app settings, and wallet-signature sign-in. It never receives Railgun keys.

| Repository | Description |
| --- | --- |
| [void-dex-app](https://github.com/pzzaworks/void-dex-app) | Next.js frontend with the Railgun wallet, swap UI and documentation |
| [void-dex-api](https://github.com/pzzaworks/void-dex-api) (this repo) | NestJS API for quotes, route finding, tokens, auth and settings |
| [void-dex-contracts](https://github.com/pzzaworks/void-dex-contracts) | VoidDexRouter and DEX adapter contracts (Foundry) |

## How quoting works

1. **Liquidity graph** - Pools are stored in PostgreSQL and loaded into a per-chain graph of tokens and pools. Known Sepolia Uniswap V3 pools are seeded on startup, and missing pools are discovered on demand through each DEX factory's `getPool`.
2. **Route discovery** - `PathfinderService` searches the graph for routes of up to three hops (A -> X -> Y -> B) through bridge tokens.
3. **On-chain quotes** - Each route is quoted by simulating every hop against the DEX quoter (V3-style pools) or router `getAmountsOut` (V2-style pools), and routes are ranked by output amount.
4. **Split routing** - `RouteOptimizerService` checks whether splitting the trade across routes beats the best single route. A split is only used if it returns at least 0.1% more output, to cover its extra gas.
5. **Fallback** - If no multi-hop route is found, the API falls back to direct quotes for the pair from every configured DEX.
6. **Fees** - The response includes the 0.05% VoidDex protocol fee and an estimated broadcaster fee in WETH, plus the encoded `dexData` the router needs.

Both `exactInput` and `exactOutput` quotes are supported.

## Networks and DEXes

DEX contracts are configured in [`src/constants/dex-contracts.ts`](src/constants/dex-contracts.ts) for Ethereum, Arbitrum, Polygon, BNB Chain and Sepolia. Only **Sepolia** is enabled by default (`enabled_networks` in the settings table); it uses Uniswap V3.

The DEX registry covers Uniswap, SushiSwap, PancakeSwap and QuickSwap (V2 and V3 variants) and other V2 forks such as Camelot, Trader Joe, Biswap and ApeSwap. Curve and Balancer are listed but quoting for them is not implemented yet.

The VoidDex router addresses (`VOIDDEX_ROUTER`) match the Sepolia deployment documented in [void-dex-contracts](https://github.com/pzzaworks/void-dex-contracts#deployments).

## API

All routes are served under the `/api` prefix. Interactive Swagger docs are available at `http://localhost:3013/docs` while the server runs.

Every route except `/api/health` is rate limited to 100 requests per minute per client IP. Requests over the limit get `429 Too Many Requests`. Behind a reverse proxy, set `TRUST_PROXY` (see [Configuration](#configuration)) so the limit applies to the real client IP instead of the proxy.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/health` | - | Health check |
| GET | `/api/auth/nonce?address=` | - | Get a nonce to sign |
| POST | `/api/auth/verify` | - | Verify a signed message (`message`, `signature`) and get a JWT |
| GET | `/api/auth/me` | JWT | Current user |
| GET | `/api/terms/status`, `/api/terms/message` | JWT | Terms acceptance status and the message to sign |
| POST | `/api/terms/accept` | JWT | Accept the terms |
| GET | `/api/quote?chainId=&fromToken=&toToken=&amount=` | JWT + terms | Swap quote with optimal route. Optional `slippage` and `type` (`exactInput` or `exactOutput`). |
| GET | `/api/quote/routes?chainId=&fromToken=&toToken=` | - | All discovered routes between two tokens |
| GET | `/api/tokens?chainId=` | - | Paginated token list (`page`, `limit`, `search`) |
| GET | `/api/tokens/native?chainId=`, `/api/tokens/chains`, `/api/tokens/:symbolOrAddress?chainId=` | - | Native token, supported chains, single token |
| GET | `/api/protocols/dex`, `/api/protocols/dex/active`, `/api/protocols/dex/chain/:chainId` | - | DEX protocol information |
| GET | `/api/protocols/privacy`, `/api/protocols/privacy/supported/:chainId` | - | Railgun privacy provider information |
| GET | `/api/settings`, `/api/settings/networks` | - | Public app settings and enabled networks |
| GET | `/api/user/profile` | JWT + terms | User profile |

Example:

```bash
# Routes between Sepolia WETH and USDC (addresses from src/constants/token-addresses.ts)
curl "http://localhost:3013/api/quote/routes?chainId=11155111&fromToken=0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14&toToken=0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238"
```

## Requirements

- Node.js 20 or newer (the [`Dockerfile`](Dockerfile) uses `node:20-alpine`)
- npm
- PostgreSQL

## Getting started

```bash
git clone https://github.com/pzzaworks/void-dex-api.git
cd void-dex-api
npm ci
```

Create a `.env` file (see [Configuration](#configuration)) with at least `DATABASE_URL` and `JWT_SECRET`, then start the server:

```bash
npm run dev
```

The API listens on [http://localhost:3013](http://localhost:3013). `npm run dev` first stops any process already listening on port 3013. Outside production, TypeORM synchronizes the schema automatically on startup.

## Configuration

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `JWT_SECRET` | Yes | Secret used to sign and verify JWTs |
| `JWT_EXPIRES_IN` | No | JWT lifetime. Default `7d`. |
| `API_PORT` | No | Port to listen on. Default `3013`. |
| `CORS_ORIGIN` | No | Comma-separated allowed origins. Default `http://localhost:3012` and `http://127.0.0.1:3012` (the app's dev server). |
| `NODE_ENV` | No | `production` disables automatic schema sync and query logging. |
| `DB_SYNCHRONIZE` | No | Set to `true` to force schema sync in production. |
| `TRUST_PROXY` | No | Set when the API runs behind a reverse proxy: the number of proxy hops (for example `1`) or the proxy addresses (for example `loopback, 172.16.0.0/12`). Leave unset when clients connect directly. `true` is rejected because it lets clients spoof their IP. |

The database schema is managed by TypeORM `synchronize` from the entities in `src/database/entities`; there are no migrations.

[`.env.production.example`](.env.production.example) is the template for production.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start in watch mode |
| `npm run start:debug` | Start in watch mode with the debugger |
| `npm run build` | Compile to `dist/` |
| `npm run start:prod` | Run the compiled build |
| `npm test` | Run the Jest tests (`src/**/*.spec.ts`) |
| `npm run test:watch` | Run the tests in watch mode |
| `npm run test:cov` | Run the tests with coverage |
| `npm run lint` | Run ESLint with `--fix` |
| `npm run format` | Format `src/` with Prettier |

## Project structure

```text
src/
  common/       JWT and terms-accepted guards, decorators
  constants/    Chains, DEX contracts, token addresses and ABIs
  database/     TypeORM entities (users, pools, app settings)
  modules/
    auth/       Signature-based sign-in and JWT issuing
    quote/      Liquidity graph, pathfinder, on-chain quotes, route optimizer, fees
    pool/       Pool storage, seeding and discovery
    tokens/     Token lists
    protocol/   DEX and privacy provider information
    settings/   App settings and enabled networks
    terms/      Terms acceptance
    user/       User profile
    health/     Health check
```

## Deployment

The [`Dockerfile`](Dockerfile) installs dependencies from `package-lock.json` with `npm ci`, builds the API and runs `node dist/main.js` on port 3013, with a container health check on `/api/health`. [`docker-compose.yml`](docker-compose.yml) runs the image with `.env.production` on an external `voiddex-network` Docker network shared with the app. If a reverse proxy terminates TLS in front of the container, set `TRUST_PROXY` in `.env.production`.

```bash
cp .env.production.example .env.production   # then fill in the values
docker build -t voiddex-api:latest .
docker network create voiddex-network         # once
docker compose up -d
```

## Community

- Questions and ideas: [GitHub Discussions](https://github.com/pzzaworks/void-dex-api/discussions)
- Bugs and feature requests: [GitHub Issues](https://github.com/pzzaworks/void-dex-api/issues)

## Contributing

Contributions are welcome. For larger changes, open an issue or a discussion first. Before opening a pull request, run `npm run lint`, `npm test` and `npm run build`. Frontend and contract changes belong in [void-dex-app](https://github.com/pzzaworks/void-dex-app) and [void-dex-contracts](https://github.com/pzzaworks/void-dex-contracts).

## Security

VoidDex is a testnet project and should not be used with real funds. Please do not report security issues in public issues or discussions. Report them privately through [GitHub private vulnerability reporting](https://github.com/pzzaworks/void-dex-api/security/advisories/new) instead.

## License

Released under the [MIT License](LICENSE).
