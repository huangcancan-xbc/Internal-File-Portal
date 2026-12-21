from flask import request, jsonify
from flask_jwt_extended import jwt_required
from blueprints.admin import admin_bp
from utils.permissions import admin_required, get_current_user
from services import user_service, project_service
from models.config import SystemConfig
from utils.transactions import begin_write
from models.user import User
from models.file import FileRecord
from models.log import AuditLog
from models import db

# ── Admin Routes ──
# All endpoints require @admin_required. User management and system config.

@admin_bp.route('/stats', methods=['GET'])
@jwt_required()
@admin_required
def get_stats():
    users_count = User.query.filter(User.status != 'deleted').count()
    active_users = User.query.filter_by(status='active').count()
    files_count = FileRecord.query.filter_by(status='active').count()
    total_size = db.session.query(
        db.func.coalesce(db.func.sum(FileRecord.file_size), 0)
    ).filter_by(status='active').scalar()
    logs_count = AuditLog.query.count()
    deleted_files = FileRecord.query.filter_by(status='deleted').count()

    return jsonify({'data': {
        **project_service.dashboard_counts(),
        'users': users_count,
        'active_users': active_users,
        'files': files_count,
        'total_size': total_size,
        'logs': logs_count,
        'deleted_files': deleted_files,
    }}), 200


# ── User Management ──

@admin_bp.route('/users', methods=['GET'])
@jwt_required()
@admin_required
def list_users():
    page = request.args.get('page', 1, type=int)
    per_page = min(request.args.get('per_page', 20, type=int), 100)
    keyword = request.args.get('keyword')
    result = user_service.list_users(page, per_page, keyword)
    return jsonify({'data': result}), 200


@admin_bp.route('/users', methods=['POST'])
@jwt_required()
@admin_required
def create_user():
    admin = get_current_user()
    data = request.get_json()
    if not data:
        return jsonify({'error': '请求数据为空'}), 400

    success, result = user_service.create_user(admin, data)
    if not success:
        return jsonify({'error': result}), 400
    return jsonify({'message': '用户创建成功', 'data': result}), 201


@admin_bp.route('/users/<int:user_id>', methods=['GET'])
@jwt_required()
@admin_required
def get_user(user_id):
    # Filter out deleted users to prevent data leakage via direct ID access.
    user = db.session.get(User, user_id)
    if not user or user.status == 'deleted':
        return jsonify({'error': '用户不存在'}), 404
    result = user.to_dict(include_permissions=True)
    return jsonify({'data': result}), 200


@admin_bp.route('/users/<int:user_id>', methods=['PUT'])
@jwt_required()
@admin_required
def update_user(user_id):
    admin = get_current_user()
    if not admin:
        return jsonify({'error': '管理员不存在'}), 404
    data = request.get_json() or {}
    success, result = user_service.update_user(admin, user_id, data)
    if not success:
        return jsonify({'error': result}), 400
    return jsonify({'message': '用户更新成功', 'data': result}), 200


@admin_bp.route('/users/<int:user_id>', methods=['DELETE'])
@jwt_required()
@admin_required
def delete_user(user_id):
    admin = get_current_user()
    success, result = user_service.delete_user(admin, user_id)
    if not success:
        return jsonify({'error': result}), 400
    return jsonify({'message': result}), 200


# ── Password Management ──

@admin_bp.route('/users/<int:user_id>/reset-password', methods=['POST'])
@jwt_required()
@admin_required
def reset_password(user_id):
    admin = get_current_user()
    data = request.get_json() or {}
    success, result = user_service.reset_password(admin, user_id, data.get('new_password'))
    if not success:
        return jsonify({'error': result}), 400
    return jsonify({'message': '密码重置成功', 'data': result}), 200


# ── Permissions ──

@admin_bp.route('/users/<int:user_id>/permissions', methods=['GET'])
@jwt_required()
@admin_required
def get_permissions(user_id):
    perms = user_service.get_user_permissions(user_id)
    return jsonify({'data': perms}), 200


@admin_bp.route('/users/<int:user_id>/permissions', methods=['POST'])
@jwt_required()
@admin_required
def set_permissions(user_id):
    admin = get_current_user()
    data = request.get_json()
    if not data:
        return jsonify({'error': '请求数据为空'}), 400

    scope = data.get('scope')
    if scope not in ('public', 'private'):
        return jsonify({'error': 'scope 必须为 public 或 private'}), 400

    permission_mask = data.get('permission_mask', 0)
    directory_id = data.get('directory_id')

    success, result = user_service.set_user_permissions(
        admin, user_id, scope, permission_mask, directory_id
    )
    if not success:
        return jsonify({'error': result}), 400
    return jsonify({'message': '权限设置成功', 'data': result}), 200


# ── System Config ──

@admin_bp.route('/config', methods=['GET'])
@jwt_required()
@admin_required
def get_config():
    configs = SystemConfig.query.all()
    return jsonify({'data': [c.to_dict() for c in configs]}), 200


@admin_bp.route('/config', methods=['PUT'])
@jwt_required()
@admin_required
def update_config():
    admin = get_current_user()
    if not admin:
        return jsonify({'error': '管理员不存在'}), 404
    data = request.get_json()
    if not isinstance(data, dict):
        return jsonify(error='配置格式无效'), 400
    batch = 'values' in data
    if batch:
        values = data['values']
    elif isinstance(data.get('key'), str):
        values = {data['key']: data.get('value')}
    else:
        return jsonify(error='缺少配置项 key'), 400
    if not isinstance(values, dict) or not values:
        return jsonify(error='缺少配置项'), 400
    numeric_keys = {
        'SESSION_TIMEOUT_MINUTES', 'LOGIN_MAX_ATTEMPTS', 'LOGIN_LOCKOUT_MINUTES',
        'SINGLE_FILE_MAX_SIZE', 'BATCH_MAX_SIZE', 'LOG_RETENTION_DAYS',
    }
    for key, value in values.items():
        if not key or len(key) > 128 or (batch and key not in numeric_keys):
            return jsonify(error='配置项无效'), 400
        if key in numeric_keys and (not str(value).isascii() or not str(value).isdigit()
                                    or len(str(value)) > 18 or int(value) < 1):
            return jsonify(error=f'{key} 必须是正整数'), 400
    begin_write()
    configs = [
        SystemConfig.set_value(key, str(value) if value is not None else None,
                               description=None if batch else data.get('description'),
                               user_id=admin.id, commit=False)
        for key, value in values.items()
    ]
    db.session.commit()
    result = [cfg.to_dict() for cfg in configs]
    return jsonify(message='配置更新成功', data=result if batch else result[0]), 200
