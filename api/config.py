"""Central settings for the API service.

Every value is read from the environment (populated from `.env` by Docker
Compose, or exported directly when running the API outside Docker). Nothing
here is ever hardcoded -- same rule the pipeline notebooks already follow.
"""

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # PostGIS connection -- same database the pipeline notebooks write to.
    pg_host: str = "localhost"
    pg_port: int = 5432
    pg_db: str = "bahnkorridor"
    pg_user: str = "postgres"
    pg_pass: str = ""
    schema_name: str = "spessart"  # "schema" shadows pydantic's BaseModel.schema(), avoid it

    # CORS -- comma-separated list of allowed origins. "*" is fine for local
    # demo use; restrict this before any real deployment.
    cors_origins: str = "*"

    @property
    def database_url(self) -> str:
        return (
            f"postgresql+psycopg2://{self.pg_user}:{self.pg_pass}"
            f"@{self.pg_host}:{self.pg_port}/{self.pg_db}"
        )

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
