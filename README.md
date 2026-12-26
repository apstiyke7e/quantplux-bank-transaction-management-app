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

## CI/CD and AWS deployment

GitHub Actions runs backend unit tests, API integration tests, a Docker Compose smoke test against PostgreSQL, frontend builds, and security audits on pushes and pull requests. On pushes to `main` and version tags, it publishes:

- `apstiyke72/quantplux-bank-management-app-backend`
- `apstiyke72/quantplux-bank-management-app-frontend`

Images are tagged with the branch or version and the full commit SHA. Add repository Actions secrets `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` (a Docker Hub access token). Publishing is skipped with a warning when these secrets are absent.

Successful image publishing from `main` is followed by a Terraform deployment to an EC2 instance in the AWS account's default VPC. The instance accepts HTTP on port 80 and is managed through AWS Systems Manager; SSH access is not opened. The Terraform configuration is in `terraform/`.

Before enabling deployments:

1. Create an S3 bucket for Terraform state, with versioning, default encryption, and public access blocked. The workflow uses the S3 lock file feature, so the runner role needs access to the state object and its `.tflock` object.
2. Configure GitHub OIDC in AWS and create a role trusted only for this repository's `main` branch. Grant that role the permissions Terraform needs to manage the VPC security group, EC2 instance, IAM role/profile/policies, and SSM deployment document, plus `ssm:PutParameter`, `ssm:SendCommand`, `ssm:GetCommandInvocation`, and `ssm:DescribeInstanceInformation`. Restrict the trust policy to `repo:apstiyke7e/quantplux-bank-transaction-management-app:ref:refs/heads/main`.
3. Set repository Actions variables `AWS_REGION` and `TF_STATE_BUCKET`, and secrets `AWS_ROLE_ARN`, `PROD_SECRET_KEY`, and `PROD_DB_PASSWORD`. Use a unique strong application key and database password for production.
4. Keep the Docker Hub username and token secrets configured so the `main` images are published before deployment.

The workflow stores production values as encrypted SSM parameters. Terraform state is held in the pre-created S3 bucket; the S3 backend lock file protects concurrent applies. The deployment does not run on pull requests or version-tag pushes.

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
