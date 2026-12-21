"""Serialize schema initialization and seed writes across application workers."""
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from models import db
from models.file import Directory
from models.user import PERM_ALL, ROLE_ADMIN, User, UserPermission


def _seed(session):
    if not session.scalar(select(User.id).where(User.role == ROLE_ADMIN).limit(1)):
        admin = User(account='admin', username='系统管理员', department='开发', role=ROLE_ADMIN)
        admin.set_password('admin')
        session.add(admin)
        session.flush()
        for scope in ('public', 'private'):
            session.add(UserPermission(user_id=admin.id, scope=scope, permission_mask=PERM_ALL))

    for scope in ('public', 'private'):
        path = f'/{scope}'
        if not session.scalar(select(Directory.id).where(Directory.path == path)):
            session.add(Directory(name=scope, scope=scope, path=path))


def initialize_database():
    # DDL implicitly commits on MySQL, so the lock must outlive the transaction.
    with db.engine.connect() as connection:
        mysql = connection.dialect.name in ('mysql', 'mariadb')
        if mysql:
            lock = {'name': 'portal.init.' + connection.engine.url.database[:52]}
            if connection.scalar(text('SELECT GET_LOCK(:name, 30)'), lock) != 1:
                raise RuntimeError('等待数据库初始化超时，请稍后重试')
        elif connection.dialect.name == 'sqlite':
            connection.exec_driver_sql('BEGIN IMMEDIATE')
        try:
            db.metadata.create_all(bind=connection)
            with Session(bind=connection) as session:
                _seed(session)
                session.commit()
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            if mysql:
                connection.execute(text('SELECT RELEASE_LOCK(:name)'), lock)
