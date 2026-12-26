from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg://quantplux:quantplux@localhost:5432/quantplux"
    secret_key: str = "development-only-change-this-secret"
    access_token_expire_minutes: int = 60
    admin_email: str = ""
    admin_password: str = ""
    cors_origins: str = "http://localhost:5173,http://localhost:8080"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
