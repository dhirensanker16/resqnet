"""Database configuration and session management (PostgreSQL for production, SQLite for local dev)."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Generator

from dotenv import load_dotenv
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

BASE_DIR = Path(__file__).resolve().parent
ROOT_ENV_PATH = BASE_DIR.parent / ".env"
load_dotenv(ROOT_ENV_PATH)

DEFAULT_DB_PATH = BASE_DIR / "resqnet.db"


def normalize_database_url(raw_url: str) -> str:
    """Normalize PostgreSQL and SQLite connection strings for SQLAlchemy 2 + psycopg3."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


def get_database_url() -> str:
    """Resolve DATABASE_URL (PostgreSQL in production) or fall back to local SQLite."""
    env_db_url = os.getenv("DATABASE_URL", "").strip()
    if env_db_url:
        return normalize_database_url(env_db_url)

    db_path = os.getenv("RESQNET_DB_PATH", str(DEFAULT_DB_PATH)).strip()
    if db_path.startswith("sqlite:///"):
        return db_path
    resolved = Path(db_path)
    if not resolved.is_absolute():
        resolved = BASE_DIR / resolved
    resolved.parent.mkdir(parents=True, exist_ok=True)
    return f"sqlite:///{resolved.as_posix()}"


def is_sqlite_url(url: str) -> bool:
    """Return True if the resolved SQLAlchemy URL targets SQLite."""
    return url.startswith("sqlite")


def get_database_backend(url: str | None = None) -> str:
    """Return human-readable database backend name without exposing credentials."""
    target = url or DATABASE_URL
    return "sqlite" if is_sqlite_url(target) else "postgresql"


def build_engine(url: str):
    """Create a configured SQLAlchemy engine for either SQLite or PostgreSQL."""
    if is_sqlite_url(url):
        eng = create_engine(
            url,
            connect_args={"check_same_thread": False, "timeout": 30},
            pool_pre_ping=True,
        )

        @event.listens_for(eng, "connect")
        def _set_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
            """Enable WAL mode and foreign keys for reliable concurrent SQLite access."""
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.execute("PRAGMA synchronous=NORMAL;")
            cursor.execute("PRAGMA foreign_keys=ON;")
            cursor.close()

        return eng

    return create_engine(
        url,
        pool_pre_ping=True,
        pool_recycle=300,
        pool_size=5,
        max_overflow=10,
    )


DATABASE_URL = get_database_url()
engine = build_engine(DATABASE_URL)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    """Declarative base for all SQLAlchemy ORM models."""


def get_db() -> Generator[Session, None, None]:
    """Yield a scoped database session for FastAPI dependency injection."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Create all database tables safely if they do not exist."""
    from . import models  # noqa: F401  (ensure models are registered on Base)

    Base.metadata.create_all(bind=engine)


def check_db_health() -> bool:
    """Verify live database connectivity using a lightweight SELECT 1 query."""
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True
    except Exception:
        return False
