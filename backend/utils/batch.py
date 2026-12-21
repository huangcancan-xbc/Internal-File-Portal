BATCH_MAX = 100


def parse_file_ids(file_ids):
    if not file_ids or not isinstance(file_ids, list):
        return None, '请提供文件 ID 列表'
    try:
        ids = list(dict.fromkeys(int(x) for x in file_ids))
    except (TypeError, ValueError):
        return None, '文件 ID 格式无效'
    if not ids:
        return None, '请至少选择一个文件'
    if len(ids) > BATCH_MAX:
        return None, f'单次最多操作 {BATCH_MAX} 个文件'
    return ids, None


def batch_summary(results):
    success_count = sum(1 for r in results if r['status'] == 'success')
    fail_count = len(results) - success_count
    return {
        'success_count': success_count,
        'fail_count': fail_count,
        'results': results,
    }
