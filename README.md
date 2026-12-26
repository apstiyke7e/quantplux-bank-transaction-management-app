# Quantplux Bank Management

A simulated USD banking application built with React, FastAPI, and PostgreSQL. It supports customer registration and authentication, individual bank accounts, deposits, withdrawals, account-to-account transfers, transaction history and CSV statements, transaction statuses, and an administrator dashboard. This demo does not connect to real banking networks or move real money.

## Run with Docker Compose

1. Copy `.env.example` to `.env` and change `SECRET_KEY` and the optional admin credentials.
2. Run `docker compose up --build`.
3. Open [http://localhost:8080](http://localhost:8080) and register a customer account.
4. If configured, sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD` to access the admin dashboard.

PostgreSQL data is stored in the `postgres_data` Docker volume. The API health check is available at [http://localhost:8000/health](http://localhost:8000/health), with interactive API documentation at [http://localhost:8000/docs](http://localhost:8000/docs).

For local development, start PostgreSQL with `docker compose up db`, install `backend/requirements.txt`, and run `uvicorn app.main:app --reload` from `backend`. Then run `npm install && npm run dev` from `frontend`; Vite proxies `/api` to `http://localhost:8000`.

## API

All application routes are prefixed with `/api`.

| Method | Route | Description |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Create a customer and an account |
| `POST` | `/api/auth/login` | Authenticate and return a bearer token |
| `GET` | `/api/auth/me` | Get the authenticated customer |
| `GET` | `/api/accounts/me` | Get the customer's account and balance |
| `POST` | `/api/transactions/deposit` | Deposit into the customer's account |
| `POST` | `/api/transactions/withdraw` | Withdraw from the customer's account |
| `POST` | `/api/transactions/transfer` | Transfer money between customer accounts |
| `GET` | `/api/transactions` | List transactions; optional `status` filter |
| `GET` | `/api/transactions/statement` | Download a CSV statement |
| `GET` | `/api/admin/dashboard` | View aggregate metrics and recent transactions (admin only) |
| `GET` | `/health` | Check API and database readiness |

Amounts must be positive and have at most two decimal places. Transfers and balance changes are committed with their ledger entries in a single database transaction; account rows are locked while balances change.

## Docker Hub publishing

The GitHub Actions workflow runs tests and builds both images on pushes and pull requests. On pushes to `main` and version tags, it publishes:

- `apstiyke72/quantplux-bank-management-app-backend`
- `apstiyke72/quantplux-bank-management-app-frontend`

Add repository Actions secrets `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` (a Docker Hub access token). Publishing is skipped with a warning when these secrets are absent. Configure a strong `SECRET_KEY` and unique PostgreSQL credentials for every deployed environment.

## Local checks

```powershell
cd backend
python -m pip install -r requirements.txt
python -m pytest
```

```powershell
cd frontend
npm install
npm run build
```
