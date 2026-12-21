"""Convert Office content to semantic HTML. The reader supplies typography and colors."""
import re
from contextlib import closing

from markupsafe import escape


def _table(rows):
    parts = ['<table><tbody>']
    for row in rows:
        parts.append('<tr>')
        parts.extend(f'<td>{escape(value) if value is not None else ""}</td>' for value in row)
        parts.append('</tr>')
    parts.append('</tbody></table>')
    return ''.join(parts)


def word_html(path):
    from docx import Document
    from docx.table import Table

    parts = []
    for block in Document(path).iter_inner_content():
        if isinstance(block, Table):
            parts.append(_table((cell.text for cell in row.cells) for row in block.rows))
        elif block.text.strip():
            style = block.style.name if block.style else ''
            heading = re.fullmatch(r'Heading ([1-9])', style)
            tag = 'h1' if style == 'Title' else 'p'
            if heading:
                tag = f'h{min(6, int(heading[1]))}'
            parts.append(f'<{tag}>{escape(block.text)}</{tag}>')
    return ''.join(parts)


def excel_html(path):
    from openpyxl import load_workbook

    with closing(load_workbook(path, read_only=True, data_only=True)) as book:
        return _table(book.active.iter_rows(values_only=True))
