"""Synthetic regression for tutor-review completion and later access."""
from datetime import timedelta
import unittest
import test_mastery as fixtures
from server import AppError


class ExerciseCheckoffTests(unittest.TestCase):
    setUp = fixtures.MasteryReviewTests.setUp
    tearDown = fixtures.MasteryReviewTests.tearDown
    call = fixtures.MasteryReviewTests.call

    def test_placeholder_cannot_be_finished_without_tutor_exercise(self):
        result = self.call('/api/parent/tasks', {
            'title':'Synthetic body paragraph', 'subject':'English',
            'instructions':'Keep your draft.', 'scope':'practice', 'requiresTutorApproval':True,
        }, 'parent')
        ident = result['id']
        self.assertTrue(result['needsTutorExercise'])
        self.call(f'/api/tasks/{ident}/report')
        with self.assertRaisesRegex(AppError, 'tutor-reviewed'):
            self.call(f'/api/tasks/{ident}/complete')
        with self.assertRaisesRegex(AppError, 'tutor-reviewed'):
            self.call(f'/api/parent/tasks/{ident}/confirm', {}, 'parent')
        self.assertIsNone(self.store.task(ident)['completedAt'])

    def test_old_published_completed_exercise_remains_viewable(self):
        done = self.store.stamp()
        self.task['completedAt'] = done
        self.now += timedelta(days=2)
        rows = self.store.view()['schoolwork']['completedExercises']
        self.assertEqual([(row['id'], row['completedAt']) for row in rows],
                         [(self.task['id'], done)])
        self.quiz['published'] = False
        self.assertEqual(self.store.view()['schoolwork']['completedExercises'], [])
        self.assertEqual(self.task['completedAt'], done)
