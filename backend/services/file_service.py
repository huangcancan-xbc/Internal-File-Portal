import logging
import os

from flask import Response, send_file
from werkzeug.datastructures import FileStorage

from models import db
from models.config import SystemConfig
from models.file import Directory, FileRecord
from models.project import Project
from models.user import User, UserPermission, PERM_UPLOAD, PERM_DOWNLOAD, PERM_COPY
from models.version import FileHistory, FileVersion
from services.audit_service import audit_copy, audit_file
from services.directory_service import ensure_user_root_dir
from services.project_service import get_project
from services.office_preview import excel_html, word_html
from services.storage_service import discard_uploads, resolve_path, save_upload, upload_transaction, validate_upload
from utils.batch import batch_summary, parse_file_ids
from utils.filters import date_filters
from utils.transactions import begin_write
from utils.validators import get_file_extension, sanitize_filename

logger = logging.getLogger(__name__)


def _has_public_permission(user, directory_id, perm_flag):
    """Check if user has a public-scope permission.

    Lookup order:
    1. Exact directory permission (directory_id)
    2. Default public permission (directory_id=None)
    Admins bypass the check.
    """
    if user.is_admin():
        return True
    applicable = UserPermission.directory_id.is_(None)
    if directory_id is not None:
        applicable |= UserPermission.directory_id == directory_id
    permissions = UserPermission.query.filter_by(user_id=user.id, scope='public').filter(applicable)
    return any(perm.has_permission(perm_flag) for perm in permissions)


def can_download(user, record):
    if record.scope == 'public':
        return _has_public_permission(user, record.directory_id, PERM_DOWNLOAD)
    if record.scope == 'private':
        return user.is_admin() or record.owner_id == user.id
    if record.scope == 'project' and record.history and record.history.project_id:
        project = db.session.get(Project, record.history.project_id)
        return bool(project and project.can_access(user))
    return False


def can_update(user, record):
    if not can_download(user, record):
        return False
    if record.scope == 'project' or user.is_admin():
        return True
    return record.owner_id == user.id and (
        record.scope == 'private' or _has_public_permission(user, record.directory_id, PERM_UPLOAD)
    )


def can_import(user, record):
    return can_download(user, record) and (
        (record.scope == 'private' and record.owner_id == user.id)
        or (record.scope == 'public' and _has_public_permission(user, record.directory_id, PERM_COPY))
    )


def upload_file(user, files, directory_id=None, scope='public', *, project_id=None,
                note='首次上传', source=None):
    if not files:
        return False, '未选择文件'
    if scope == 'public' and not _has_public_permission(user, directory_id, PERM_UPLOAD):
        return False, '没有上传权限'
    # All project uploads, including imports, lock the project before checking names.
    project = get_project(user, project_id, lock=True) if scope == 'project' else None
    if not project and project_id is not None:
        return False, '目标项目与文件范围不匹配'

    directory = db.session.get(Directory, directory_id) if directory_id is not None else None
    if directory_id is not None and (not directory or directory.scope != scope or
                                     (scope == 'private' and directory.owner_id != user.id)):
        return False, '目标目录不存在或无权限'
    if scope == 'private' and not directory:
        begin_write()
        directory = ensure_user_root_dir(user)

    batch_max = SystemConfig.positive_int('BATCH_MAX_SIZE')
    single_max = SystemConfig.positive_int('SINGLE_FILE_MAX_SIZE')
    total_size = 0
    for file in files:
        file.seek(0, os.SEEK_END)
        total_size += file.tell()
        file.seek(0)
    if total_size > batch_max:
        return False, f'批量上传总大小超过限制（最大{batch_max // 1024 // 1024}MB）'

    results = []
    with upload_transaction() as paths:
        for file in files:
            name = file.filename
            error = validate_upload(file, single_max)
            if not error and project:
                # Keep the name reserved in the recycle bin so a restore cannot split history.
                existing = db.session.query(FileRecord.status).join(FileHistory).filter(
                    FileHistory.project_id == project.id, FileRecord.original_filename == name,
                ).first()
                if existing:
                    error = ('同名文件在回收站中，请联系管理员恢复'
                             if existing.status == 'deleted'
                             else '项目中已有同名文件，请在版本记录中上传新版本')
            if error:
                results.append({'filename': name, 'status': 'failure', 'reason': error})
                continue

            rel_path, size = save_upload(file, scope, user, paths, project_id)
            record = FileRecord(
                filename=os.path.basename(rel_path), original_filename=name, file_path=rel_path,
                file_size=size, file_type=get_file_extension(name), mime_type=file.content_type,
                directory_id=directory.id if directory else None, owner_id=user.id, scope=scope,
            )
            db.session.add(record)
            db.session.flush()
            FileHistory.start(record, note, project_id)
            if source:
                audit_copy(user, source, rel_path)
                audit_file(user, 'import_project_file',
                           f'从文件 #{source.id} 收录「{name}」至项目「{project.name}」#{project_id}',
                           commit=False)
            results.append({'filename': name, 'status': 'success', 'file_id': record.id})

        summary = batch_summary(results)
        location = project.name if project else (directory.name if directory else '根目录')
        if not source:
            audit_file(user, 'upload', f'上传了 {summary["success_count"]} 个文件到「{location}」，'
                                   f'{summary["fail_count"]} 个失败', commit=False)
    return True, summary


def _readable_content(user, file_id, number):
    record = db.session.get(FileRecord, file_id)
    if not record or record.status != 'active':
        return None, '文件不存在'
    if not can_download(user, record):
        return None, '没有权限访问该文件'
    if number is None:
        return record, None
    if not record.history and number == 1:
        return record, None
    version = db.session.get(FileVersion, (file_id, number))
    if not version:
        return None, '版本不存在'
    return version, None


def download_file(user, file_id, number=None):
    record, error = _readable_content(user, file_id, number)
    if error:
        return False, error

    abs_path = resolve_path(record.file_path)
    if not os.path.exists(abs_path):
        return False, '文件已丢失'

    audit_file(user, 'download', f'下载了「{record.original_filename}」' + (f' v{number}' if number else ''))

    return True, send_file(
        abs_path,
        as_attachment=True,
        download_name=record.original_filename,
    )


def list_files(user, scope='public', directory_id=None, page=1, per_page=20,
               keyword=None, file_type=None, uploader=None, sort_by='created_at', sort_order='desc',
               start_date=None, end_date=None):
    """List files with filters."""
    # Reuse these conditions for pagination and the aggregate size.
    filters = [FileRecord.status == 'active']

    if scope == 'public':
        filters.append(FileRecord.scope == 'public')
    else:
        filters.append(FileRecord.scope == 'private')
        if not user.is_admin():
            filters.append(FileRecord.owner_id == user.id)

    if directory_id == 'root':
        filters.append(FileRecord.directory_id.is_(None))
    elif directory_id:
        filters.append(FileRecord.directory_id == directory_id)
    if keyword:
        filters.append(FileRecord.original_filename.contains(keyword, autoescape=True))
    if file_type:
        filters.append(FileRecord.file_type == file_type)
    if uploader:
        filters.append(FileRecord.owner.has(User.username == uploader))
    filters.extend(date_filters(FileRecord.created_at, start_date, end_date))

    # Total size across ALL matching files (same filters, no pagination)
    total_size = db.session.query(
        db.func.coalesce(db.func.sum(FileRecord.file_size), 0)
    ).filter(*filters).scalar()

    query = FileRecord.query.filter(*filters)
    # Sorting
    sort_col = FileRecord.file_size if sort_by == 'file_size' else FileRecord.created_at
    order = sort_col.asc() if sort_order == 'asc' else sort_col.desc()
    pagination = query.order_by(order, FileRecord.id.desc()).paginate(
        page=page, per_page=per_page, error_out=False
    )
    return {
        'items': [f.to_dict() for f in pagination.items],
        'total': pagination.total,
        'total_size': total_size,
        'page': page,
        'per_page': per_page,
        'pages': pagination.pages,
    }


def get_filter_options(user, scope='public'):
    """Return distinct file types and uploader names for filter dropdowns."""
    filters = [FileRecord.status == 'active']
    if scope == 'public':
        filters.append(FileRecord.scope == 'public')
    else:
        filters.append(FileRecord.scope == 'private')
        if not user.is_admin():
            filters.append(FileRecord.owner_id == user.id)

    types = (db.session.query(FileRecord.file_type)
             .filter(*filters)
             .distinct()
             .all())
    uploaders = (db.session.query(User.username)
                 .join(FileRecord, FileRecord.owner_id == User.id)
                 .filter(*filters)
                 .distinct()
                 .all())
    return {
        'file_types': sorted([t[0] for t in types if t[0]]),
        'uploaders': sorted([u[0] for u in uploaders if u[0]]),
    }


def rename_file(user, file_id, new_name):
    """Rename a file."""
    begin_write()
    record = FileRecord.query.filter_by(id=file_id).with_for_update().first()
    if not record or record.status == 'deleted':
        return False, '文件不存在'

    if record.scope == 'project':
        return False, '项目文件不支持重命名'
    if record.scope == 'public' and not user.is_admin():
        return False, '公共目录文件仅管理员可重命名'
    if record.scope == 'private' and record.owner_id != user.id and not user.is_admin():
        return False, '没有权限重命名该文件'

    old_name = record.original_filename
    sanitized = sanitize_filename(new_name)
    if not sanitized or len(sanitized.encode('utf-8')) > 230:
        return False, '文件名无效或过长'
    if get_file_extension(sanitized) != record.file_type:
        return False, '重命名不能修改文件类型'
    if not record.history:
        FileHistory.start(record, '历史文件导入')
    record.original_filename = sanitized
    audit_file(user, 'rename', f'将「{old_name}」重命名为「{sanitized}」')
    return True, record.to_dict()


def _resolve_target_directory(user, record, target_directory_id):
    """Resolve a directory in the file's scope. An empty target selects its root."""
    if record.scope == 'project':
        return None, '项目文件不支持跨目录移动或拷贝'
    if target_directory_id in (None, ''):
        return None, None

    try:
        target_directory_id = int(target_directory_id)
    except (TypeError, ValueError):
        return None, '目标目录不存在或无权限'

    target_dir = db.session.get(Directory, target_directory_id)
    if not target_dir or target_dir.scope != record.scope:
        return None, '目标目录不存在或无权限'

    if record.scope == 'private':
        if target_dir.owner_id != record.owner_id:
            return None, '目标目录不存在或无权限'
        if not user.is_admin() and target_dir.owner_id != user.id:
            return None, '目标目录不存在或无权限'

    return target_dir, None


def _transfer_target(user, file_id, directory_id, *, copy):
    record = FileRecord.query.filter_by(id=file_id, status='active').with_for_update().first()
    if not record:
        return None, None, '文件不存在'
    if record.scope == 'public':
        if copy and not _has_public_permission(user, record.directory_id, PERM_COPY):
            return record, None, '没有拷贝权限'
        if not copy and not user.is_admin():
            return record, None, '仅管理员可移动公共目录文件'
    if record.scope == 'private' and record.owner_id != user.id and not user.is_admin():
        return record, None, '没有操作该文件的权限'
    target, error = _resolve_target_directory(user, record, directory_id)
    return record, target, error


def move_file(user, file_id, target_directory_id):
    begin_write()
    record, target, error = _transfer_target(user, file_id, target_directory_id, copy=False)
    if error:
        return False, error
    record.directory_id = target.id if target else None
    audit_file(user, 'move', f'将「{record.original_filename}」移动到「{target.name if target else "根目录"}」')
    return True, record.to_dict()


def _copy_record(user, record, target, paths):
    with open(resolve_path(record.file_path), 'rb') as stream:
        source = FileStorage(stream=stream, filename=record.original_filename)
        path, size = save_upload(source, record.scope, user, paths)
    duplicate = FileRecord(
        filename=os.path.basename(path), original_filename=record.original_filename,
        file_path=path, file_size=size, file_type=record.file_type, mime_type=record.mime_type,
        directory_id=target.id if target else None, owner_id=user.id, scope=record.scope,
    )
    db.session.add(duplicate)
    db.session.flush()
    FileHistory.start(duplicate, '从文件副本创建')
    audit_copy(user, record, path)
    return duplicate


def copy_file(user, file_id, target_directory_id=None):
    begin_write()
    record, target, error = _transfer_target(user, file_id, target_directory_id, copy=True)
    if error:
        return False, error
    try:
        with upload_transaction() as paths:
            duplicate = _copy_record(user, record, target, paths)
            audit_file(user, 'copy', f'拷贝了「{record.original_filename}」', commit=False)
    except OSError:
        logger.exception('无法拷贝文件 %s', file_id)
        return False, '拷贝失败，请检查源文件和存储空间'
    return True, duplicate.to_dict()


def batch_transfer(user, file_ids, target_directory_id, *, copy):
    ids, error = parse_file_ids(file_ids)
    if error:
        return False, error

    # SQLite needs an explicit outer transaction before releasing any savepoint.
    begin_write()
    results = []
    destination = '根目录'
    with upload_transaction() as paths:
        for file_id in ids:
            record, target, error = _transfer_target(user, file_id, target_directory_id, copy=copy)
            item = {'file_id': file_id, 'status': 'failure'}
            results.append(item)
            if record:
                item['filename'] = record.original_filename
            if error:
                item['reason'] = error
                continue
            destination = target.name if target else '根目录'
            if copy:
                start = len(paths)
                try:
                    with db.session.begin_nested():
                        duplicate = _copy_record(user, record, target, paths)
                except OSError:
                    discard_uploads(paths, start)
                    logger.exception('无法拷贝文件 %s', file_id)
                    item['reason'] = '拷贝失败，请检查源文件和存储空间'
                    continue
                item['new_file_id'] = duplicate.id
            else:
                record.directory_id = target.id if target else None
            item['status'] = 'success'

        summary = batch_summary(results)
        action, verb = ('copy', '拷贝') if copy else ('move', '移动')
        audit_file(user, action, f'批量{verb} {summary["success_count"]} 个文件到「{destination}」，'
                                 f'{summary["fail_count"]} 个失败', commit=False)
    return True, summary


def get_file_preview(user, file_id, number=None):
    """Return an Office HTML fragment or the original content for inline display."""
    record, error = _readable_content(user, file_id, number)
    if error:
        return False, error

    abs_path = resolve_path(record.file_path)
    if not os.path.exists(abs_path):
        return False, '文件已丢失'

    audit_file(user, 'preview', f'预览了「{record.original_filename}」' + (f' v{number}' if number else ''))

    ext = os.path.splitext(record.original_filename)[1].lower()

    if ext in ('.docx', '.xlsx'):
        label, convert = ('Word', word_html) if ext == '.docx' else ('Excel', excel_html)
        try:
            return True, Response(convert(abs_path), mimetype='text/html')
        except ImportError:
            return False, f'{label} 预览功能依赖缺失，请联系管理员'
        except Exception as e:
            logger.warning('%s preview failed for %s: %s', label, record.file_path, e)
            return False, f'{label} 文件预览失败，文件可能已损坏'

    if ext in ('.doc', '.xls'):
        return False, f'{ext} 格式暂不支持预览，请转换为 {ext}x 格式或下载后查看'

    return True, send_file(
        abs_path,
        mimetype=record.mime_type or 'application/octet-stream',
    )
