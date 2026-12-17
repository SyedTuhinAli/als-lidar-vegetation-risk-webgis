"""PostGIS connection. This is the only place in the API layer that touches
SQLAlchemy's engine directly. Routes only import `get_db` from here, as a
FastAPI dependency -- no SQL happens outside services/ (see
services/risk_service.py).
"""

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from config import settings

engine = create_engine(settings.database_url, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


def get_db():
    """FastAPI dependency: yields a session, always closed after the request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
