import logging
import os
import uuid
from contextlib import ExitStack

from werkzeug.exceptions import Conflict

from models import db
from models.file import FileRecord
from models.log import CopyAudit
from models.project import Project
from models.version import FileVersion
from services.audit_service import audit_file
from services.project_service import has_eligible_reviewer
from services.storage_service import resolve_path
from utils.batch import batch_summary, parse_file_ids
from utils.transactions import begin_write

logger = logging.getLogger(__name__)


def _detach_copy_audits(*file_ids):
    """Clear copy audit FK refs so file records can be permanently deleted."""
    ids = [i for i in file_ids if i is not None]
    if not ids:
        return
    CopyAudit.query.filter(CopyAudit.file_id.in_(ids)).update(
        {CopyAudit.file_id: None}, synchronize_session=False
    )


def delete_file(user, file_id):
    """Soft-delete a file (move to recycle bin)."""
    if not user.is_admin():
        return False, '仅管理员可删除文件'

    begin_write()
    record = FileRecord.query.filter_by(id=file_id).with_for_update().first()
    if not record or record.status == 'deleted':
        return False, '文件不存在'

    record.status = 'deleted'
    audit_file(user, 'delete', f'将「{record.original_filename}」移入回收站')
    return True, '文件已移入回收站'


def list_deleted_files(user, page=1, per_page=20, keyword=None):
    """List files in recycle bin."""
    if not user.is_admin():
        return {'items': [], 'total': 0, 'page': page, 'per_page': per_page, 'pages': 0}
    query = FileRecord.query.filter_by(status='deleted')
    if keyword:
        query = query.filter(FileRecord.original_filename.contains(keyword, autoescape=True))
    pagination = query.order_by(FileRecord.updated_at.desc(), FileRecord.id.desc()).paginate(
        page=page, per_page=per_page, error_out=False)
    return {
        'items': [f.to_dict() for f in pagination.items],
        'total': pagination.total,
        'page': page,
        'per_page': per_page,
        'pages': pagination.pages,
    }


def restore_file(user, file_id):
    """Restore a file from recycle bin."""
    if not user.is_admin():
        return False, '仅管理员可恢复文件'
    begin_write()
    record = FileRecord.query.filter_by(id=file_id).with_for_update().first()
    if not record or record.status != 'deleted':
        return False, '文件不在回收站中'
    if record.scope == 'project' and record.history:
        project = Project.query.filter_by(id=record.history.project_id).with_for_update().first()
        current = db.session.get(FileVersion, (file_id, record.history.current_number))
        if current and current.status == 'pending' and not has_eligible_reviewer(
                project, current.author_id, current.submitted_by):
            raise Conflict('当前版本正在等待审核，请先在项目设置中指定有效审核人，不能由作者或送审人审核')
    record.status = 'active'
    audit_file(user, 'restore', f'从回收站恢复了「{record.original_filename}」')
    return True, record.to_dict()


def _purge_records(user, records, action, message):
    """Move blobs aside first so a failed DB transaction leaves all versions usable."""
    staged = []
    try:
        with ExitStack() as rollback:
            _detach_copy_audits(*(record.id for record in records))
            for record in records:
                # Restores reuse the immutable source blob within a file.
                paths = {record.file_path}
                if record.history:
                    paths.update(v.file_path for v in record.history.versions)
                for path in paths:
                    original = resolve_path(path)
                    # Rename within the same volume, even on mounted storage.
                    pending = os.path.join(os.path.dirname(original), f'.{uuid.uuid4().hex}.deleting')
                    try:
                        os.rename(original, pending)
                    except FileNotFoundError:
                        continue
                    rollback.callback(os.rename, pending, original)
                    staged.append(pending)
                db.session.delete(record)
            audit_file(user, action, message, commit=False)
            db.session.commit()
            rollback.pop_all()
    except OSError:
        db.session.rollback()
        logger.exception('版本文件暂时无法移除')
        return False, '文件可能正被占用，删除失败，请稍后重试'

    failed = 0
    for path in staged:
        try:
            os.remove(path)
        except OSError:
            logger.exception('待清理的已删除文件 %s', path)
            failed += 1
    if failed:
        message += f'，{failed} 个存储文件待清理，请管理员检查服务日志'
    return True, message


def permanent_delete_file(user, file_id):
    if not user.is_admin():
        return False, '仅管理员可永久删除文件'
    begin_write()
    record = FileRecord.query.filter_by(id=file_id, status='deleted').with_for_update().first()
    if not record:
        return False, '文件不在回收站中'
    return _purge_records(user, [record], 'permanent_delete',
                          f'永久删除了「{record.original_filename}」及其所有版本')


def empty_recycle_bin(user):
    if not user.is_admin():
        return False, '仅管理员可清空回收站'
    begin_write()
    records = FileRecord.query.filter_by(status='deleted').with_for_update().all()
    return _purge_records(user, records, 'empty_recycle_bin',
                          f'已永久删除 {len(records)} 个文件及其所有版本')


def batch_delete_files(user, file_ids):
    """Soft-delete multiple files (move to recycle bin)."""
    ids, err = parse_file_ids(file_ids)
    if err:
        return False, err
    if not user.is_admin():
        return False, '仅管理员可删除文件'

    begin_write()
    results = []
    for file_id in ids:
        record = FileRecord.query.filter_by(id=file_id).with_for_update().first()
        if not record or record.status == 'deleted':
            results.append({'file_id': file_id, 'status': 'failure', 'reason': '文件不存在'})
            continue
        record.status = 'deleted'
        results.append({'file_id': file_id, 'filename': record.original_filename, 'status': 'success'})

    summary = batch_summary(results)
    sc, fc = summary['success_count'], summary['fail_count']
    detail = f'批量移入回收站 {sc} 个文件' + (f'（{fc} 个失败）' if fc else '')
    audit_file(user, 'delete', detail)
    return True, summary
