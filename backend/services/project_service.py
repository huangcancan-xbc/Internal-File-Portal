from sqlalchemy import and_, case, func
from sqlalchemy.orm import joinedload

from models import db, fmt_utc
from models.file import FileRecord
from models.project import Project
from models.user import User
from models.version import FileHistory, FileVersion
from services.audit_service import audit_file
from utils.transactions import begin_write


class WorkflowError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def text_field(value, label, limit=500, required=False):
    if not isinstance(value, str) or len(value.strip()) > limit:
        raise WorkflowError(f'{label}应为不超过 {limit} 个字符的文本')
    if required and not value.strip():
        raise WorkflowError(f'请填写{label}')
    return value.strip()


def has_eligible_reviewer(project, author_id, submitter_id):
    return bool(project and project.reviewer_id not in (author_id, submitter_id)
                and any(m.id == project.reviewer_id and m.status == 'active'
                        for m in project.members))


def get_project(user, project_id, lock=False):
    if lock:
        begin_write()
    query = Project.query.filter_by(id=project_id)
    project = (query.with_for_update() if lock else query).first()
    if not project or not project.can_access(user):
        raise WorkflowError('项目不存在或无权访问', 404)
    return project


def person(user):
    return {'id': user.id, 'username': user.username, 'account': user.account,
            'active': user.status == 'active'}


def people():
    return [person(user) for user in User.query.filter_by(status='active').order_by(User.username)]


def describe(project, user):
    return {
        'id': project.id, 'name': project.name, 'description': project.description,
        'owner_id': project.owner_id, 'reviewer_id': project.reviewer_id,
        'created_at': fmt_utc(project.created_at),
        'members': [person(m) for m in project.members],
        'can_manage': project.can_manage(user),
    }


def save_project(user, data, project_id=None):
    if project_id is None:
        project = Project(owner_id=user.id)
    else:
        project = get_project(user, project_id, lock=True)
        if not project.can_manage(user):
            raise WorkflowError('只有项目负责人或管理员可以修改项目', 403)

    name = text_field(data.get('name', ''), '项目名称', limit=120, required=True)
    description = text_field(data.get('description', ''), '项目说明')
    member_ids = data.get('member_ids', [])
    reviewer_id = data.get('reviewer_id')
    if (not isinstance(member_ids, list) or any(type(i) is not int for i in member_ids)
            or (reviewer_id is not None and type(reviewer_id) is not int)):
        raise WorkflowError('请选择有效的成员和审核人')
    ids = set(member_ids) | {project.owner_id}
    if reviewer_id is not None:
        ids.add(reviewer_id)
    members = User.query.filter(User.id.in_(ids)).all()
    if len(members) != len(ids) or any(
        m.status != 'active' and (m.id != project.owner_id or m.id == reviewer_id) for m in members
    ):
        raise WorkflowError('成员或审核人不存在或已停用，请重新选择')

    previous = project.reviewer_id
    if project_id and reviewer_id != previous:
        pending = _current_files(FileVersion.author_id, FileVersion.submitted_by).filter(
            FileHistory.project_id == project_id, FileVersion.status == 'pending')
        if reviewer_id is None and pending.first():
            raise WorkflowError('该项目仍有待审版本，请指定接任的审核人', 409)
        if reviewer_id is not None and pending.filter(
            (FileVersion.author_id == reviewer_id) | (FileVersion.submitted_by == reviewer_id)
        ).first():
            raise WorkflowError('新审核人是待审版本的作者或送审人，请选择其他人', 409)
    project.name = name
    project.description = description
    project.members = members
    project.reviewer_id = reviewer_id
    db.session.add(project)
    db.session.flush()
    action = 'update_project' if project_id else 'create_project'
    audit_file(user, action, f'项目「{name}」#{project.id}，成员 {sorted(ids)}，'
                         f'审核人 {previous or "未指定"} → {reviewer_id or "未指定"}', commit=False)
    result = describe(project, user)
    db.session.commit()
    return result


def _current_files(*columns):
    return (db.session.query(*columns).select_from(FileRecord)
            .join(FileHistory, FileHistory.file_id == FileRecord.id)
            .join(FileVersion, and_(FileVersion.file_id == FileRecord.id,
                                    FileVersion.number == FileHistory.current_number))
            .filter(FileRecord.status == 'active', FileRecord.scope == 'project'))


def dashboard_counts():
    return {
        'projects': Project.query.count(),
        'pending_reviews': _current_files(FileVersion.file_id).filter(FileVersion.status == 'pending').count(),
    }


def list_projects(user):
    query = Project.query
    if not user.is_admin():
        query = query.filter(Project.members.any(User.id == user.id))
    projects = query.order_by(Project.id.desc()).all()
    if not projects:
        return []

    rows = (_current_files(
        FileHistory.project_id, func.count(), func.count(FileHistory.final_number),
        func.sum(case((FileVersion.status == 'pending', 1), else_=0)),
        func.max(FileRecord.updated_at),
    ).filter(FileHistory.project_id.in_([p.id for p in projects]))
        .group_by(FileHistory.project_id).all())
    stats = {pid: (count, finals, pending, updated)
             for pid, count, finals, pending, updated in rows}
    result = []
    for project in projects:
        count, finals, pending, updated = stats.get(project.id, (0, 0, 0, project.created_at))
        result.append({**describe(project, user), 'file_count': count, 'final_count': finals,
                       'pending_count': int(pending), 'updated_at': fmt_utc(updated)})
    return sorted(result, key=lambda p: p['updated_at'], reverse=True)


def list_files(user, project_id, status, keyword, page, per_page):
    query = _current_files(FileRecord, FileVersion, Project.name).join(
        Project, Project.id == FileHistory.project_id)
    if project_id is None:
        # The review inbox never includes projects assigned to other reviewers.
        query = query.filter(Project.reviewer_id == user.id, FileVersion.status == 'pending')
    else:
        project = get_project(user, project_id)
        query = query.filter(Project.id == project.id)
        if status == 'final':
            query = query.filter(FileHistory.final_number.isnot(None))
        elif status in ('draft', 'pending', 'rejected', 'approved'):
            query = query.filter(FileVersion.status == status)
        elif status:
            raise WorkflowError('无效的文件状态')

    if keyword:
        query = query.filter(FileRecord.original_filename.contains(keyword, autoescape=True))
    total = query.count()
    rows = (query.options(joinedload(FileRecord.owner), joinedload(FileVersion.author))
            .order_by(FileRecord.updated_at.desc(), FileRecord.id.desc())
            .limit(per_page).offset((page - 1) * per_page).all())
    items = [{**record.to_dict(), 'project_name': name, 'review_status': version.status,
              'author_name': version.author.username, 'change_note': version.change_note,
              'submitted_at': fmt_utc(version.submitted_at)} for record, version, name in rows]
    return {'items': items, 'page': page, 'total': total, 'pages': (total + per_page - 1) // per_page}
