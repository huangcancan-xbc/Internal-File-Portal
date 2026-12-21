from models import db


def begin_write():
    """SQLite ignores FOR UPDATE. Reserve its writer before checking mutable state."""
    connection = db.session.connection()
    if connection.dialect.name == 'sqlite' and not connection.connection.driver_connection.in_transaction:
        connection.exec_driver_sql('BEGIN IMMEDIATE')
