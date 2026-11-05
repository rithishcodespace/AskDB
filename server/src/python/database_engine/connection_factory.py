"""Connection Factory for SQLAlchemy database engines.

Creates and configures SQLAlchemy Engine instances for:
- PostgreSQL (via Psycopg 3: postgresql+psycopg)
- MySQL (via PyMySQL: mysql+pymysql)
- SQLite (via standard SQLite dialect: sqlite)

Configures appropriate pooling, SSL parameters, thread arguments, and connection pre-pinging.
Credentials are never logged.
"""

from typing import Any, Dict, Optional, Tuple
from urllib.parse import urlparse, parse_qs
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine, URL, make_url
from sqlalchemy.pool import NullPool, StaticPool, QueuePool

SUPPORTED_TYPES = {"postgresql", "postgres", "mysql", "sqlite"}


class ConnectionFactory:
    """Factory for creating configured SQLAlchemy Engine instances."""

    @classmethod
    def normalize_type(cls, raw_type: Optional[str]) -> str:
        """Normalize database type string and validate against supported types."""
        if not raw_type:
            raise ValueError("Database type is required")
        cleaned = raw_type.strip().lower()
        if "postgres" in cleaned or cleaned == "psql":
            return "postgresql"
        if "mysql" in cleaned:
            return "mysql"
        if "sqlite" in cleaned:
            return "sqlite"
        raise ValueError(f"Unsupported database type '{raw_type}'. Supported: PostgreSQL, MySQL, SQLite.")

    @classmethod
    def build_url(cls, config: Dict[str, Any]) -> Tuple[URL, str]:
        """Construct a SQLAlchemy URL from configuration dictionary.

        Returns:
            Tuple[URL, str]: (SQLAlchemy URL object, normalized db_type)
        """
        raw_uri = config.get("uri") or config.get("connection_string") or config.get("connectionString")

        if raw_uri:
            uri_str = str(raw_uri).strip()
            # Normalize driver prefixes
            if uri_str.startswith("postgres://"):
                uri_str = "postgresql+psycopg://" + uri_str[len("postgres://"):]
            elif uri_str.startswith("postgresql://"):
                uri_str = "postgresql+psycopg://" + uri_str[len("postgresql://"):]
            elif uri_str.startswith("mysql://"):
                uri_str = "mysql+pymysql://" + uri_str[len("mysql://"):]

            try:
                parsed_url = make_url(uri_str)
            except Exception as e:
                raise ValueError(f"Invalid connection URI format: {str(e)}")

            # Extract normalized type from drivername
            driver = parsed_url.drivername.lower()
            if "postgres" in driver:
                db_type = "postgresql"
                if not parsed_url.drivername.startswith("postgresql+psycopg"):
                    parsed_url = parsed_url.set(drivername="postgresql+psycopg")
            elif "mysql" in driver:
                db_type = "mysql"
                if not parsed_url.drivername.startswith("mysql+pymysql"):
                    parsed_url = parsed_url.set(drivername="mysql+pymysql")
            elif "sqlite" in driver:
                db_type = "sqlite"
            else:
                raise ValueError(f"Unsupported database dialect in URI: '{parsed_url.drivername}'")

            return parsed_url, db_type

        # Build from individual config properties
        db_type = cls.normalize_type(config.get("type") or config.get("engine"))

        if db_type == "sqlite":
            path = (
                config.get("filePath")
                or config.get("database_name")
                or config.get("database")
                or config.get("dbName")
                or config.get("host")
                or ""
            )
            clean_path = str(path).strip()
            if not clean_path or clean_path == ":memory:":
                url = URL.create(drivername="sqlite", database=":memory:")
            else:
                url = URL.create(drivername="sqlite", database=clean_path)
            return url, db_type

        # PostgreSQL or MySQL
        host = config.get("host") or "localhost"
        port_raw = config.get("port")
        port = int(port_raw) if port_raw is not None and str(port_raw).isdigit() else None
        database = (
            config.get("database_name")
            or config.get("database")
            or config.get("dbName")
            or ""
        )
        username = config.get("username") or None
        password = config.get("password") or None
        ssl = config.get("ssl", True)

        if db_type == "postgresql":
            if port is None:
                port = 5432
            query = {}
            if ssl is False:
                query["sslmode"] = "disable"
            elif ssl is True:
                query["sslmode"] = "require"

            url = URL.create(
                drivername="postgresql+psycopg",
                username=username,
                password=password,
                host=host,
                port=port,
                database=database,
                query=query,
            )
            return url, db_type

        if db_type == "mysql":
            if port is None:
                port = 3306
            query = {"charset": "utf8mb4"}

            url = URL.create(
                drivername="mysql+pymysql",
                username=username,
                password=password,
                host=host,
                port=port,
                database=database,
                query=query,
            )
            return url, db_type

        raise ValueError(f"Unsupported database type: {db_type}")

    @classmethod
    def create_engine(cls, config: Dict[str, Any], is_temporary: bool = False) -> Engine:
        """Create and configure a SQLAlchemy Engine instance.

        Args:
            config: Database connection configuration.
            is_temporary: If True, uses NullPool so no idle connections are retained.

        Returns:
            Engine: Initialized SQLAlchemy Engine.
        """
        url, db_type = cls.build_url(config)
        pooling = bool(config.get("pooling", True))

        engine_kwargs: Dict[str, Any] = {}

        if db_type == "sqlite":
            is_in_memory = (
                url.database == ":memory:"
                or url.database is None
                or url.database == ""
            )

            # SQLite specific arguments
            engine_kwargs["connect_args"] = {"check_same_thread": False}

            if is_in_memory:
                # In-memory SQLite needs StaticPool so tables remain across connection checkouts
                engine_kwargs["poolclass"] = StaticPool
            else:
                # File-based SQLite: NullPool avoids stale locks across threads
                engine_kwargs["poolclass"] = NullPool

            # Pre-ping can be used safely or omitted for SQLite
            engine_kwargs["pool_pre_ping"] = False

        else:
            # PostgreSQL & MySQL
            connect_args: Dict[str, Any] = {}

            if db_type == "mysql":
                connect_args["charset"] = "utf8mb4"
                # Connect timeout in seconds
                connect_args["connect_timeout"] = 10
            elif db_type == "postgresql":
                # Psycopg 3 connect timeout
                connect_args["connect_timeout"] = 10

            engine_kwargs["connect_args"] = connect_args

            if is_temporary or not pooling:
                # Temporary engine for connection testing or explicit pool-disabled
                engine_kwargs["poolclass"] = NullPool
            else:
                # Standard QueuePool with pre-ping and recycling
                engine_kwargs["poolclass"] = QueuePool
                engine_kwargs["pool_size"] = int(config.get("pool_size", 5))
                engine_kwargs["max_overflow"] = int(config.get("max_overflow", 10))
                engine_kwargs["pool_timeout"] = int(config.get("pool_timeout", 30))
                engine_kwargs["pool_recycle"] = int(config.get("pool_recycle", 1800))

            engine_kwargs["pool_pre_ping"] = True

        engine = create_engine(url, **engine_kwargs)
        return engine

