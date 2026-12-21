import re
from datetime import datetime, timedelta, timezone

from werkzeug.exceptions import BadRequest


def date_filters(column, start, end):
    """Treat date/minute precision as a whole day/minute. Persisted timestamps are UTC."""
    conditions = []
    for raw, is_end in ((start, False), (end, True)):
        if not raw:
            continue
        match = re.fullmatch(
            r'\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d(:\d\d(?:\.\d{1,6})?)?(?:Z|[+-]\d\d:\d\d)?)?', raw)
        if not match:
            raise BadRequest('日期时间格式无效')
        try:
            value = datetime.fromisoformat(raw.replace('Z', '+00:00'))
            if value.tzinfo:
                value = value.astimezone(timezone.utc).replace(tzinfo=None)
            if not is_end:
                conditions.append(column >= value)
            elif match[1]:
                conditions.append(column <= value)
            else:
                step = timedelta(days=1) if len(raw) == 10 else timedelta(minutes=1)
                conditions.append(column < value + step)
        except (ValueError, OverflowError) as error:
            raise BadRequest('日期时间超出范围') from error
    return conditions
