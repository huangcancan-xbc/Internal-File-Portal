"""Serve the built frontend and an independent local SQLite workspace on loopback."""
import secrets
import tempfile
from pathlib import Path

from flask import abort, send_from_directory

from app import create_app
from config import Config


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'frontend' / 'dist'
DATA = ROOT / 'backend' / 'instance' / 'preview'
PORT = 5180


class PreviewConfig(Config):
    SECRET_KEY = secrets.token_hex(32)
    JWT_SECRET_KEY = secrets.token_hex(32)
    SQLALCHEMY_DATABASE_URI = f'sqlite:///{(DATA / "portal.db").as_posix()}'
    UPLOAD_FOLDER = str(DATA / 'uploads')
    PRIVATE_FOLDER = str(DATA / 'uploads' / 'private')
    PUBLIC_FOLDER = str(DATA / 'uploads' / 'public')
    TRUSTED_HOSTS = ['127.0.0.1']
    CORS_ORIGINS = f'http://127.0.0.1:{PORT}'


def create_preview():
    if not (DIST / 'index.html').is_file():
        raise RuntimeError('请先在 frontend 目录执行 npm run build')
    DATA.mkdir(parents=True, exist_ok=True)
    temp = ROOT / '.codex-tmp'
    temp.mkdir(exist_ok=True)
    tempfile.tempdir = str(temp)
    app = create_app(PreviewConfig)

    @app.get('/')
    @app.get('/<path:filename>')
    def frontend(filename=''):
        if filename == 'api' or filename.startswith('api/'):
            abort(404)
        if filename and '.' in filename and filename != 'index.html':
            return send_from_directory(DIST, filename)
        # A rebuild can change the asset names while the preview is running.
        response = send_from_directory(DIST, 'index.html', conditional=False)
        response.cache_control.no_store = True
        return response

    return app


if __name__ == '__main__':
    create_preview().run(host='127.0.0.1', port=PORT, debug=False, use_reloader=False)
