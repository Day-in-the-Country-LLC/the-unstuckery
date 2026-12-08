"""Synthetic opt-in tutor completion through the app's server routes."""
import unittest
import test_mastery as fixtures
from mastery import status
from practice import PracticeError, practice_state
from server import AppError


class TutorCompletionTests(unittest.TestCase):
    tearDown = fixtures.MasteryReviewTests.tearDown
    call = fixtures.MasteryReviewTests.call
    answer = fixtures.MasteryReviewTests.answer
    review = fixtures.MasteryReviewTests.review
    ready = fixtures.MasteryReviewTests.ready
    confirm = fixtures.MasteryReviewTests.confirm

    def setUp(self):
        fixtures.MasteryReviewTests.setUp(self)
        draft = {
            'title': 'Synthetic tutor-only exercise', 'subject': 'Writing',
            'reviewMode': 'mastery', 'completionMode': 'tutor',
            'sourceMaterial': 'Synthetic assignment handout',
            'concepts': [{'id': 'c', 'label': 'Revision', 'goal': 'Support a claim'}],
            'questions': [{'id': f'q{i}', 'conceptId': 'c', 'type': 'rubric',
                           'prompt': f'Synthetic prompt {i}', 'rubric': 'Synthetic evidence',
                           'required': True} for i in (1, 2)],
        }
        self.id = self.call('/api/assistant/practice/drafts', draft, 'assistant')['quizIds'][0]
        self.call('/api/parent/practice/quizzes/'+self.id+'/publish', {'reviewed': True}, 'parent')
        self.quiz = next(q for q in self.store.state['practice']['quizzes'] if q['id'] == self.id)
        self.task = self.store.task(self.quiz['taskId'])

    def test_pending_and_retry_cannot_complete_then_tutor_approval_completes(self):
        for path, actor in [('report', 'river'), ('complete', 'river'), ('correct', 'parent')]:
            prefix = '/api/parent/tasks/' if actor == 'parent' else '/api/tasks/'
            with self.assertRaises((AppError, PracticeError)):
                self.call(prefix+self.task['id']+'/'+path, {}, actor)
        with self.assertRaises((AppError, PracticeError)):
            self.confirm()
        first, second = self.answer(1), self.answer(2)
        self.review(first)
        self.review(second, False)
        self.assertIsNone(self.store.task(self.task['id'])['completedAt'])
        retry = self.answer(2)
        self.assertIsNone(status(self.store, self.quiz)['tutorCompletedAt'])
        self.review(retry)
        task = self.store.task(self.task['id'])
        self.assertIsNotNone(task['completedAt'])
        self.assertEqual(task['completionBasis']['type'], 'tutor_approval')
        self.assertIsNone(task['parentConfirmed'])
        self.assertEqual(status(self.store, self.quiz)['tutorCompletedAt'], task['completedAt'])

    def test_reopen_preserves_old_response_and_requires_new_tutor_approval(self):
        first, second = self.answer(1), self.answer(2)
        self.review(first)
        self.review(second)
        path = '/api/practice/mastery/'+self.id+'/reopen'
        self.call(path, {'questionId': 'q1'})
        task = self.store.task(self.task['id'])
        self.assertIsNone(task['completedAt'])
        self.assertIsNone(task['completionBasis'])
        view = next(x for x in practice_state(self.store, 'river')['quizzes'] if x['id'] == self.id)
        rows = view['mastery']['questions']
        self.assertEqual([row['status'] for row in rows], ['unanswered', 'approved'])
        self.assertEqual(rows[0]['responses'][0]['answer'], first['answer'])
        with self.assertRaises(PracticeError):
            self.review(first)
        retry = self.answer(1)
        self.review(retry)
        self.assertIsNotNone(self.store.task(self.task['id'])['completedAt'])

    def test_nonpublished_cannot_reopen(self):
        self.review(self.answer(1))
        self.quiz['published'] = False
        with self.assertRaises(PracticeError):
            self.call('/api/practice/mastery/'+self.id+'/reopen', {'questionId': 'q1'})
