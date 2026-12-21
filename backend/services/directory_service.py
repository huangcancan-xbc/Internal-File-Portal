from models import db
from models.file import Directory
from models.user import User
from services.audit_service import audit_file
from services.storage_service import safe_user_dir
from utils.transactions import begin_write


def ensure_user_root_dir(user):
    """Get or create the user's private root directory in the database.

    Each user has a dedicated root directory under /private/{safe_user_dir}.
    Returns the Directory object.
    """
    # Two first uploads for the same account must share one virtual root.
    db.session.query(User.id).filter_by(id=user.id).with_for_update().one()
    user_dir_name = safe_user_dir(user)
    path = f'/private/{user_dir_name}'
    d = Directory.query.filter_by(path=path, owner_id=user.id).first()
    if d:
        return d
    d = Directory(
        name=user_dir_name,
        parent_id=None,
        scope='private',
        owner_id=user.id,
        path=path,
        created_by=user.id,
    )
    db.session.add(d)
    db.session.flush()
    return d


def list_directories(user, scope='public', parent_id=None):
    """List directories. Excludes system root directories (/public, /private)."""
    query = Directory.query.filter_by(scope=scope)
    if parent_id:
        query = query.filter_by(parent_id=parent_id)
    else:
        query = query.filter_by(parent_id=None)
        # Exclude system root directories
        query = query.filter(Directory.path != f'/{scope}')

    if scope == 'private' and not user.is_admin():
        query = query.filter_by(owner_id=user.id)

    dirs = query.order_by(Directory.name).all()
    return [d.to_dict() for d in dirs]


def _directory_name(name):
    if not isinstance(name, str) or any(c in name for c in '/\\\0\r\n'):
        return ''
    return name.strip('. ')


def create_directory(user, name, scope='public', parent_id=None):
    """Create a new directory."""
    if scope not in ('public', 'private'):
        return False, 'scope 必须为 public 或 private'
    if scope == 'public' and not user.is_admin():
        return False, '仅管理员可创建公共目录'

    name = _directory_name(name)
    if not name:
        return False, '目录名无效'

    begin_write()
    parent_path = f'/{scope}'
    if parent_id is not None:
        parent = Directory.query.filter_by(id=parent_id).with_for_update().first()
        if not parent or (scope == 'private' and parent.owner_id != user.id):
            return False, '父目录不存在'
        if parent.scope != scope:
            return False, '父目录的范围与新目录不匹配'
        parent_path = parent.path

    path = f"{parent_path.rstrip('/')}/{name}"
    if len(name) > 256 or len(path) > 512:
        return False, '目录名或路径过长'
    if Directory.query.filter_by(path=path).first():
        return False, f'目录 "{name}" 已存在'

    d = Directory(
        name=name, parent_id=parent_id, scope=scope,
        owner_id=user.id if scope == 'private' else None,
        path=path, created_by=user.id,
    )
    db.session.add(d)
    parent_name = parent.name if parent_id is not None else '根目录'
    audit_file(user, 'create_directory', f'在「{parent_name}」下创建了目录「{name}」')
    return True, d.to_dict()


def delete_directory(user, dir_id):
    """Delete an empty directory."""
    begin_write()
    d = Directory.query.filter_by(id=dir_id).with_for_update().first()
    if not d:
        return False, '目录不存在'
    if d.path == f'/{d.scope}':
        return False, '系统根目录不可修改'
    if d.scope == 'public' and not user.is_admin():
        return False, '仅管理员可删除公共目录'
    if d.scope == 'private' and d.owner_id != user.id and not user.is_admin():
        return False, '没有权限删除该目录'
    if d.children.count() > 0:
        return False, '目录不为空，无法删除'
    if d.files.count() > 0:
        return False, '目录下仍有文件（包括回收站中的文件），无法删除'

    db.session.delete(d)
    audit_file(user, 'delete_directory', f'删除了目录「{d.name}」')
    return True, '目录已删除'


def rename_directory(user, dir_id, new_name):
    """Rename a directory."""
    begin_write()
    d = Directory.query.filter_by(id=dir_id).with_for_update().first()
    if not d:
        return False, '目录不存在'
    if d.path == f'/{d.scope}':
        return False, '系统根目录不可修改'
    if d.scope == 'public' and not user.is_admin():
        return False, '仅管理员可重命名公共目录'
    if d.scope == 'private' and d.owner_id != user.id and not user.is_admin():
        return False, '没有权限重命名该目录'

    new_name = _directory_name(new_name)
    if not new_name:
        return False, '目录名无效'
    if new_name == d.name:
        return True, d.to_dict()

    # Update path: replace old name with new name in the full path
    old_path = d.path
    parent_prefix = old_path.rsplit('/', 1)[0] if '/' in old_path[1:] else ''
    new_path = f'{parent_prefix}/{new_name}'
    if Directory.query.filter_by(path=new_path).filter(Directory.id != d.id).first():
        return False, f'目录 "{new_name}" 已存在'

    # Follow parent IDs. Path matching also matches siblings under some SQL collations.
    paths = {d.id: new_path}
    descendants = []
    level = [d.id]
    while level:
        children = Directory.query.filter(Directory.parent_id.in_(level)).with_for_update().all()
        level = []
        for child in children:
            paths[child.id] = f'{paths[child.parent_id]}/{child.name}'
            descendants.append(child)
            level.append(child.id)
    if len(new_name) > 256 or any(len(path) > 512 for path in paths.values()):
        return False, '目录名或路径过长'

    old_name = d.name
    d.name = new_name
    d.path = new_path
    for child in descendants:
        child.path = paths[child.id]
    audit_file(user, 'rename_directory', f'将目录「{old_name}」重命名为「{new_name}」')
    return True, d.to_dict()
