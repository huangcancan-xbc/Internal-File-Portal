import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

import preview
from app import create_app
from config import Config
from models import db
from models.file import Directory, FileRecord
from models.log import AuditLog
from models.project import Project
from models.user import User, UserPermission


class BootstrapTests(unittest.TestCase):
    def test_parallel_empty_database_initialization(self):
        root = Path(__file__).resolve().parents[2] / '.codex-tmp'
        root.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=root) as tmp:
            class TestConfig(Config):
                TESTING = True
                SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (Path(tmp) / 'test.db').as_posix()

            barrier = threading.Barrier(4, timeout=10)

            def startup(_):
                barrier.wait()
                with create_app(TestConfig).app_context():
                    try:
                        return (User.query.count(), UserPermission.query.count(),
                                sorted(d.path for d in Directory.query.all()))
                    finally:
                        db.session.remove()
                        db.engine.dispose()

            with ThreadPoolExecutor(max_workers=4) as pool:
                results = list(pool.map(startup, range(4)))
            self.assertEqual(results, [(1, 2, ['/private', '/public'])] * 4)

    def test_local_preview_starts_empty_and_preserves_projects_and_password(self):
        root = Path(__file__).resolve().parents[2] / '.codex-tmp'
        root.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=root) as tmp:
            path = Path(tmp)
            (path / 'index.html').write_text('<html><head></head></html>', encoding='utf8')

            class TestConfig(preview.PreviewConfig):
                TESTING = True
                SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (path / 'preview.db').as_posix()
                UPLOAD_FOLDER = str(path / 'uploads')

            with patch.multiple(preview, DATA=path, DIST=path, PreviewConfig=TestConfig):
                for first in (True, False):
                    app = preview.create_preview()
                    with app.app_context():
                        try:
                            with app.test_client().get('/projects', base_url='http://127.0.0.1') as page:
                                self.assertEqual(page.status_code, 200)
                                self.assertNotIn('portal-preview', page.text)
                            admin = User.query.one()
                            self.assertTrue(admin.is_admin())
                            self.assertEqual(admin.account, 'admin')
                            self.assertEqual(FileRecord.query.count(), 0)
                            self.assertEqual(AuditLog.query.count(), 0)
                            if first:
                                self.assertTrue(admin.check_password('admin'))
                                admin.set_password('changed-in-test')
                                self.assertEqual(Project.query.count(), 0)
                                db.session.add(Project(name='自建项目', owner_id=admin.id))
                                db.session.commit()
                            else:
                                self.assertTrue(admin.check_password('changed-in-test'))
                                self.assertEqual(Project.query.one().name, '自建项目')
                        finally:
                            db.session.remove()
                            db.engine.dispose()
