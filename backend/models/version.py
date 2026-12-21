from models import db, fmt_utc


class FileHistory(db.Model):
    """Separate from file_records so existing installations need no ALTER TABLE."""
    __tablename__ = 'file_histories'

    file_id = db.Column(db.Integer, db.ForeignKey('file_records.id'), primary_key=True)
    project_id = db.Column(db.Integer, db.ForeignKey('projects.id'), index=True)
    current_number = db.Column(db.Integer, nullable=False, default=1)
    final_number = db.Column(db.Integer)
    # Also serialize decisions on a single version on databases without row locks.
    revision = db.Column(db.Integer, nullable=False, default=1)
    __mapper_args__ = {'version_id_col': revision, 'version_id_generator': False}

    versions = db.relationship('FileVersion', cascade='all, delete-orphan',
                               order_by='FileVersion.number.desc()')

    @classmethod
    def start(cls, record, note='首次上传', project_id=None):
        record.history = cls(project_id=project_id, current_number=1, revision=1,
                             versions=[FileVersion.initial(record, note)])


class FileVersion(db.Model):
    """The content and change note are immutable. Only review fields may change."""
    __tablename__ = 'file_versions'

    file_id = db.Column(db.Integer, db.ForeignKey('file_histories.file_id'), primary_key=True)
    number = db.Column(db.Integer, primary_key=True)
    original_filename = db.Column(db.String(512), nullable=False)
    file_path = db.Column(db.String(1024), nullable=False)
    file_size = db.Column(db.BigInteger, nullable=False)
    mime_type = db.Column(db.String(128))
    author_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    created_at = db.Column(db.DateTime, nullable=False)
    change_note = db.Column(db.String(500), nullable=False)
    restored_from = db.Column(db.Integer)

    status = db.Column(db.String(16), nullable=False)  # recorded / draft / pending / approved / rejected
    submitted_by = db.Column(db.Integer, db.ForeignKey('users.id'))
    submitted_at = db.Column(db.DateTime)
    reviewer_id = db.Column(db.Integer, db.ForeignKey('users.id'))
    reviewed_at = db.Column(db.DateTime)
    review_note = db.Column(db.String(500))

    author = db.relationship('User', foreign_keys=[author_id])
    submitter = db.relationship('User', foreign_keys=[submitted_by])
    reviewer = db.relationship('User', foreign_keys=[reviewer_id])

    @classmethod
    def initial(cls, record, note='历史文件导入'):
        return cls(
            file_id=record.id, number=1, original_filename=record.original_filename,
            file_path=record.file_path, file_size=record.file_size, mime_type=record.mime_type,
            author_id=record.owner_id, author=record.owner, created_at=record.created_at,
            change_note=note, status='draft' if record.scope == 'project' else 'recorded',
        )

    def to_dict(self):
        return {
            'number': self.number,
            'original_filename': self.original_filename,
            'file_size': self.file_size,
            'mime_type': self.mime_type,
            'author_id': self.author_id,
            'author_name': self.author.username,
            'created_at': fmt_utc(self.created_at),
            'change_note': self.change_note,
            'restored_from': self.restored_from,
            'status': self.status,
            'submitted_by': self.submitted_by,
            'submitter_name': self.submitter.username if self.submitter else None,
            'submitted_at': fmt_utc(self.submitted_at),
            'reviewer_id': self.reviewer_id,
            'reviewer_name': self.reviewer.username if self.reviewer else None,
            'reviewed_at': fmt_utc(self.reviewed_at),
            'review_note': self.review_note,
        }
