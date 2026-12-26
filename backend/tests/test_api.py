import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.main as main
from app.database import Base, get_db
from app.main import app

test_engine = create_engine(
    "sqlite://",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestSession = sessionmaker(bind=test_engine, autoflush=False, expire_on_commit=False)


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(main, "engine", test_engine)
    monkeypatch.setattr(main, "SessionLocal", TestSession)
    Base.metadata.create_all(bind=test_engine)

    def override_db():
        db = TestSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=test_engine)


def register(client, email):
    response = client.post(
        "/api/auth/register",
        json={"name": "Taylor Customer", "email": email, "password": "test-password-123"},
    )
    assert response.status_code == 201
    return response.json()


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def test_register_deposit_withdraw_and_statement(client):
    customer = register(client, "taylor@example.com")
    headers = auth(customer["access_token"])
    assert customer["account"]["balance"] == "0.00"

    deposit = client.post("/api/transactions/deposit", json={"amount": "125.50"}, headers=headers)
    assert deposit.status_code == 201
    withdraw = client.post("/api/transactions/withdraw", json={"amount": "25.50"}, headers=headers)
    assert withdraw.status_code == 201
    assert client.get("/api/accounts/me", headers=headers).json()["balance"] == "100.00"
    assert client.post("/api/transactions/withdraw", json={"amount": "101"}, headers=headers).status_code == 400
    assert len(client.get("/api/transactions", headers=headers).json()) == 2
    statement = client.get("/api/transactions/statement", headers=headers)
    assert statement.status_code == 200
    assert "Cash deposit" in statement.text
    assert "100.00" in statement.text
    assert "-25.50" in statement.text


def test_transfer_is_atomic_and_appears_for_both_customers(client):
    sender = register(client, "sender@example.com")
    recipient = register(client, "recipient@example.com")
    sender_headers, recipient_headers = auth(sender["access_token"]), auth(recipient["access_token"])
    client.post("/api/transactions/deposit", json={"amount": "90.00"}, headers=sender_headers)

    transfer = client.post(
        "/api/transactions/transfer",
        json={"amount": "35.00", "recipient_account_number": recipient["account"]["account_number"]},
        headers=sender_headers,
    )
    assert transfer.status_code == 201
    assert client.get("/api/accounts/me", headers=sender_headers).json()["balance"] == "55.00"
    assert client.get("/api/accounts/me", headers=recipient_headers).json()["balance"] == "35.00"
    assert client.get("/api/transactions", headers=recipient_headers).json()[0]["transaction_type"] == "transfer_in"

    failed = client.post(
        "/api/transactions/transfer",
        json={"amount": "1000.00", "recipient_account_number": recipient["account"]["account_number"]},
        headers=sender_headers,
    )
    assert failed.status_code == 400
    assert client.get("/api/accounts/me", headers=sender_headers).json()["balance"] == "55.00"


def test_authentication_and_amount_validation(client):
    response = register(client, "auth@example.com")
    assert client.get("/api/accounts/me").status_code == 401
    assert client.post("/api/transactions/deposit", json={"amount": "-1"}, headers=auth(response["access_token"])).status_code == 422
    assert client.post(
        "/api/transactions/deposit",
        json={"amount": "1.005"},
        headers=auth(response["access_token"]),
    ).status_code == 422
    assert client.post(
        "/api/auth/login",
        json={"email": "auth@example.com", "password": "wrong-password"},
    ).status_code == 401
