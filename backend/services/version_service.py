import os
from datetime import datetime, timezone

from werkzeug.datastructures import FileStorage

from models import db
from models.file import FileRecord
from models.version import FileHistory, FileVersion
from services import file_service, storage_service
from services.audit_service import audit_file
from utils.transactions import begin_write
from services.project_service import WorkflowError, describe, get_project, has_eligible_reviewer, text_field
from utils.validators import get_file_extension


def _load(user, file_id, *, write=False):
    if write:
        begin_write()
    query = FileRecord.query.filter_by(id=file_id, status='active')
    record = (query.with_for_update() if write else query).first()
    if not record:
        raise WorkflowError('文件不存在或已移入回收站', 404)
    project = None
    if record.scope == 'project':
        project = get_project(user, record.history.project_id, lock=write)
    elif not file_service.can_download(user, record):
        raise WorkflowError('无权访问文件版本', 403)
    return record, project


def _can_review(user, project, version):
    return bool(project and project.reviewer_id == user.id and version.status == 'pending'
                and user.id not in (version.author_id, version.submitted_by))


def _can_submit(user, project, version):
    return bool(project and version.status == 'draft'
                and has_eligible_reviewer(project, version.author_id, user.id))


def history(user, file_id):
    record, project = _load(user, file_id)
    versions = record.history.versions if record.history else [FileVersion.initial(record)]
    current = versions[0]
    return {
        'file': record.to_dict(),
        'project': describe(project, user) if project else None,
        'versions': [v.to_dict() for v in versions],
        'can_update': file_service.can_update(user, record) and current.status != 'pending',
        'can_import': not project and file_service.can_import(user, record),
        'can_review': _can_review(user, project, current),
        'can_submit': _can_submit(user, project, current),
    }


def _check_number(history, number):
    if type(number) is not int or number < 1:
        raise WorkflowError('请提供有效的基准版本号')
    if number != (history.current_number if history else 1):
        raise WorkflowError('文件已有新版本，请刷新版本记录后再操作', 409)


def import_file(user, project_id, file_id, base):
    if type(file_id) is not int:
        raise WorkflowError('请选择文件')
    source, source_project = _load(user, file_id, write=True)
    if source_project or not file_service.can_import(user, source):
        raise WorkflowError('没有收录该文件的权限', 403)
    _check_number(source.history, base)
    path = storage_service.resolve_path(source.file_path)
    if not os.path.isfile(path):
        raise WorkflowError('源文件已丢失', 404)
    with open(path, 'rb') as stream:
        file = FileStorage(stream=stream, filename=source.original_filename,
                           content_type=source.mime_type)
        ok, result = file_service.upload_file(
            user, [file], scope='project', project_id=project_id, source=source,
            note=f'收录自文件库 v{base}')
    if not ok:
        raise WorkflowError(result)
    if not result['success_count']:
        raise WorkflowError(result['results'][0]['reason'])
    return result['results'][0]


def append_version(user, file_id, base, note, *, file=None, restore=None):
    record, project = _load(user, file_id, write=True)
    if not file_service.can_update(user, record):
        raise WorkflowError('无权更新该文件', 403)
    _check_number(record.history, base)
    if project and db.session.get(FileVersion, (file_id, base)).status == 'pending':
        raise WorkflowError('当前版本正在审核，请等待审核结果', 409)
    note = text_field(note, '更新说明', required=restore is None)
    if restore is not None:
        if restore < 1 or restore >= base:
            raise WorkflowError('只能恢复比当前版本更早的版本')
        source = db.session.get(FileVersion, (file_id, restore))
        if not source or not os.path.isfile(storage_service.resolve_path(source.file_path)):
            raise WorkflowError('历史版本不存在或文件已丢失', 404)
        name, path, size, mime = (source.original_filename, source.file_path,
                                  source.file_size, source.mime_type)
        note = note or f'从 v{restore} 恢复'
    else:
        if not file:
            raise WorkflowError('请选择要上传的新版本文件')
        error = storage_service.validate_upload(file)
        if error:
            raise WorkflowError(error)
        if get_file_extension(file.filename) != record.file_type:
            raise WorkflowError('新版本必须与原文件的扩展名一致')
        name, mime = file.filename, file.content_type

    with storage_service.upload_transaction() as paths:
        if not record.history:
            FileHistory.start(record, '历史文件导入')
        track = record.history
        if restore is None:
            path, size = storage_service.save_upload(file, record.scope, record.owner, paths,
                                                  track.project_id)
        version = FileVersion(
            file_id=file_id, number=base + 1, author_id=user.id, original_filename=name,
            file_path=path, file_size=size, mime_type=mime, change_note=note,
            created_at=datetime.now(timezone.utc), restored_from=restore,
            status='draft' if project else 'recorded',
        )
        db.session.add(version)
        track.current_number = version.number
        track.revision += 1
        # Keep the original logical filename and uploader for existing links and permissions.
        record.filename = os.path.basename(path)
        record.file_path, record.file_size, record.mime_type = path, size, mime
        record.updated_at = version.created_at
        action = 'restore_version' if restore else 'upload_version'
        source_info = f'从 v{restore} 恢复，' if restore and note != f'从 v{restore} 恢复' else ''
        audit_file(user, action, f'「{record.original_filename}」#{file_id} '
                            f'v{version.number}，{source_info}{note}', commit=False)


def decide(user, file_id, number, action, note=''):
    record, project = _load(user, file_id, write=True)
    if not project:
        raise WorkflowError('仅项目文件可以送审或定稿')
    track = record.history
    _check_number(track, number)
    version = db.session.get(FileVersion, (file_id, number))
    now = datetime.now(timezone.utc)
    label = f'项目「{project.name}」文件「{record.original_filename}」#{file_id} v{number}'
    if action == 'submit':
        if version.status != 'draft':
            raise WorkflowError('只能提交最新草稿，退回后请先上传新版本', 409)
        if not _can_submit(user, project, version):
            raise WorkflowError('请指定一位有效的审核人，且与版本作者和送审人不同', 403)
        version.status = 'pending'
        version.submitted_by = user.id
        version.submitted_at = now
        detail = f'{label} 提交给审核人 #{project.reviewer_id}'
    elif action in ('approve', 'reject'):
        if version.status != 'pending':
            raise WorkflowError('该版本不在待审核状态，请刷新后重试', 409)
        if not _can_review(user, project, version):
            raise WorkflowError('仅指定审核人可审核，作者和送审人不可自审', 403)
        note = text_field(note, '审核意见', required=action == 'reject')
        version.status = 'approved' if action == 'approve' else 'rejected'
        version.reviewer_id = user.id
        version.reviewed_at = now
        version.review_note = note
        if action == 'approve':
            track.final_number = number
        detail = f'{label} {"通过定稿" if action == "approve" else "退回修改"} {note}'
    else:
        raise WorkflowError('无效的审核操作')
    track.revision += 1
    record.updated_at = now
    audit_file(user, action + '_version', detail, commit=False)
    db.session.commit()
