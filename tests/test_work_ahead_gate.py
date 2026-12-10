"""Server checks use an isolated app store with fictional work only."""
import tempfile
import unittest
from datetime import datetime
from zoneinfo import ZoneInfo
from server import RiverStore, AppError
from practice import PracticeError, practice_state

class WorkAheadTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        tz = ZoneInfo('America/Indiana/Indianapolis')
        self.store = RiverStore(self.tmp.name, now=lambda: datetime(2026,12,9,17,tzinfo=tz))
        self.current = self.store.create_task({'title':'Today task','subject':'Test','instructions':'Do the work',
                                               'planDate':'2026-12-09','requirements':{}})
        self.future = self.store.create_task({'title':'Future task','subject':'Test','instructions':'Do the work',
                                              'planDate':'2026-12-10','requirements':{}})
    def tearDown(self):
        self.store.db.close()
        self.tmp.cleanup()
    def test_today_has_priority_and_reported_is_not_complete(self):
        self.assertTrue(self.store.view()['schoolwork']['workAheadLocked'])
        self.store.mutate('/api/tasks/'+self.current['id']+'/report',{},'river')
        self.assertTrue(self.store.view()['schoolwork']['workAheadLocked'])
        with self.assertRaisesRegex(AppError,'Finish your current'):
            self.store.mutate('/api/tasks/'+self.future['id']+'/report',{},'river')
        self.store.mutate('/api/tasks/'+self.current['id']+'/complete',{},'river')
        self.assertFalse(self.store.view()['schoolwork']['workAheadLocked'])
        self.store.mutate('/api/tasks/'+self.future['id']+'/report',{},'river')
    def test_future_mastery_quiz_is_hidden_and_direct_answer_is_blocked(self):
        data={'title':'Future practice','subject':'Writing','planDate':'2026-12-10','reviewMode':'mastery','sourceMaterial':'Synthetic source notes',
              'concepts':[{'id':'a','label':'Writing','goal':'A supported idea'}],
              'questions':[{'id':'q1','conceptId':'a','prompt':'Give an example.','rubric':'Explain why it fits.','type':'rubric'}]}
        self.store.mutate('/api/parent/practice/quizzes',data,'parent')
        [q] = practice_state(self.store,'parent')['quizzes']
        self.store.mutate('/api/parent/practice/quizzes/'+q['id']+'/publish',{'approved':True},'parent')
        self.assertNotIn(q['id'], [v['id'] for v in practice_state(self.store,'river')['quizzes']])
        with self.assertRaisesRegex(PracticeError,'Finish your current'):
            self.store.mutate('/api/practice/mastery/'+q['id']+'/answer',{'questionId':'q1','answer':'Fictional work'},'river')
        self.assertIn(q['id'], [v['id'] for v in practice_state(self.store,'parent')['quizzes']])
    def test_old_undated_to_today_work_does_not_create_permanent_lock(self):
        self.store.task(self.current['id'])['planDate']='2026-10-01'
        self.assertFalse(self.store.view()['schoolwork']['workAheadLocked'])


