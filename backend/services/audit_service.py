from flask import request

from models import db
from models.log import AuditLog, CopyAudit
from models.user import User
from utils.filters import date_filters
from utils.request import get_client_ip, get_client_ua


def audit_file(user, action, detail, commit=True):
    """Write a file-module audit log entry.

    Args:
        user: User object (provides id, account, username).
        action: Short action identifier (e.g. 'upload', 'delete').
        detail: Human-readable description of the operation.
        commit: If True, commit immediately; set False when the caller
                needs to batch the audit write with other changes.
    """
    log = AuditLog(
        user_id=user.id, account=user.account, username=user.username,
        ip=get_client_ip() if request else 'system', user_agent=get_client_ua() if request else '',
        module='file', action=action, detail=detail,
    )
    db.session.add(log)
    if commit:
        db.session.commit()


def audit_copy(user, source, destination):
    db.session.add(CopyAudit(
        user_id=user.id, account=user.account, username=user.username, file_id=source.id,
        source_filename=source.original_filename, source_path=source.file_path,
        target_path=destination, file_size=source.file_size, copy_type='internal',
        ip=get_client_ip() if request else 'system', user_agent=get_client_ua() if request else '',
    ))


def _visible(model, hide_deleted):
    query = model.query
    if hide_deleted:
        deleted = db.select(User.id).where(User.status == 'deleted')
        query = query.filter(model.user_id.is_(None) | model.user_id.not_in(deleted))
    return query


def query_logs(model, page, per_page, filters):
    query = _visible(model, filters.get('hide_deleted'))
    for field in ('module', 'action', 'status') if model is AuditLog else ():
        if filters.get(field):
            query = query.filter_by(**{field: filters[field]})
    for key, column in [('user_account', model.account), ('username', model.username)]:
        if filters.get(key):
            query = query.filter(column.contains(filters[key], autoescape=True))
    if filters.get('ip'):
        query = query.filter(model.ip == filters['ip'])
    query = query.filter(*date_filters(model.created_at, filters.get('start_date'), filters.get('end_date')))
    pagination = query.order_by(model.created_at.desc(), model.id.desc()).paginate(
        page=page, per_page=per_page, error_out=False)
    return {
        'items': [item.to_dict() for item in pagination.items],
        'total': pagination.total,
        'page': page,
        'per_page': per_page,
        'pages': pagination.pages,
    }


def get_filter_options(hide_deleted=False, copies=False):
    model = CopyAudit if copies else AuditLog
    base = _visible(model, hide_deleted)

    def options(column):
        rows = base.with_entities(column).filter(column.isnot(None)).distinct().order_by(column)
        return [value for value, in rows]

    return {
        'accounts': options(model.account),
        'usernames': options(model.username),
        'actions': [] if copies else options(model.action),
        'modules': [] if copies else options(model.module),
        'ips': options(model.ip),
    }
