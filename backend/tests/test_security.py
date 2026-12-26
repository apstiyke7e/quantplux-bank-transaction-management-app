from app.security import create_access_token, decode_access_token, hash_password, verify_password


def test_password_hash_verifies_only_the_original_password():
    hashed = hash_password("correct-horse-battery-staple")

    assert hashed != "correct-horse-battery-staple"
    assert verify_password("correct-horse-battery-staple", hashed)
    assert not verify_password("incorrect-password", hashed)


def test_access_token_round_trip_and_rejects_invalid_tokens():
    token = create_access_token("customer-id")

    assert decode_access_token(token) == "customer-id"
    assert decode_access_token("not-a-token") is None
