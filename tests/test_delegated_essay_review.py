import copy
import hashlib
import os
from types import SimpleNamespace
import unittest
import threading
from server import RiverHandler
from unittest.mock import patch

from delegated_essay_review import authorize, review_date, snapshot
from practice import PracticeError


class EssayReviewTest(unittest.TestCase):
    def test_independent_key_and_calendar_date(self):
        key, writer = 'a'*43, 'b'*43
        digest = lambda raw: hashlib.sha256(raw.encode()).hexdigest()
        with patch.dict(os.environ, {'UNSTUCKERY_ESSAY_REVIEW_SHA256': digest(key),
                                    'UNSTUCKERY_DELEGATED_SCHOOLWORK_SHA256': digest(writer)}):
            authorize('Bearer '+key)
            for header in ('', 'Bearer '+writer, 'Bearer '+'z'*43):
                with self.assertRaises(PracticeError):
                    authorize(header)
        with patch.dict(os.environ, {'UNSTUCKERY_ESSAY_REVIEW_SHA256': digest(writer),
                                    'UNSTUCKERY_DELEGATED_SCHOOLWORK_SHA256': digest(writer)}):
            with self.assertRaises(PracticeError):
                authorize('Bearer '+writer)
        self.assertEqual(review_date('date=2026-12-07'), '2026-12-07')
        for query in ('', 'date=2026-02-31','date=2026-12-07&date=2026-12-08','date=2026-12-07&student=another'):
            with self.assertRaises(PracticeError):
                review_date(query)

    def test_http_handler_denies_missing_credentials_and_posts(self):
        key = 'a'*43
        store = SimpleNamespace(state={}, lock=threading.Lock())
        def call(method, path, authorization):
            handler = object.__new__(RiverHandler)
            handler.server = SimpleNamespace(store=store,server_port=8080)
            handler.path = path
            handler.headers = {'Host':'localhost:8080','Authorization':authorization}
            output = []
            handler.output = lambda data, status=200: output.append((status,data))
            handler.serve(method)
            return output[0]
        with patch.dict(os.environ,{'UNSTUCKERY_ESSAY_REVIEW_SHA256':hashlib.sha256(key.encode()).hexdigest()}):
            path = '/api/delegated-essay-review?date=2026-12-07'
            self.assertEqual(call('GET',path,'')[0],401)
            self.assertEqual(call('POST',path,'Bearer '+key)[0],405)
            self.assertEqual(call('GET',path,'Bearer '+key),(200,{'date':'2026-12-07','exercises':[],'truncated':False}))
        self.assertEqual(store.state,{})

    def test_essay_only_current_step_minimal_projection(self):
        quiz = {'id':'quiz','reviewMode':'mastery','published':True,'sequential':True,'taskId':'task',
                'questions':[{'id':q,'questionVersion':'v2','required':True} for q in ('one','two')]}
        task = {'id':'task','title':'Cell-phone essay introduction','kind':'school','planDate':'2026-12-07',
                'practiceQuizId':'quiz','reportedAt':'2026-12-07T22:00:00Z','reportedBy':'river'}
        base = {'quizId':'quiz','questionVersion':'v2','at':'2026-12-07T21:00:00Z',
                'answer':'SYNTHETIC PRIVATE ANSWER','feedback':'SYNTHETIC PRIVATE FEEDBACK'}
        first = dict(base,id='first',questionId='one',grade='correct',reviewedBy='assistant',
                     reviewedAt='2026-12-07T21:01:00Z')
        second = dict(base,id='second',questionId='two',grade='pending',sequenceContext=['first'])
        older = dict(first,questionVersion='v1',at='2026-12-08T21:00:00Z')
        state={'tasks':[task,dict(task,id='other',title='Unrelated schoolwork'),
                        dict(task,id='off-date',planDate='2026-12-08')],
               'practice':{'quizzes':[quiz], 'attempts':[first,second,older]}}
        store=SimpleNamespace(state=state)
        before=copy.deepcopy(state)
        out=snapshot(store,'2026-12-07')
        self.assertEqual(store.state,before)
        self.assertEqual(len(out['exercises']),1)
        row,=out['exercises']
        self.assertEqual((row['acceptedSteps'], row['pendingSteps'], row['requiredSteps']), (1,1,2))
        self.assertEqual(row['lastResponseAt'],base['at'])
        self.assertIsNone(row['taskCompletedAt'])
        self.assertNotIn('SYNTHETIC PRIVATE',repr(out))
        self.assertFalse(row['allRequiredAccepted'])
        second.update(grade='correct',reviewedBy='assistant')
        self.assertTrue(snapshot(store,'2026-12-07')['exercises'][0]['allRequiredAccepted'])
        self.assertIsNone(snapshot(store,'2026-12-07')['exercises'][0]['taskCompletedAt'])
        second['sequenceContext']=['stale']
        self.assertFalse(snapshot(store,'2026-12-07')['exercises'][0]['allRequiredAccepted'])


if __name__ == '__main__':
    unittest.main()
