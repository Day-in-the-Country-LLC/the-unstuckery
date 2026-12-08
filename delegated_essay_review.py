"""Read-only, independently authorized essay exercise progress, not school submissions."""
from datetime import date
import hashlib
import hmac
import os
import re
from urllib.parse import parse_qs

from practice import PracticeError

PATH = '/api/delegated-essay-review'
KEY = re.compile(r'[A-Za-z0-9_-]{43,128}')
DIGEST = re.compile(r'[0-9a-f]{64}')


def authorize(authorization):
    expected = os.environ.get('UNSTUCKERY_ESSAY_REVIEW_SHA256', '')
    writer = os.environ.get('UNSTUCKERY_DELEGATED_SCHOOLWORK_SHA256', '')
    match = re.fullmatch(r'Bearer (.+)', authorization)
    if (not DIGEST.fullmatch(expected) or hmac.compare_digest(expected, writer)
            or not match or not KEY.fullmatch(match[1])
            or not hmac.compare_digest(hashlib.sha256(match[1].encode('ascii')).hexdigest(), expected)):
        raise PracticeError('Delegated essay review access is not available.', 401)


def review_date(query):
    params = parse_qs(query, keep_blank_values=True)
    if set(params) == {'date'} and len(params['date']) == 1:
        value = params['date'][0]
        if re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
            try:
                return date.fromisoformat(value).isoformat()
            except ValueError:
                pass
    raise PracticeError('Supply one valid plan date.')


def snapshot(store, selected):
    # Compute current sequential approval without touching the live store or
    # constructing parent/student views containing private prose.
    data = store.state.get('practice', {})
    quizzes = {q['id']: q for q in data.get('quizzes', []) if q.get('published')
               and q.get('reviewMode') == 'mastery'}
    results = []
    for task in store.state.get('tasks', []):
        if (task.get('kind') != 'school' or task.get('planDate') != selected
                or task.get('archived') or task.get('archivedAt') or task.get('hidden')
                or not (re.search(r'\b(?:essay|body paragraph)\b', task.get('title', ''), re.IGNORECASE)
                        or re.search(r'\bexpository writing\b', task.get('subject', ''), re.IGNORECASE))):
            continue
        quiz = quizzes.get(task.get('practiceQuizId'))
        if not quiz or quiz.get('taskId') != task['id']:
            continue
        latest = {}
        versions = {q['id']: q['questionVersion'] for q in quiz['questions']}
        attempts = [a for a in data.get('attempts', [])
                    if a.get('quizId') == quiz['id'] and a.get('questionId') in versions
                    and versions[a['questionId']] == a.get('questionVersion')]
        for a in attempts:
            latest[a['questionId']] = a
        for question_id, attempt_id in quiz.get('reopenedAttempts', {}).items():
            if latest.get(question_id, {}).get('id') == attempt_id:
                latest.pop(question_id)
        revisits = {r.get('questionId') for r in data.get('revisits', [])
                    if r.get('quizId') == quiz['id'] and r.get('questionId') in versions
                    and versions[r['questionId']] == r.get('questionVersion')
                    and not r.get('completedAt')}
        total = accepted = pending = 0
        preceding = []
        blocked = False
        for q in quiz['questions']:
            required = bool(q.get('required'))
            total += required
            a = latest.get(q['id'])
            sequential = quiz.get('sequential')
            current = a and (not sequential or (not blocked and a.get('sequenceContext', []) == preceding))
            approved = current and a.get('grade') == 'correct' and a.get('reviewedBy') == 'assistant'
            if required and approved and q['id'] not in revisits:
                accepted += 1
            if required and current and a.get('grade') == 'pending':
                pending += 1
            if sequential:
                if approved:
                    preceding.append(a['id'])
                else:
                    blocked = True
        submitted_at = max((a['at'] for a in attempts if a.get('at')), default=None)
        reviewed_at = max((a['reviewedAt'] for a in attempts
                           if a.get('reviewedBy') == 'assistant' and a.get('reviewedAt')), default=None)
        results.append({'title': task['title'], 'taskId': task['id'], 'acceptedSteps': accepted,
                        'requiredSteps': total, 'pendingSteps': pending,
                        'allRequiredAccepted': bool(total and accepted == total),
                        'lastResponseAt': submitted_at, 'lastTutorReviewAt': reviewed_at,
                        'studentReportedAt': task.get('reportedAt') if task.get('reportedBy') == 'river' else None,
                        'taskCompletedAt': task.get('completedAt')})
    results.sort(key=lambda row: (row['lastResponseAt'] or '', row['taskId']), reverse=True)
    return {'date': selected, 'exercises': results[:25], 'truncated': len(results) > 25}
