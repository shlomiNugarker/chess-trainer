"""firestore.rules against the Firestore emulator (never the real project): the anonymous counters accept a small step up
and nothing else, feedback can be sent (within its limits) and never read, and users/ stays closed to anyone who is not
signed in.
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
def counters(day, counts, coll='stats'):
    """The layout the app sends since 4 Dec 2026 (statsCore.ts): a small document per counter, stats/{day}/n/{counter}."""
    body = {'writes': [{'transform': {'document': f'projects/demo-chess/databases/(default)/documents/{coll}/{day}/n/{c}',
        'fieldTransforms': [{'fieldPath': 'n', 'increment': {'integerValue': str(n)}}]}} for c, n in counts.items()]}
    return commit(None, None, body)
# the rules take only days around now: the days of the checks are the last ones (DAY[5] is today)
import datetime
TODAY = datetime.datetime.now(datetime.timezone.utc).date()
DAY = {n: (TODAY - datetime.timedelta(days=5 - n)).isoformat() for n in range(1, 6)}
WEEK = '%d-W%02d' % TODAY.isocalendar()[:2]
day = lambda n: (TODAY + datetime.timedelta(days=n)).isoformat()
res = {}
res['create +1'] = commit(f'stats/{DAY[2]}', {'visit': 1, 'new': 1})
res['update +1'] = commit(f'stats/{DAY[2]}', {'visit': 1, 'puzzle_solved': 100})
res['decrement'] = commit(f'stats/{DAY[2]}', {'visit': -1})
res['too big'] = commit(f'stats/{DAY[2]}', {'visit': 101})
res['unknown field'] = commit(f'stats/{DAY[2]}', {'uid': 1})
res['bad day'] = commit('stats/hello', {'visit': 1})
res['cohort +1'] = commit(f'cohorts/{WEEK}', {'new': 1, 'returned': 1})
res['cohort unknown'] = commit(f'cohorts/{WEEK}', {'visit': 1})
res['cohort bad week'] = commit('cohorts/2026-49', {'new': 1})
res['set (not increment)'] = commit(None, None, {'writes': [{'update': {'name': f'projects/demo-chess/databases/(default)/documents/stats/{DAY[3]}', 'fields': {'visit': {'integerValue': '5000'}}}}]})
res['set string'] = commit(None, None, {'writes': [{'update': {'name': f'projects/demo-chess/databases/(default)/documents/stats/{DAY[4]}', 'fields': {'visit': {'stringValue': 'x'}}}}]})
res['remove a counter (mask)'] = commit(None, None, {'writes': [{'update': {'name': f'projects/demo-chess/databases/(default)/documents/stats/{DAY[2]}', 'fields': {}}, 'updateMask': {'fieldPaths': ['visit']}}]})
res['empty the day (set)'] = commit(None, None, {'writes': [{'update': {'name': f'projects/demo-chess/databases/(default)/documents/stats/{DAY[2]}', 'fields': {}}}]})
# the worst case for Firestore's limit of 1000 expressions a request: every counter of the day at once, twice (the
# second time every one is checked against what is there); the counters are read from the rules themselves
import re, pathlib
# (the counters of the layout the app sends now: a document per counter; the old layout keeps a shorter list)
every = re.search(r"match /stats/\{day\}/n/\{counter\}.*?counter in \[([^\]]*)\]", pathlib.Path(__file__).resolve().parents[2].joinpath('firestore.rules').read_text(), re.S).group(1)
every = [x.strip().strip("'") for x in every.split(',')]
res['every counter at once'] = counters(f'{DAY[5]}', {f: 1 for f in every})
res['every counter again'] = counters(f'{DAY[5]}', {f: 1 for f in every})
res['counter: too big'] = counters(f'{DAY[5]}', {'visit': 101})
res['counter: down'] = counters(f'{DAY[5]}', {'visit': -1})
res['counter: unknown'] = counters(f'{DAY[5]}', {'uid': 1})
# the question of the first visit left by the puzzle or by a tab (17 Dec 2026); one counter the rules do not know loses the
# whole request; and a version of the app still cached, which sends a day in one document, is taken as before
res['welcome_puzzle, welcome_tab: taken'] = counters(f'{DAY[5]}', {'welcome_seen': 1, 'welcome_puzzle': 1, 'welcome_tab': 1})
res['welcome_puzzle beside an unknown one: refused'] = counters(f'{DAY[5]}', {'welcome_puzzle': 1, 'welcome_other': 1})
res['an old version, a day in one document: taken'] = commit(f'stats/{DAY[1]}', {'visit': 1, 'new': 1, 'lang_he': 1, 'phone': 1, 'welcome_seen': 1, 'welcome_player': 1, 'puzzle_solved': 3})
res['the new ones in the old layout: refused'] = commit(f'stats/{DAY[1]}', {'welcome_puzzle': 1})
res['counter: cohort'] = counters(f'{WEEK}', {'new': 1, 'returned': 1}, 'cohorts')
res['counter: other field'] = commit(None, None, {'writes': [{'transform': {'document': f'projects/demo-chess/databases/(default)/documents/stats/{DAY[5]}/n/visit', 'fieldTransforms': [{'fieldPath': 'x', 'increment': {'integerValue': '1'}}]}}]})
res['counter: read'] = get(f'stats/{DAY[5]}/n/visit')
res['read'] = get(f'stats/{DAY[2]}')
# only days around now: a script cannot make documents without end
import itertools
YEAR = TODAY.isocalendar()[0]
for n in itertools.chain(range(-12, 2), (-40, -80)): res[f'day {n:+d}: taken'] = counters(day(n), {'phone': 1})
for d in (day(-95), day(4), '9999-12-31', '0001-01-01', f'{TODAY.year}-99-99', f'{TODAY.year}-00-10', f'{TODAY.year}-02-31'):
    res[f'day {d}: refused'] = counters(d, {'phone': 1})
    res[f'day {d} (old layout): refused'] = commit(f'stats/{d}', {'phone': 1})
for w in (f'{YEAR}-W01', f'{YEAR}-W53', f'{YEAR - 1}-W52', f'{YEAR + 1}-W01'): res[f'week {w}: taken'] = counters(w, {'new': 1}, 'cohorts')
for w in ('9999-W01', f'{YEAR - 2}-W10', f'{YEAR}-W00', f'{YEAR}-W54', f'{YEAR}-W99'): res[f'week {w}: refused'] = counters(w, {'new': 1}, 'cohorts')
res['users still closed'] = get('users/abc')
# feedback (src/feedback.ts): created with its context, never read, changed or deleted; no other fields; size limits
import datetime as _dt
def post(path, fields):
    req = urllib.request.Request(BASE + '/' + path, data=json.dumps({'fields': fields}).encode(), headers={'content-type': 'application/json'})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read())['name'].split('/')[-1]
    except urllib.error.HTTPError as e: return e.code, None
def send(name, **over):
    exp = (_dt.datetime.now(_dt.timezone.utc) + _dt.timedelta(days=365)).strftime('%Y-%m-%dT%H:%M:%SZ')
    f = {'text': {'stringValue': 'The rook lesson was unclear'}, 'vote': {'stringValue': 'down'}, 'where': {'stringValue': 'basics:a2'},
         'lang': {'stringValue': 'he'}, 'device': {'stringValue': 'phone'}, 'version': {'stringValue': '77910fc'},
         'day': {'stringValue': f'{DAY[5]}'}, 'expireAt': {'timestampValue': exp}}
    for k, v in over.items():
        if v is None: f.pop(k, None)
        else: f[k] = v
    code, doc = post('feedback', f)
    res[name] = code
    return doc
doc = send('feedback: sent')
send('feedback: a vote only', text={'stringValue': ''})
send('feedback: empty', text={'stringValue': ''}, vote=None)
send('feedback: too long', text={'stringValue': 'x' * 501})
send('feedback: an id in it', uid={'stringValue': 'abc'})
send('feedback: a strange vote', vote={'stringValue': 'maybe'})
send('feedback: no expiry', expireAt=None)
send('feedback: kept for ever', expireAt={'timestampValue': '2099-01-01T00:00:00Z'})
send('feedback: errors too long', errors={'stringValue': 'e' * 2001})
res['feedback: read'] = get(f'feedback/{doc}') if doc else 0
res['feedback: list'] = get('feedback')
def patch(path):
    req = urllib.request.Request(BASE + '/' + path, data=json.dumps({'fields': {'text': {'stringValue': 'changed'}}}).encode(), headers={'content-type': 'application/json'}, method='PATCH')
    try:
        with urllib.request.urlopen(req) as r: return r.status
    except urllib.error.HTTPError as e: return e.code
def delete(path):
    req = urllib.request.Request(BASE + '/' + path, method='DELETE')
    try:
        with urllib.request.urlopen(req) as r: return r.status
    except urllib.error.HTTPError as e: return e.code
res['feedback: change'] = patch(f'feedback/{doc}') if doc else 0
res['feedback: delete'] = delete(f'feedback/{doc}') if doc else 0
for k, v in res.items(): print(f'{k}: {v}')
expect = {'create +1': 200, 'update +1': 200, 'decrement': 403, 'too big': 403, 'unknown field': 403, 'bad day': 403, 'cohort +1': 200,
          'cohort unknown': 403, 'cohort bad week': 403, 'set (not increment)': 403, 'set string': 403, 'remove a counter (mask)': 403, 'empty the day (set)': 403, 'read': 403, 'users still closed': 403, 'every counter at once': 200, 'every counter again': 200,
          'counter: too big': 403, 'counter: down': 403, 'counter: unknown': 403, 'counter: cohort': 200, 'counter: other field': 403, 'counter: read': 403,
          'feedback: sent': 200, 'feedback: a vote only': 200, 'feedback: empty': 403, 'feedback: too long': 403, 'feedback: an id in it': 403,
          'feedback: a strange vote': 403, 'feedback: no expiry': 403, 'feedback: kept for ever': 403, 'feedback: errors too long': 403,
          'feedback: read': 403, 'feedback: list': 403, 'feedback: change': 403, 'feedback: delete': 403}
expect |= {k: 200 if k.endswith(': taken') else 403 for k in res if k.endswith((': taken', ': refused'))}
bad = {k: (res[k], v) for k, v in expect.items() if res[k] != v}
print('rules: all good' if not bad else f'rules: FAILED {bad}')
sys.exit(1 if bad else 0)
