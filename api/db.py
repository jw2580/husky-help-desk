"""SQLAlchemy engine and session factory (SQLite default, PostgreSQL via DATABASE_URL)."""
import os
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from api.models import Base

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "data" / "hhd.db"


def default_database_url() -> str:
    return os.environ.get("DATABASE_URL", "").strip() or f"sqlite:///{DEFAULT_DB_PATH}"


def make_session_factory(database_url: str | None = None) -> sessionmaker[Session]:
    url = database_url or default_database_url()
    kwargs: dict = {}
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
        if url in ("sqlite://", "sqlite:///:memory:"):
            kwargs["poolclass"] = StaticPool
        elif url.startswith("sqlite:///"):
            db_path = Path(url.removeprefix("sqlite:///"))
            db_path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(url, **kwargs)
    Base.metadata.create_all(engine)
    return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
