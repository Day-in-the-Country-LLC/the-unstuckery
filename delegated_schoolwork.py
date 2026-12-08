"""Narrow, server-to-server delegation for a single Unstuckery installation."""
import hashlib
import hmac
import os
import re

from practice import PracticeError

PREFIX = '/api/delegated-schoolwork'
_IDENT = r'[A-Za-z0-9_-]{1,100}'
_KEY = re.compile(r'[A-Za-z0-9_-]{43,128}')
_HASH = re.compile(r'[0-9a-f]{64}')


def credential(authorization):
    """Store only a SHA-256 digest of an independently generated random key."""
    expected = os.environ.get('UNSTUCKERY_DELEGATED_SCHOOLWORK_SHA256', '')
    if not _HASH.fullmatch(expected) or not authorization.startswith('Bearer '):
        raise PracticeError('Delegated schoolwork access is not available.', 401)
    secret = authorization[7:]
    if not _KEY.fullmatch(secret) or not hmac.compare_digest(
            hashlib.sha256(secret.encode('ascii')).hexdigest(), expected):
        raise PracticeError('Delegated schoolwork access is not available.', 401)
    return expected[:16]


def operation(method, path):
    if method == 'GET' and path == PREFIX + '/plan':
        return 'plan', None
    if method == 'POST':
        if path == PREFIX + '/assignments':
            return 'add', None
        if path == PREFIX + '/exercises':
            return 'draft', None
        for route, op in ((r'/assignments/(' + _IDENT + ')', 'revise'),
                          (r'/exercises/(' + _IDENT + r')/publish', 'publish')):
            match = re.fullmatch(PREFIX + route, path)
            if match:
                return op, match[1]
    raise PracticeError('This route is outside delegated schoolwork access.', 403)


def dispatch(store, op, ident, actor_id, *, day=None, body=None):
    from manager_access import PREFIX as MANAGER, plan_revision, revision, mutate_delegated
    if op == 'plan':
        from server import valid_date
        if not day:
            raise PracticeError('Choose one plan date.')
        selected = valid_date(day)
        return {'date': selected, 'planRevision': plan_revision(store), 'tasks': [
            {'id': task['id'], 'title': task['title'], 'planDate': selected,
             'managerRevision': revision(task)}
            for task in store.state['tasks']
            if task['kind'] == 'school' and task.get('planDate') == selected]}
    if not isinstance(body, dict):
        raise PracticeError('Use a schoolwork update object.')
    if op in ('add', 'revise'):
        if op == 'add' and body.get('scope') != 'assignment':
            raise PracticeError('This action only creates school assignments.')
        if op == 'revise' and store.task(ident).get('scope') != 'assignment':
            raise PracticeError('This action only revises school assignments.', 403)
        path = MANAGER + '/tasks' + ('/' + ident if op == 'revise' else '')
        out = mutate_delegated(store, path, body, actor_id)
        return {key: out[key] for key in ('ok', 'taskId', 'reused')}
    if op not in ('draft', 'publish'):
        raise PracticeError('Unknown delegated schoolwork action.', 403)
    from planner import mutate_exercise
    requests = store.state.setdefault('delegatedSchoolworkDrafts', {})
    if op == 'draft':
        request_id = body.get('requestId')
        if not isinstance(request_id, str) or not re.fullmatch(_IDENT, request_id):
            raise PracticeError('Include a stable requestId for this exercise.')
        allowed = {'requestId', 'title', 'subject', 'planDate', 'reviewMode', 'questions', 'sourceUrl', 'sourceNote',
                   'concepts', 'sourceMaterial', 'sequential'}
        if set(body) - allowed:
            raise PracticeError('This connection accepts exercise content only.')
        prefixed = 'schoolwork_' + hashlib.sha256(request_id.encode('ascii')).hexdigest()
        out = mutate_exercise(store, '/api/planner/practice/drafts',
                              dict(body, requestId=prefixed, completionMode='tutor'), 'planner')
        requests[out['quizId']] = True
        return {key: out[key] for key in ('ok', 'quizId', 'revision', 'reused') if key in out}
    if requests.get(ident) is not True:
        raise PracticeError('Only exercises drafted through this connection can be published.', 403)
    out = mutate_exercise(store, '/api/planner/practice/quizzes/' + ident + '/publish', body, 'planner')
    return {key: out[key] for key in ('ok', 'quizId', 'taskId', 'published', 'reused') if key in out}
