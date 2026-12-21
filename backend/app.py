import os
import sys
from flask import Flask, jsonify
from flask_jwt_extended import JWTManager
from config import Config
from models import db
from models.user import User
from services.bootstrap import initialize_database
from middleware import init_cors


def create_app(config_class=Config):
    app = Flask(__name__)
    app.config.from_object(config_class)

    # Ensure the backend directory is on sys.path so absolute imports
    # (e.g. 'from config import Config') work when running `python app.py` directly.
    backend_dir = os.path.abspath(os.path.dirname(__file__))
    if backend_dir not in sys.path:
        sys.path.insert(0, backend_dir)

    # Reads after waiting for a row lock must see the previous writer's commit.
    if str(app.config['SQLALCHEMY_DATABASE_URI']).startswith(('mysql', 'mariadb')):
        options = dict(app.config.get('SQLALCHEMY_ENGINE_OPTIONS') or {})
        options.setdefault('isolation_level', 'READ COMMITTED')
        app.config['SQLALCHEMY_ENGINE_OPTIONS'] = options
    db.init_app(app)
    jwt = JWTManager(app)
    init_cors(app)

    @jwt.user_lookup_loader
    def user_lookup_callback(_jwt_header, jwt_data):
        identity = jwt_data['sub']
        user = db.session.get(User, int(identity))
        return user if user and user.status == 'active' else None

    @jwt.user_lookup_error_loader
    def inactive_user(_jwt_header, _jwt_data):
        return jsonify({'error': '账号不可用，请重新登录'}), 401

    @jwt.expired_token_loader
    def expired_token_callback(jwt_header, jwt_payload):
        return jsonify({'error': 'Token已过期，请重新登录'}), 401

    @jwt.invalid_token_loader
    def invalid_token_callback(error):
        return jsonify({'error': '无效的Token'}), 401

    @jwt.unauthorized_loader
    def missing_token_callback(error):
        return jsonify({'error': '请先登录'}), 401

    from blueprints.auth import auth_bp
    from blueprints.admin import admin_bp
    from blueprints.file import file_bp
    from blueprints.audit import audit_bp
    from blueprints.announce import announce_bp
    from blueprints.collaboration import collaboration_bp

    app.register_blueprint(auth_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(file_bp)
    app.register_blueprint(audit_bp)
    app.register_blueprint(announce_bp)
    app.register_blueprint(collaboration_bp)

    @app.errorhandler(404)
    def not_found(e):
        return jsonify({'error': '接口不存在'}), 404

    @app.errorhandler(405)
    def method_not_allowed(e):
        return jsonify({'error': '请求方法不允许'}), 405

    @app.errorhandler(413)
    def request_entity_too_large(e):
        return jsonify({'error': '上传文件大小超过限制'}), 413

    @app.errorhandler(500)
    def internal_error(e):
        return jsonify({'error': '服务器内部错误'}), 500

    @app.errorhandler(400)
    @app.errorhandler(409)
    def invalid_request(error):
        return jsonify(error=error.description), error.code

    with app.app_context():
        initialize_database()

    return app


if __name__ == '__main__':
    app = create_app()
    app.run(host='0.0.0.0', port=5000, debug=True)
