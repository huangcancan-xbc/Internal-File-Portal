import logging
import os
import re
import uuid
from contextlib import contextmanager

from flask import current_app
from pypinyin import lazy_pinyin

from models import db
from models.config import SystemConfig
from utils.validators import allowed_file, get_file_extension, sanitize_filename

logger = logging.getLogger(__name__)


def safe_user_dir(user):
    """Generate a safe directory name for a user: pinyin_username + user.id."""
    raw = user.username or str(user.id)
    if re.search(r'[\u4e00-\u9fff]', raw):
        raw = ''.join(lazy_pinyin(raw))
    safe = re.sub(r'[^\w\-.]', '_', raw)
    return f"{safe}_{user.id}"


def resolve_path(relative_path):
    """Resolve a relative storage path to absolute path on disk."""
    return os.path.normpath(os.path.join(current_app.config['UPLOAD_FOLDER'], relative_path))


def _physical_path(scope, user, filename, project_id=None):
    """Generate physical storage path for a file (returns relative path).

    Returns relative path (relative to UPLOAD_FOLDER):
        public/  → public/{16-hex}_{filename}
        private/ → private/{pinyin_account}_{user.id}/{16-hex}_{filename}
    """
    if scope == 'project':
        return f'projects/{project_id}/{uuid.uuid4().hex}.{get_file_extension(filename)}'
    safe_name = sanitize_filename(filename)
    unique_name = f"{uuid.uuid4().hex[:16]}_{safe_name}"
    if scope == 'public':
        return f'public/{unique_name}'
    return f'private/{safe_user_dir(user)}/{unique_name}'


def validate_upload(file, maximum=None):
    name = file.filename
    if not name or name != sanitize_filename(name) or any(c in name for c in '\\/\r\n\0'):
        return '文件名无效'
    if len(name.encode('utf-8')) > 230:
        return '文件名过长，请缩短后重试'
    if not allowed_file(name):
        return '文件格式不允许'
    maximum = maximum or SystemConfig.positive_int('SINGLE_FILE_MAX_SIZE')
    file.seek(0, os.SEEK_END)
    size = file.tell()
    file.seek(0)
    if size > maximum:
        return f'文件大小超过限制（最大{maximum // 1024 // 1024}MB）'
    return None


@contextmanager
def upload_transaction():
    """Rollback database writes and remove only new blobs if any stage fails."""
    paths = []
    try:
        yield paths
        db.session.commit()
    except Exception:
        db.session.rollback()
        discard_uploads(paths)
        raise


def discard_uploads(paths, start=0):
    while len(paths) > start:
        path = paths.pop()
        try:
            os.remove(path)
        except OSError:
            logger.exception('无法清理未提交文件 %s', path)


def save_upload(file, scope, user, paths, project_id=None):
    rel_path = _physical_path(scope, user, file.filename, project_id)
    abs_path = resolve_path(rel_path)
    os.makedirs(os.path.dirname(abs_path), exist_ok=True)
    with open(abs_path, 'xb') as target:
        paths.append(abs_path)
        file.save(target)
        return rel_path, target.tell()
