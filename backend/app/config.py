from functools import lru_cache
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def async_database_url(url: str) -> str:
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+asyncpg://" + url[len(prefix):]
    return url


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="SAMEMOVE_", extra="ignore")
    environment: str = "production"
    database_url: str
    public_origin: str
    bff_secret: SecretStr
    csrf_secret: SecretStr
    google_client_id: str
    google_client_secret: SecretStr
    provider_user_agent: str
    max_inflight: int = Field(default=24, ge=4, le=100)
    max_imports: int = Field(default=3, ge=1, le=8)
    moments_enabled: bool = True
    moments_engine_path: str = "/usr/games/stockfish"
    # Web push is disabled unless all three are configured.
    vapid_public_key: str = ""
    vapid_private_key: SecretStr = SecretStr("")
    vapid_subject: str = ""

    @model_validator(mode="after")
    def validate_configuration(self):
        if self.max_imports >= self.max_inflight:
            raise ValueError("Import admission budget must be lower than overall budget")
        origin = urlsplit(self.public_origin)
        if (origin.path or origin.query or origin.fragment or origin.username or origin.password
                or not origin.hostname or origin.scheme not in {"http", "https"}):
            raise ValueError("public_origin must be an exact origin with no trailing slash")
        if self.environment not in {"development", "test", "production"}:
            raise ValueError("Invalid environment")
        if origin.scheme != "https" and (
            self.environment == "production" or origin.hostname not in {"localhost", "127.0.0.1"}
        ):
            raise ValueError("HTTPS is required outside local development/test")
        self.database_url = async_database_url(self.database_url)
        if not self.database_url.startswith("postgresql+asyncpg://"):
            raise ValueError("Use a PostgreSQL asyncpg connection URL")
        if min(len(self.bff_secret.get_secret_value()), len(self.csrf_secret.get_secret_value())) < 32:
            raise ValueError("BFF and CSRF secrets must each be at least 32 characters")
        if self.bff_secret == self.csrf_secret:
            raise ValueError("BFF and CSRF secrets must be distinct")
        if not self.google_client_id or not self.google_client_secret.get_secret_value():
            raise ValueError("Configure a Google web OAuth client")
        if not self.provider_user_agent.strip():
            raise ValueError("Configure an identifiable provider User-Agent")
        return self

    @property
    def push_enabled(self):
        return bool(self.vapid_public_key and self.vapid_private_key.get_secret_value() and self.vapid_subject)

    @property
    def secure(self):
        return self.public_origin.startswith("https://")

    @property
    def cookie_name(self):
        return ("__Host-" if self.secure else "") + "samemove_session"

    @property
    def flow_cookie(self):
        return ("__Host-" if self.secure else "") + "samemove_flow"


@lru_cache
def settings():
    return Settings()
