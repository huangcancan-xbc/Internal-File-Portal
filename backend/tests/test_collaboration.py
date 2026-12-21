"""Integration tests against an isolated database and local file store."""
import io
import os
import tempfile
import threading
import unittest
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from flask_jwt_extended import create_access_token
from werkzeug.datastructures import FileStorage

from app import create_app
from config import Config
from models import db
from models.file import FileRecord
from models.config import SystemConfig
from models.log import AuditLog, CopyAudit
from models.user import User, UserPermission, PERM_ALL, PERM_DOWNLOAD


class CollaborationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = Path(__file__).resolve().parents[2] / '.codex-tmp'
        root.mkdir(exist_ok=True)
        cls.storage = tempfile.TemporaryDirectory(dir=root)
        cls.addClassCleanup(cls.storage.cleanup)

        class TestConfig(Config):
            TESTING = True
            SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (Path(cls.storage.name) / 'test.db').as_posix()
            UPLOAD_FOLDER = cls.storage.name
            PRIVATE_FOLDER = os.path.join(UPLOAD_FOLDER, 'private')
            PUBLIC_FOLDER = os.path.join(UPLOAD_FOLDER, 'public')
            SINGLE_FILE_MAX_SIZE = 1024

        cls.app = create_app(TestConfig)
        with cls.app.app_context():
            cls.addClassCleanup(db.engine.dispose)

    def setUp(self):
        self.client = self.app.test_client()
        self.headers = {}
        self.ids = {}
        with self.app.app_context():
            db.drop_all()
            db.create_all()
            for name in ('admin', 'owner', 'editor', 'reviewer', 'other'):
                user = User(username=name, account=name, role='admin' if name == 'admin' else 'user',
                            password_hash='unused')
                db.session.add(user)
                db.session.flush()
                db.session.add(UserPermission(user_id=user.id, scope='public',
                                              permission_mask=PERM_ALL))
                self.ids[name] = user.id
                token = create_access_token(identity=str(user.id))
                self.headers[name] = {'Authorization': 'Bearer ' + token}
            db.session.commit()
        self.settings = dict(name='展厅改造', member_ids=[self.ids['editor']],
                             reviewer_id=self.ids['reviewer'])
        self.project = self.call('owner', 'POST', '/projects', json=self.settings, code=201)
        self.folder = f'/projects/{self.project["id"]}/files'

    def call(self, who, method, path, *, code=200, **kwargs):
        with self.client.open('/api' + path, method=method, headers=self.headers.get(who),
                              **kwargs) as response:
            self.assertEqual(response.status_code, code, (who, path, response.get_data()[:300]))
            if response.is_json:
                return response.json.get('data', response.json)
            return response.get_data()

    def upload(self, scope='project', who='owner', name='方案.txt'):
        data = {'files': (io.BytesIO(b'one'), name)}
        if scope == 'project':
            result = self.call(who, 'POST', self.folder, data=data, code=201)
        else:
            result = self.call(who, 'POST', '/files/upload', data={**data, 'scope': scope})
        return f'/files/{result["results"][0]["file_id"]}'

    def update(self, path, base, *, who='editor', code=201, name='新稿.txt', note='调整比例',
               content=b'two'):
        self.call(who, 'POST', path + '/versions', code=code, data={
            'file': (io.BytesIO(content), name), 'base_version': base, 'change_note': note,
        })

    def test_readable_office_previews_for_versions_and_current_files(self):
        from docx import Document
        from openpyxl import Workbook

        doc = Document()
        doc.add_heading('会议议程', 1)
        doc.add_paragraph('14:00  产品演示')
        doc.add_table(rows=1, cols=1).cell(0, 0).text = '时间 <待定>'
        book = Workbook()
        book.active.append(['时间 <待定>', 0, False])
        self.addCleanup(book.close)

        for name, content in [('议程.docx', doc), ('日程.xlsx', book)]:
            with self.subTest(name=name), patch.dict(self.app.config, SINGLE_FILE_MAX_SIZE=1024 * 1024):
                stream = io.BytesIO()
                content.save(stream)
                stream.seek(0)
                result = self.call('owner', 'POST', self.folder,
                                   data={'files': (stream, name)}, code=201)
                path = f'/files/{result["results"][0]["file_id"]}'
                current = self.call('editor', 'GET', path + '/preview')
                history = self.call('reviewer', 'GET', path + '/versions/1/preview')
                self.assertEqual(current, history)
                html = current.decode('utf-8')
                self.assertNotIn('style=', html)
                self.assertIn('<td>时间 &lt;待定&gt;</td>', html)
                if name.endswith('.docx'):
                    self.assertIn('<h1>会议议程</h1><p>14:00  产品演示</p>', html)
                else:
                    self.assertIn('<td>0</td><td>False</td>', html)

    def test_review_restore_and_reapproval(self):
        path = self.upload()
        versions = path + '/versions'
        self.call('owner', 'POST', versions + '/1/submit')
        self.assertEqual(self.call('reviewer', 'GET', '/projects/reviews')['total'], 1)
        self.assertEqual(self.call('owner', 'GET', '/projects/reviews')['total'], 0)
        self.assertEqual(self.call('reviewer', 'GET', '/projects')[0]['pending_count'], 1)
        self.update(path, 1, code=409)
        approve = {'decision': 'approve', 'review_note': '核对通过'}
        for who in ('editor', 'owner', 'admin'):
            self.call(who, 'POST', versions + '/1/review', json=approve, code=403)
        self.call('reviewer', 'POST', versions + '/1/review', json=approve)
        self.call('reviewer', 'POST', versions + '/1/review', json=approve, code=409)
        self.update(path, 1)
        self.assertEqual(self.call('owner', 'GET', path + '/download'), b'two')
        self.assertEqual(self.call('owner', 'GET', versions + '/1/download'), b'one')
        self.assertEqual(self.call('owner', 'GET', self.folder + '?status=final')['total'], 1)
        self.call('editor', 'POST', versions + '/2/submit')
        self.call('reviewer', 'POST', versions + '/1/review', json=approve, code=409)
        self.call('reviewer', 'POST', versions + '/2/review', json={'decision': 'reject'}, code=400)
        self.call('reviewer', 'POST', versions + '/2/review',
                  json={'decision': 'reject', 'review_note': '补图'})
        self.call('editor', 'POST', versions + '/2/submit', code=409)
        self.call('editor', 'POST', versions + '/1/restore', json={'base_version': 2}, code=201)
        log = self.call('editor', 'GET', versions)
        self.assertEqual(log['file']['final_version'], 1)
        v3, v2, v1 = log['versions']
        self.assertEqual((v3['status'], v3['restored_from']), ('draft', 1))
        self.assertEqual((v2['review_note'], v2['author_name']), ('补图', 'editor'))
        self.assertEqual((v1['reviewer_name'], v1['submitter_name']), ('reviewer', 'owner'))
        self.assertEqual(self.call('editor', 'GET', versions + '/2/preview'), b'two')
        self.assertEqual(self.call('editor', 'GET', path + '/download'), b'one')
        self.call('editor', 'POST', versions + '/3/submit')
        self.call('reviewer', 'POST', versions + '/3/review', json=approve)
        self.assertEqual(self.call('owner', 'GET', versions)['file']['final_version'], 3)
        with self.app.app_context():
            actions = {log.action for log in AuditLog.query.all()}
            self.assertTrue({'upload_version', 'restore_version', 'submit_version',
                             'approve_version', 'reject_version'} <= actions)

    def test_project_membership_and_old_file_endpoints(self):
        path = self.upload()
        file_id = int(path.split('/')[-1])
        self.assertEqual(self.call('other', 'GET', '/projects'), [])
        self.assertEqual(self.call('other', 'GET', '/files/?scope=public')['total'], 0)
        self.call(None, 'GET', self.folder, code=401)
        self.call('other', 'GET', self.folder, code=404)
        self.call('other', 'GET', path + '/versions', code=404)
        self.call('other', 'GET', path + '/versions/1/download', code=403)
        self.call('other', 'GET', path + '/preview', code=400)
        self.call('other', 'GET', path + '/download', code=400)
        self.call('other', 'POST', path + '/copy', json={}, code=400)
        self.call('other', 'PUT', path + '/rename', json={'name': 'x.txt'}, code=400)
        for action in ('copy', 'move'):
            result = self.call('other', 'POST', '/files/batch/' + action, json={'file_ids': [file_id]})
            self.assertEqual(result['success_count'], 0)
        self.update(path, 1, who='other', code=404)
        self.call('editor', 'PUT', '/projects/1', json=self.settings, code=403)
        self.call('owner', 'PUT', '/projects/1', json={**self.settings, 'member_ids': []})
        self.call('editor', 'GET', path + '/versions', code=404)
        with self.app.app_context():
            db.session.get(User, self.ids['reviewer']).status = 'disabled'
            db.session.commit()
        self.call('reviewer', 'GET', '/projects', code=401)
        self.call('owner', 'POST', path + '/versions/1/submit', code=403)

    def test_solo_project_and_separation_of_duties(self):
        path = self.upload()
        self.call('owner', 'PUT', '/projects/1', json={'name': '个人项目'})
        self.call('owner', 'POST', path + '/versions/1/submit', code=403)
        self.call('owner', 'PUT', '/projects/1',
                  json={**self.settings, 'reviewer_id': self.ids['owner']})
        self.call('editor', 'POST', path + '/versions/1/submit', code=403)
        self.call('owner', 'PUT', '/projects/1', json=self.settings)
        self.call('editor', 'POST', path + '/versions/1/submit')
        self.call('owner', 'PUT', '/projects/1',
                  json={**self.settings, 'reviewer_id': self.ids['editor']}, code=409)
        self.call('owner', 'PUT', '/projects/1', json={**self.settings, 'reviewer_id': None}, code=409)
        self.call('owner', 'PUT', '/projects/1',
                  json={**self.settings, 'reviewer_id': self.ids['other']})
        self.call('editor', 'POST', path + '/versions/1/review', json={'decision': 'approve'}, code=403)
        self.call('reviewer', 'POST', path + '/versions/1/review', json={'decision': 'approve'}, code=404)
        self.call('other', 'POST', path + '/versions/1/review', json={'decision': 'approve'})

    def test_public_private_legacy_and_copy(self):
        path = self.upload('private')
        self.update(path, 1, code=403)
        self.call('other', 'GET', path + '/versions', code=403)
        self.call('other', 'GET', path + '/versions/1/download', code=403)
        self.update(path, 1, who='owner')
        with self.app.app_context():
            file = FileRecord(original_filename='原稿.txt', filename='old.txt', file_type='txt',
                              file_path='old.txt', file_size=3, owner_id=self.ids['owner'], scope='public')
            Path(self.storage.name, file.file_path).write_bytes(b'old')
            db.session.add(file)
            db.session.commit()
            path = f'/files/{file.id}'
        self.assertEqual(self.call('other', 'GET', path + '/versions')['versions'][0]['number'], 1)
        self.update(path, 1, code=403)
        self.update(path, 1, who='owner')
        self.assertEqual(self.call('other', 'GET', path + '/versions/1/download'), b'old')
        copy = self.call('admin', 'POST', path + '/copy', json={}, code=201)
        self.assertEqual(copy['version'], 1)
        self.assertEqual(self.call('admin', 'GET', f'/files/{copy["id"]}/download'), b'two')
        with self.app.app_context():
            UserPermission.query.filter_by(user_id=self.ids['other']).first().permission_mask &= ~PERM_DOWNLOAD
            db.session.commit()
        self.call('other', 'GET', path + '/versions', code=403)
        self.call('other', 'GET', path + '/versions/2/download', code=403)

    def test_import_copies_only_current_content(self):
        path = self.upload('private')
        self.update(path, 1, who='owner')
        url = f'/projects/{self.project["id"]}/import'
        payload = {'file_id': int(path.split('/')[-1]), 'base_version': 2}
        self.call('editor', 'POST', url, json=payload, code=403)
        self.call('owner', 'POST', url, json={**payload, 'base_version': 1}, code=409)
        copied = self.call('owner', 'POST', url, json=payload, code=201)
        versions = f'/files/{copied["file_id"]}/versions'
        self.call('owner', 'POST', url, json=payload, code=400)
        self.assertEqual(self.call('editor', 'GET', versions)['file']['version'], 1)
        self.call('admin', 'DELETE', path)
        self.call('admin', 'DELETE', path + '/permanent')
        self.assertEqual(self.call('editor', 'GET', versions + '/1/download'), b'two')
        with self.app.app_context():
            self.assertEqual(CopyAudit.query.count(), 1)
            UserPermission.query.filter_by(user_id=self.ids['owner']).first().permission_mask = PERM_DOWNLOAD
            db.session.commit()
        public = self.upload('public', who='admin')
        self.call('owner', 'POST', url, code=403,
                  json={'file_id': int(public.split('/')[-1]), 'base_version': 1})

    def test_batch_conflict_validation_and_rollback(self):
        path = self.upload()
        result = self.call('owner', 'POST', self.folder, code=201, data={'files': [
            (io.BytesIO(b'a'), '方案.txt'), (io.BytesIO(b'b'), '图纸.dwg'),
            (io.BytesIO(b'c'), '图纸.dwg'), (io.BytesIO(b'd'), '文件.exe')]})
        self.assertEqual((result['success_count'], result['fail_count']), (1, 3))
        for invalid in ({'name': 'new.pdf'}, {'name': 'x.exe'}, {'note': ' '},
                        {'note': 'x' * 501}, {'content': b'x' * 1025}):
            self.update(path, 1, code=400, **invalid)
        self.update(path, 1)
        blobs = set(Path(self.storage.name).rglob('*'))
        self.update(path, 1, code=409)
        self.call('owner', 'POST', path + '/versions/1/restore', json={'base_version': 1}, code=409)
        with patch.object(db.session, 'commit', side_effect=RuntimeError('test failure')):
            with self.assertRaises(RuntimeError):
                self.update(path, 2)
        self.assertEqual(set(Path(self.storage.name).rglob('*')), blobs)
        self.assertEqual(self.call('owner', 'GET', path + '/versions')['file']['version'], 2)

    def test_concurrent_updates_have_one_winner(self):
        path = self.upload()
        barrier = threading.Barrier(2, timeout=10)

        def post(who):
            client = self.app.test_client()
            barrier.wait()
            with client.post('/api' + path + '/versions', headers=self.headers[who], data={
                'file': (io.BytesIO(who.encode()), '方案.txt'), 'base_version': '1',
                'change_note': who,
            }) as response:
                return response.status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(post, ('owner', 'editor')))
        self.assertEqual(sorted(statuses), [201, 409])
        log = self.call('owner', 'GET', path + '/versions')
        self.assertEqual(len(log['versions']), 2)
        winner = log['versions'][0]['author_name']
        self.assertEqual(self.call('owner', 'GET', path + '/download'), winner.encode())

    def test_configured_limit_applies_to_new_versions(self):
        path = self.upload()
        self.call('admin', 'PUT', '/admin/config',
                  json={'key': 'SINGLE_FILE_MAX_SIZE', 'value': '4'})
        self.update(path, 1, content=b'large', code=400)
        self.update(path, 1, content=b'fit')

    def test_failed_purge_preserves_all_versions(self):
        path = self.upload()
        self.update(path, 1)
        self.call('admin', 'DELETE', path)
        with patch.object(db.session, 'commit', side_effect=RuntimeError('test failure')):
            with self.assertRaises(RuntimeError):
                self.call('admin', 'DELETE', path + '/permanent')
        self.call('admin', 'POST', path + '/restore')
        self.assertEqual(self.call('owner', 'GET', path + '/versions/1/download'), b'one')
        self.assertEqual(self.call('owner', 'GET', path + '/versions/2/download'), b'two')

    def test_recycle_bin_tracks_all_blobs(self):
        for empty in (False, True):
            path = self.upload()
            self.update(path, 1)
            self.call('owner', 'POST', path + '/versions/1/restore', json={'base_version': 2}, code=201)
            with self.app.app_context():
                file = db.session.get(FileRecord, int(path.split('/')[-1]))
                paths = {Path(self.storage.name, v.file_path) for v in file.history.versions}
                self.assertEqual(len(paths), 2)
            self.call('admin', 'DELETE', path)
            self.call('owner', 'GET', path + '/versions', code=404)
            duplicate = self.call('owner', 'POST', self.folder, data={
                'files': (io.BytesIO(b'replacement'), '方案.txt'),
            })
            self.assertIn('回收站', duplicate['results'][0]['reason'])
            self.call('admin', 'POST', path + '/restore')
            self.assertEqual(self.call('owner', 'GET', path + '/versions/2/download'), b'two')
            self.call('admin', 'DELETE', path)
            self.call('admin', 'DELETE', '/files/recycle-bin/empty' if empty else path + '/permanent')
            self.assertFalse(any(p.exists() for p in paths))

    def test_pending_restore_requires_eligible_reviewer(self):
        file = self.upload()
        self.call('owner', 'POST', file + '/versions/1/submit')
        self.call('admin', 'DELETE', file)
        for reviewer in (None, self.ids['owner']):
            self.call('owner', 'PUT', '/projects/1', json={**self.settings, 'reviewer_id': reviewer})
            result = self.call('admin', 'POST', file + '/restore', code=409)
            self.assertIn('审核人', result['error'])
            self.assertEqual(self.call('admin', 'GET', '/files/recycle-bin')['total'], 1)
        self.call('owner', 'PUT', '/projects/1', json=self.settings)
        self.call('admin', 'POST', file + '/restore')
        self.assertEqual(self.call('reviewer', 'GET', '/projects/reviews')['total'], 1)
        self.call('reviewer', 'POST', file + '/versions/1/review', json={'decision': 'approve'})

    def test_concurrent_first_uploads_share_one_history(self):
        barrier = threading.Barrier(4, timeout=10)

        def upload(who):
            client = self.app.test_client()
            barrier.wait()
            with client.post('/api' + self.folder, headers=self.headers[who],
                             data={'files': (io.BytesIO(b'first'), '设计图.dwg')}) as response:
                return response.json['data']['success_count']

        with ThreadPoolExecutor(max_workers=4) as pool:
            self.assertEqual(sum(pool.map(upload, ['owner', 'editor'] * 2)), 1)
        self.assertEqual(self.call('owner', 'GET', self.folder)['total'], 1)

    def mkdir(self, name, parent=None):
        return self.call('admin', 'POST', '/files/directories', code=201,
                         json={'name': name, 'parent_id': parent})

    def test_rename_only_affects_real_descendants(self):
        for name in ('方案_甲', '图%纸'):
            root = self.mkdir(name)
            other = self.mkdir(name[0] + '其他' + name[-1] if '%' in name else '方案乙甲')
            sub = self.mkdir('子目录', root['id'])
            self.mkdir('下一层', sub['id'])
            original = self.mkdir('旁支', other['id'])
            renamed = name + '归档'
            self.call('admin', 'PUT', f'/files/directories/{root["id"]}/rename', json={'name': renamed})

            def first_child(directory):
                return self.call('admin', 'GET', f'/files/directories?parent_id={directory["id"]}')[0]
            self.assertEqual(first_child(other)['path'], original['path'])
            self.assertEqual(first_child(sub)['path'], f'/public/{renamed}/子目录/下一层')

    def upload_in_directory(self):
        folder = self.mkdir('方案资料')
        result = self.call('admin', 'POST', '/files/upload', data={
            'directory_id': folder['id'], 'files': (io.BytesIO(b'123'), '计划_100%.txt'),
        })
        return result['results'][0]['file_id']

    def test_copy_to_root_and_literal_search(self):
        fid = self.upload_in_directory()
        single = self.call('admin', 'POST', f'/files/{fid}/copy',
                           json={'target_directory_id': None}, code=201)
        self.assertIsNone(single['directory_id'])
        batch = self.call('admin', 'POST', '/files/batch/copy',
                          json={'file_ids': [fid], 'target_directory_id': None})
        self.assertEqual(batch['success_count'], 1)
        root = self.call('admin', 'GET', '/files/', query_string={'directory_id': 'root'})
        self.assertEqual(root['total'], 2)
        self.assertTrue(all(row['directory_id'] is None for row in root['items']))
        self.assertEqual(self.call('admin', 'GET', '/files/',
                                   query_string={'keyword': '_100%'})['total'], 3)
        self.call('admin', 'DELETE', f'/files/{fid}')
        self.assertEqual(self.call('admin', 'GET', '/files/recycle-bin',
                                   query_string={'keyword': '_100%'})['total'], 1)
        copies = self.call('admin', 'GET', '/audit/copy')
        self.assertEqual(copies['total'], 2)
        self.assertTrue(all(c['source_filename'] == '计划_100%.txt' for c in copies['items']))

    def test_copy_commit_failure_cleans_storage_and_metadata(self):
        fid = self.upload_in_directory()
        before = set(Path(self.storage.name).rglob('*'))
        for path in (f'/files/{fid}/copy', '/files/batch/copy'):
            with patch.object(db.session, 'commit', side_effect=RuntimeError('simulated failure')):
                with self.assertRaises(RuntimeError):
                    self.call('admin', 'POST', path, json={'file_ids': [fid]})
            self.assertEqual(before, set(Path(self.storage.name).rglob('*')))
            self.assertEqual(self.call('admin', 'GET', '/files/')['total'], 1)
            self.assertEqual(self.call('admin', 'GET', '/audit/copy')['total'], 0)

    def test_time_filters_and_audit_after_account_rename(self):
        fid = self.upload_in_directory()
        self.call('admin', 'POST', f'/files/{fid}/copy', json={}, code=201)
        with self.app.app_context():
            # Existing MySQL DATETIME columns store seconds and round 59.999999 up.
            micros = 999999 if db.engine.dialect.name == 'sqlite' else 0
            boundary = datetime(2026, 9, 15, 8, 23, 59, micros)
            for model in (FileRecord, AuditLog, CopyAudit):
                model.query.update({'created_at': boundary})
                self.assertEqual(model.query.first().created_at, boundary)
            db.session.commit()
        for path in ('/files/', '/audit/logs', '/audit/copy'):
            def count(start, end):
                return self.call('admin', 'GET', path, query_string={
                    'start_date': start, 'end_date': end})['total']
            self.assertGreater(count('2026-09-15', '2026-09-15'), 0)
            self.assertGreater(count('2026-09-15T16:23+08:00', '2026-09-15T16:23+08:00'), 0)
            self.assertEqual(count('2026-09-15T08:24Z', '2026-09-16'), 0)
            self.call('admin', 'GET', path, query_string={'end_date': '2026-09-15 23-59'}, code=400)
        self.call('admin', 'PUT', '/admin/users/1', json={'account': 'admin_new'})
        for path in ('/audit/logs', '/audit/copy'):
            records = self.call('admin', 'GET', path, query_string={'hide_deleted': 1})
            self.assertIn('admin', [row['account'] for row in records['items']])

    def test_atomic_config_update(self):
        keys = {'SINGLE_FILE_MAX_SIZE': '7', 'LOGIN_MAX_ATTEMPTS': '9'}
        self.call('admin', 'PUT', '/admin/config', json={'values': keys})
        invalid = {'SINGLE_FILE_MAX_SIZE': '11', 'LOGIN_MAX_ATTEMPTS': '0'}
        self.call('admin', 'PUT', '/admin/config', json={'values': invalid}, code=400)
        with self.app.app_context():
            self.assertEqual({c.key: c.value for c in SystemConfig.query.all()}, keys)
        with patch.object(db.session, 'commit', side_effect=RuntimeError('simulated failure')):
            with self.assertRaises(RuntimeError):
                self.call('admin', 'PUT', '/admin/config', json={'values': {
                    'SINGLE_FILE_MAX_SIZE': '10', 'LOGIN_MAX_ATTEMPTS': '5'}})
        with self.app.app_context():
            self.assertEqual({c.key: c.value for c in SystemConfig.query.all()}, keys)

    def test_reset_and_change_password_audit(self):
        reset = self.call('admin', 'POST', f'/admin/users/{self.ids["owner"]}/reset-password', json={})
        self.assertTrue(reset['new_password'])
        self.call('owner', 'POST', '/auth/change-password',
                  json={'old_password': reset['new_password'], 'new_password': 'test-change'})
        with self.app.app_context():
            self.assertTrue(db.session.get(User, self.ids['owner']).check_password('test-change'))
            self.assertEqual(AuditLog.query.filter_by(action='change_password').count(), 1)

    def test_review_counts_exclude_deleted_and_restored_with_new_reviewer(self):
        path = self.upload()
        self.call('editor', 'POST', path + '/versions/1/submit')

        def counts():
            stats = self.call('admin', 'GET', '/admin/stats')
            return stats['projects'], stats['pending_reviews'], stats['deleted_files']

        self.assertEqual(counts(), (1, 1, 0))
        self.call('admin', 'DELETE', path)
        self.assertEqual(counts(), (1, 0, 1))
        self.call('admin', 'PUT', '/admin/users/4', json={'status': 'disabled'})
        self.call('admin', 'POST', path + '/restore', code=409)
        self.call('owner', 'PUT', '/projects/1', json={**self.settings, 'reviewer_id': self.ids['editor']})
        self.call('admin', 'POST', path + '/restore', code=409)
        self.assertEqual(counts(), (1, 0, 1))
        self.call('owner', 'PUT', '/projects/1', json={**self.settings, 'reviewer_id': self.ids['other']})
        self.call('admin', 'POST', path + '/restore')
        self.assertEqual(counts(), (1, 1, 0))
        self.call('other', 'POST', path + '/versions/1/review', json={'decision': 'approve'})
        self.assertEqual(counts(), (1, 0, 0))

    def test_audit_filters_match_literal_text_and_only_hide_deleted_users(self):
        uid = self.ids['editor']
        self.call('admin', 'PUT', f'/admin/users/{uid}', json={'account': 'a_100%', 'username': '设计_部'})
        self.assertEqual(self.call('admin', 'GET', '/admin/users', query_string={'keyword': '_100%'})['total'], 1)
        path = self.upload('public', who='editor')
        self.call('editor', 'POST', path + '/copy', json={}, code=201)
        params = dict(user_account='_100%', username='设计_', hide_deleted=1)
        for status in ('locked', 'disabled', 'deleted'):
            self.call('admin', 'PUT', f'/admin/users/{uid}', json={'status': status})
            for route in ('/audit/logs', '/audit/copy'):
                result = self.call('admin', 'GET', route, query_string=params)
                self.assertEqual(result['total'] > 0, status != 'deleted')
                wrong = self.call('admin', 'GET', route, query_string={**params, 'ip': '192.0.2.1'})
                self.assertEqual(wrong['total'], 0)
                options = self.call('admin', 'GET', '/audit/log-options', query_string={
                    'hide_deleted': 1, 'module': 'copy' if route.endswith('copy') else ''})
                self.assertEqual('a_100%' in options['accounts'], status != 'deleted')
        self.assertEqual(self.call('admin', 'GET', '/audit/copy')['total'], 1)

    def test_mixed_batch_copies_only_valid_files_and_moves_to_root(self):
        fid = self.upload_in_directory()
        folder = self.mkdir('归档')
        summary = self.call('admin', 'POST', '/files/batch/copy', json={
            'file_ids': [fid, fid, 9999], 'target_directory_id': folder['id']})
        self.assertEqual((summary['success_count'], summary['fail_count']), (1, 1))
        copy_id = summary['results'][0]['new_file_id']
        self.assertEqual(self.call('admin', 'GET', f'/files/{copy_id}/download'), b'123')
        moved = self.call('admin', 'POST', '/files/batch/move',
                          json={'file_ids': [fid, copy_id], 'target_directory_id': None})
        self.assertEqual(moved['success_count'], 2)
        self.assertEqual(self.call('admin', 'GET', '/files/?directory_id=root')['total'], 2)
        self.assertEqual(self.call('admin', 'GET', '/audit/copy')['total'], 1)

    def test_concurrent_personal_uploads_create_one_root(self):
        barrier = threading.Barrier(3, timeout=10)

        def upload(number):
            client = self.app.test_client()
            barrier.wait()
            with client.post('/api/files/upload', headers=self.headers['owner'], data={
                    'scope': 'private', 'files': (io.BytesIO(b'example'), f'材料{number}.txt')}) as response:
                return response.json['data']['success_count']

        with ThreadPoolExecutor(max_workers=3) as pool:
            self.assertEqual(sum(pool.map(upload, range(3))), 3)
        files = self.call('owner', 'GET', '/files/?scope=private')['items']
        self.assertEqual(len({item['directory_id'] for item in files}), 1)
        self.assertEqual(len(files), 3)

    def test_user_and_config_single_update_compatibility(self):
        body = {'key': 'SINGLE_FILE_MAX_SIZE', 'value': '4', 'description': '上限'}
        config = self.call('admin', 'PUT', '/admin/config', json=body)
        self.assertEqual({k: config[k] for k in body}, body)
        user = self.call('admin', 'POST', '/admin/users', code=201, json={
            'username': '王伟', 'department': '开发', 'password': 'temporary', 'role': 'user',
        })
        self.assertEqual(user['account'], 'wangwei')
        self.call('admin', 'PUT', f'/admin/users/{user["id"]}', json={'account': 'wangwei2'})
        self.assertEqual(self.call('admin', 'GET', f'/admin/users/{user["id"]}')['account'], 'wangwei2')

    def test_batch_write_error_removes_partial_blob_only(self):
        fid = self.upload_in_directory()
        other = int(self.upload('public', name='写入失败.txt').split('/')[-1])
        before = set(Path(self.storage.name).rglob('*'))
        save = FileStorage.save

        def write_file(source, target):
            save(source, target)
            if source.filename == '写入失败.txt':
                raise OSError('simulated disk error')

        with patch.object(FileStorage, 'save', write_file), self.assertLogs('services.file_service'):
            result = self.call('admin', 'POST', '/files/batch/copy',
                               json={'file_ids': [fid, other], 'target_directory_id': None})
        self.assertEqual((result['success_count'], result['fail_count']), (1, 1))
        self.assertEqual(len(set(Path(self.storage.name).rglob('*')) - before), 1)
        self.assertEqual(self.call('admin', 'GET', '/audit/copy')['total'], 1)
        self.assertEqual(self.call('admin', 'GET', '/files/')['total'], 3)
