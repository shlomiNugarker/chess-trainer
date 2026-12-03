"""firestore.rules against the Firestore emulator (never the real project): the anonymous counters accept a small step up
and nothing else, and users/ stays closed to anyone who is not signed in.
    firebase emulators:exec --only firestore --project demo-chess "python scripts/qa/rules.py"
"""
import sys
import json, urllib.request, urllib.error
BASE = 'http://127.0.0.1:8080/v1/projects/demo-chess/databases/(default)/documents'
def commit(path, fields, raw=None):
    body = raw or {'writes': [{'transform': {'document': f'projects/demo-chess/databases/(default)/documents/{path}',
        'fieldTransforms': [{'fieldPath': f, 'increment': {'integerValue': str(n)}} for f, n in fields.items()]}}]}
    req = urllib.request.Request(BASE + ':commit', data=json.dumps(body).encode(), headers={'content-type': 'application/json'})
    try:
        with urllib.request.urlopen(req) as r: return r.status
    except urllib.error.HTTPError as e: return e.code
def get(path):
    try:
        with urllib.request.urlopen(BASE + '/' + path) as r: return r.status
    except urllib.error.HTTPError as e: return e.code
res = {}
res['create +1'] = commit('stats/2026-12-02', {'visit': 1, 'new': 1})
res['update +1'] = commit('stats/2026-12-02', {'visit': 1, 'puzzle_solved': 100})
res['decrement'] = commit('stats/2026-12-02', {'visit': -1})
res['too big'] = commit('stats/2026-12-02', {'visit': 101})
res['unknown field'] = commit('stats/2026-12-02', {'uid': 1})
res['bad day'] = commit('stats/hello', {'visit': 1})
res['cohort +1'] = commit('cohorts/2026-W49', {'new': 1, 'returned': 1})
res['cohort unknown'] = commit('cohorts/2026-W49', {'visit': 1})
res['cohort bad week'] = commit('cohorts/2026-49', {'new': 1})
res['set (not increment)'] = commit(None, None, {'writes': [{'update': {'name': 'projects/demo-chess/databases/(default)/documents/stats/2026-12-03', 'fields': {'visit': {'integerValue': '5000'}}}}]})
res['set string'] = commit(None, None, {'writes': [{'update': {'name': 'projects/demo-chess/databases/(default)/documents/stats/2026-12-04', 'fields': {'visit': {'stringValue': 'x'}}}}]})
res['remove a counter (mask)'] = commit(None, None, {'writes': [{'update': {'name': 'projects/demo-chess/databases/(default)/documents/stats/2026-12-02', 'fields': {}}, 'updateMask': {'fieldPaths': ['visit']}}]})
res['empty the day (set)'] = commit(None, None, {'writes': [{'update': {'name': 'projects/demo-chess/databases/(default)/documents/stats/2026-12-02', 'fields': {}}}]})
res['read'] = get('stats/2026-12-02')
res['users still closed'] = get('users/abc')
for k, v in res.items(): print(f'{k}: {v}')
expect = {'create +1': 200, 'update +1': 200, 'decrement': 403, 'too big': 403, 'unknown field': 403, 'bad day': 403, 'cohort +1': 200,
          'cohort unknown': 403, 'cohort bad week': 403, 'set (not increment)': 403, 'set string': 403, 'remove a counter (mask)': 403, 'empty the day (set)': 403, 'read': 403, 'users still closed': 403}
bad = {k: (res[k], v) for k, v in expect.items() if res[k] != v}
print('rules: all good' if not bad else f'rules: FAILED {bad}')
sys.exit(1 if bad else 0)
