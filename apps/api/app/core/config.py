from functools import lru_cache

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    api_host: str = "0.0.0.0"
    api_port: int = 8000
    database_url: str = "postgresql+asyncpg://evs:evs_dev_password@localhost:5432/hospital_evs"
    database_url_sync: str = "postgresql://evs:evs_dev_password@localhost:5432/hospital_evs"
    redis_url: str = "redis://localhost:6379/0"
    # Production: set ALLOWED_ORIGINS to the live Vercel origin(s), comma-separated.
    # CORS_ORIGINS remains accepted for local .env compatibility.
    allowed_origins: str = Field(
        default="http://localhost:3000,http://127.0.0.1:3000",
        validation_alias=AliasChoices("ALLOWED_ORIGINS", "CORS_ORIGINS", "allowed_origins", "cors_origins"),
    )
    auth_mode: str = "mock"
    workos_api_key: str = ""
    workos_client_id: str = ""
    use_mock_r2: bool = False
    r2_account_id: str = ""
    r2_access_key_id: str = ""
    r2_secret_access_key: str = ""
    r2_bucket_name: str = "hospital-evs-proofs"
    r2_public_base_url: str = ""
    r2_endpoint: str = ""
    # When false (default), browser PUTs go to API which streams into R2 (avoids R2 CORS).
    # Set true only after bucket CORS allows your web origin.
    r2_browser_direct_upload: bool = False

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]

    @property
    def r2_mode(self) -> str:
        if self.use_mock_r2:
            return "mock"
        return "cloudflare_r2_direct" if self.r2_browser_direct_upload else "cloudflare_r2_proxy"


@lru_cache
def get_settings() -> Settings:
    return Settings()
