import csv
import io
import secrets
from contextlib import asynccontextmanager
from decimal import Decimal
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Query, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.database import Base, SessionLocal, engine, get_db
from app.models import Account, Transaction, TransactionStatus, TransactionType, User, UserRole
from app.schemas import (
    AccountResponse,
    AuthResponse,
    LoginRequest,
    MoneyRequest,
    RegisterRequest,
    TransactionResponse,
    TransferRequest,
    UserResponse,
)
from app.security import create_access_token, decode_access_token, hash_password, verify_password


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    if settings.admin_email and settings.admin_password:
        with SessionLocal() as db:
            admin = db.scalar(select(User).where(User.email == settings.admin_email.lower()))
            if admin is None:
                db.add(
                    User(
                        name="Quantplux Administrator",
                        email=settings.admin_email.lower(),
                        password_hash=hash_password(settings.admin_password),
                        role=UserRole.admin,
                    )
                )
                db.commit()
            elif admin.role != UserRole.admin:
                admin.role = UserRole.admin
                db.commit()
    yield


app = FastAPI(title="Quantplux Bank API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in settings.cors_origins.split(",") if origin.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
bearer = HTTPBearer(auto_error=False)


def current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    db: Annotated[Session, Depends(get_db)],
) -> User:
    user_id = decode_access_token(credentials.credentials) if credentials else None
    user = db.get(User, user_id) if user_id else None
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Please sign in to continue")
    return user


def admin_user(user: Annotated[User, Depends(current_user)]) -> User:
    if user.role != UserRole.admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Administrator access required")
    return user


def issue_auth(db: Session, user: User) -> dict:
    return {
        "access_token": create_access_token(user.id),
        "user": UserResponse(id=user.id, name=user.name, email=user.email, role=user.role.value),
        "account": AccountResponse.model_validate(user.account) if user.account else None,
    }


def create_account_number(db: Session) -> str:
    for _ in range(10):
        number = f"QP{secrets.randbelow(10**10):010d}"
        if db.scalar(select(Account.id).where(Account.account_number == number)) is None:
            return number
    raise HTTPException(status_code=503, detail="Unable to create an account number. Please try again.")


def customer_account(db: Session, user: User, *, lock: bool = False) -> Account:
    statement = select(Account).where(Account.owner_id == user.id)
    if lock:
        statement = statement.with_for_update()
    account = db.scalar(statement)
    if account is None:
        raise HTTPException(status_code=404, detail="Bank account not found")
    return account


def record_transaction(
    db: Session,
    account: Account,
    transaction_type: TransactionType,
    amount: Decimal,
    description: str,
    counterparty_account_id: str | None = None,
) -> Transaction:
    transaction = Transaction(
        account_id=account.id,
        counterparty_account_id=counterparty_account_id,
        transaction_type=transaction_type,
        status=TransactionStatus.completed,
        amount=amount,
        description=description,
    )
    db.add(transaction)
    return transaction


@app.get("/health")
def health(db: Annotated[Session, Depends(get_db)]):
    db.execute(select(1))
    return {"status": "ok"}


@app.post("/api/auth/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Annotated[Session, Depends(get_db)]):
    email = str(payload.email).lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    user = User(name=payload.name, email=email, password_hash=hash_password(payload.password))
    try:
        db.add(user)
        db.flush()
        account = Account(account_number=create_account_number(db), owner_id=user.id, balance=Decimal("0.00"))
        db.add(account)
        db.commit()
        db.refresh(user)
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(status_code=409, detail="Unable to create your account. Please try again.") from error
    return issue_auth(db, user)


@app.post("/api/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, db: Annotated[Session, Depends(get_db)]):
    user = db.scalar(select(User).where(User.email == str(payload.email).lower()))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Email or password is incorrect")
    return issue_auth(db, user)


@app.get("/api/auth/me", response_model=UserResponse)
def me(user: Annotated[User, Depends(current_user)]):
    return UserResponse(id=user.id, name=user.name, email=user.email, role=user.role.value)


@app.get("/api/accounts/me", response_model=AccountResponse)
def my_account(
    user: Annotated[User, Depends(current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    return customer_account(db, user)


@app.post("/api/transactions/deposit", response_model=TransactionResponse, status_code=201)
def deposit(
    payload: MoneyRequest,
    user: Annotated[User, Depends(current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    try:
        account = customer_account(db, user, lock=True)
        account.balance += payload.amount
        transaction = record_transaction(
            db, account, TransactionType.deposit, payload.amount, payload.description or "Cash deposit"
        )
        db.commit()
        db.refresh(transaction)
        return transaction
    except Exception:
        db.rollback()
        raise


@app.post("/api/transactions/withdraw", response_model=TransactionResponse, status_code=201)
def withdraw(
    payload: MoneyRequest,
    user: Annotated[User, Depends(current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    try:
        account = customer_account(db, user, lock=True)
        if account.balance < payload.amount:
            raise HTTPException(status_code=400, detail="Insufficient funds for this withdrawal")
        account.balance -= payload.amount
        transaction = record_transaction(
            db, account, TransactionType.withdrawal, payload.amount, payload.description or "Cash withdrawal"
        )
        db.commit()
        db.refresh(transaction)
        return transaction
    except Exception:
        db.rollback()
        raise


@app.post("/api/transactions/transfer", response_model=list[TransactionResponse], status_code=201)
def transfer(
    payload: TransferRequest,
    user: Annotated[User, Depends(current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    sender_ref = db.scalar(select(Account.id).where(Account.owner_id == user.id))
    recipient_ref = db.scalar(select(Account.id).where(Account.account_number == payload.recipient_account_number))
    if recipient_ref is None:
        raise HTTPException(status_code=404, detail="Recipient account not found")
    if recipient_ref == sender_ref:
        raise HTTPException(status_code=400, detail="You cannot transfer money to your own account")
    try:
        # Lock rows in a consistent order so concurrent transfers cannot spend stale balances.
        accounts = db.scalars(
            select(Account).where(Account.id.in_([sender_ref, recipient_ref])).order_by(Account.id).with_for_update()
        ).all()
        locked = {account.id: account for account in accounts}
        sender, recipient = locked.get(sender_ref), locked.get(recipient_ref)
        if sender is None or recipient is None:
            raise HTTPException(status_code=404, detail="Bank account not found")
        if sender.balance < payload.amount:
            raise HTTPException(status_code=400, detail="Insufficient funds for this transfer")
        sender.balance -= payload.amount
        recipient.balance += payload.amount
        note = payload.description or "Account transfer"
        outgoing = record_transaction(
            db, sender, TransactionType.transfer_out, payload.amount, note, recipient.id
        )
        incoming = record_transaction(
            db, recipient, TransactionType.transfer_in, payload.amount, note, sender.id
        )
        db.commit()
        db.refresh(outgoing)
        db.refresh(incoming)
        return [outgoing, incoming]
    except Exception:
        db.rollback()
        raise


@app.get("/api/transactions", response_model=list[TransactionResponse])
def transactions(
    user: Annotated[User, Depends(current_user)],
    db: Annotated[Session, Depends(get_db)],
    status_filter: Annotated[TransactionStatus | None, Query(alias="status")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
):
    account = customer_account(db, user)
    statement = select(Transaction).where(Transaction.account_id == account.id)
    if status_filter is not None:
        statement = statement.where(Transaction.status == status_filter)
    return db.scalars(statement.order_by(Transaction.created_at.desc()).limit(limit)).all()


@app.get("/api/transactions/statement")
def statement_csv(
    user: Annotated[User, Depends(current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    account = customer_account(db, user)
    transactions = db.scalars(
        select(Transaction).where(Transaction.account_id == account.id).order_by(Transaction.created_at.asc())
    ).all()
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Date", "Transaction ID", "Type", "Status", "Description", "Amount (USD)"])
    for transaction in transactions:
        signed_amount = (
            transaction.amount
            if transaction.transaction_type in (TransactionType.deposit, TransactionType.transfer_in)
            else -transaction.amount
        )
        writer.writerow(
            [
                transaction.created_at.isoformat(),
                transaction.id,
                transaction.transaction_type.value,
                transaction.status.value,
                transaction.description,
                f"{signed_amount:.2f}",
            ]
        )
    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="quantplux-statement.csv"'},
    )


@app.get("/api/admin/dashboard")
def admin_dashboard(
    _: Annotated[User, Depends(admin_user)],
    db: Annotated[Session, Depends(get_db)],
):
    total_customers = db.scalar(select(func.count(User.id)).where(User.role == UserRole.customer)) or 0
    total_accounts = db.scalar(select(func.count(Account.id))) or 0
    total_balance = db.scalar(select(func.coalesce(func.sum(Account.balance), 0))) or Decimal("0")
    total_transactions = db.scalar(select(func.count(Transaction.id))) or 0
    recent = db.scalars(select(Transaction).order_by(Transaction.created_at.desc()).limit(8)).all()
    return {
        "total_customers": total_customers,
        "total_accounts": total_accounts,
        "total_balance": total_balance,
        "total_transactions": total_transactions,
        "recent_transactions": [TransactionResponse.model_validate(item) for item in recent],
    }
