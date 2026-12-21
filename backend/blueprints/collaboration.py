from flask import Blueprint, jsonify, request
from flask_jwt_extended import verify_jwt_in_request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm.exc import StaleDataError

from models import db
from services import file_service, project_service, version_service
from services.project_service import WorkflowError, text_field
from utils.permissions import get_current_user


collaboration_bp = Blueprint('collaboration', __name__, url_prefix='/api')


@collaboration_bp.before_request
def authenticate():
    verify_jwt_in_request()


@collaboration_bp.errorhandler(WorkflowError)
def invalid_operation(error):
    db.session.rollback()
    return jsonify(error=str(error)), error.status


@collaboration_bp.errorhandler(StaleDataError)
@collaboration_bp.errorhandler(IntegrityError)
def conflict(error):
    db.session.rollback()
    return jsonify(error='记录已发生变化，请刷新后重试'), 409


def _body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise WorkflowError('请提供有效的请求数据')
    return data


@collaboration_bp.get('/projects/people')
def people():
    return jsonify(data=project_service.people())


@collaboration_bp.get('/projects')
def projects():
    return jsonify(data=project_service.list_projects(get_current_user()))


@collaboration_bp.post('/projects')
def create_project():
    return jsonify(data=project_service.save_project(get_current_user(), _body())), 201


@collaboration_bp.put('/projects/<int:project_id>')
def edit_project(project_id):
    return jsonify(data=project_service.save_project(get_current_user(), _body(), project_id))


@collaboration_bp.get('/projects/reviews')
@collaboration_bp.get('/projects/<int:project_id>/files')
def files(project_id=None):
    return jsonify(data=project_service.list_files(
        get_current_user(), project_id, request.args.get('status'), request.args.get('keyword'),
        max(request.args.get('page', 1, type=int), 1),
        min(max(request.args.get('per_page', 20, type=int), 1), 100),
    ))


@collaboration_bp.post('/projects/<int:project_id>/files')
def upload(project_id):
    user = get_current_user()
    note = text_field(request.form.get('change_note', ''), '更新说明') or '首次上传'
    success, result = file_service.upload_file(
        user, request.files.getlist('files'), scope='project', project_id=project_id, note=note)
    if not success:
        raise WorkflowError(result)
    return jsonify(data=result), 201 if result['success_count'] else 200


@collaboration_bp.get('/files/<int:file_id>/versions')
def versions(file_id):
    return jsonify(data=version_service.history(get_current_user(), file_id))


@collaboration_bp.post('/projects/<int:project_id>/import')
def import_file(project_id):
    data = _body()
    result = version_service.import_file(get_current_user(), project_id,
                                         data.get('file_id'), data.get('base_version'))
    return jsonify(data=result, message='已收录为项目草稿'), 201


@collaboration_bp.post('/files/<int:file_id>/versions')
def new_version(file_id):
    version_service.append_version(
        get_current_user(), file_id, request.form.get('base_version', type=int),
        request.form.get('change_note', ''), file=request.files.get('file'))
    return jsonify(message='已上传新版本'), 201


@collaboration_bp.post('/files/<int:file_id>/versions/<int:number>/restore')
def restore(file_id, number):
    data = _body()
    version_service.append_version(get_current_user(), file_id, data.get('base_version'),
                                   data.get('change_note', ''), restore=number)
    return jsonify(message='已从历史版本创建新版本'), 201


@collaboration_bp.post('/files/<int:file_id>/versions/<int:number>/submit')
def submit(file_id, number):
    version_service.decide(get_current_user(), file_id, number, 'submit')
    return jsonify(message='已提交审核')


@collaboration_bp.post('/files/<int:file_id>/versions/<int:number>/review')
def review(file_id, number):
    data = _body()
    if data.get('decision') not in ('approve', 'reject'):
        raise WorkflowError('请选择通过或退回')
    version_service.decide(get_current_user(), file_id, number,
                           data['decision'], data.get('review_note', ''))
    return jsonify(message='已记录审核结果')


@collaboration_bp.get('/files/<int:file_id>/versions/<int:number>/download')
def download(file_id, number):
    success, result = file_service.download_file(get_current_user(), file_id, number)
    if not success:
        raise WorkflowError(result, 403 if '权限' in result else 404)
    return result


@collaboration_bp.get('/files/<int:file_id>/versions/<int:number>/preview')
def preview(file_id, number):
    success, result = file_service.get_file_preview(get_current_user(), file_id, number)
    if not success:
        raise WorkflowError(result, 403 if '权限' in result else 400)
    return result
