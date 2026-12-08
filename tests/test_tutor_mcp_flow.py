"""HTTP smoke test with fictional data; no external tutor or real student records."""
import hashlib
import json
import os
import tempfile
import threading
import unittest
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from unittest.mock import patch

from server import create_server


class TutorMcpFlowTests(unittest.TestCase):
    def test_draft_publish_respond_revise_approve_and_reopen(self):
        writer, reader = 'w' * 43, 'r' * 43
        def digest(key):
            return hashlib.sha256(key.encode()).hexdigest()
        config = {'UNSTUCKERY_DELEGATED_SCHOOLWORK_SHA256': digest(writer),
                  'UNSTUCKERY_ESSAY_REVIEW_SHA256': digest(reader)}
        with tempfile.TemporaryDirectory() as data, patch.dict(os.environ, config):
            server = create_server(data, port=0)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            host = f'http://127.0.0.1:{server.server_port}'
            day = server.store.today()
            def call(path, data=None, key=None):
                headers = {'Origin': host, 'Content-Type': 'application/json',
                           'X-Student-Request': '1'}
                if key:
                    headers['Authorization'] = 'Bearer ' + key
                req = Request(host + path, data=json.dumps(data).encode() if data is not None else None,
                              headers=headers)
                try:
                    response = urlopen(req, timeout=5)
                except HTTPError as exc:
                    response = exc
                with response:
                    return response.status, json.loads(response.read())
            try:
                check = '/api/delegated-essay-review?date=' + day
                self.assertEqual(call(check, key=writer)[0], 401)
                exercise = {'requestId': 'synthetic-flow', 'title': 'Body Paragraph #2',
                            'subject': 'Writing', 'planDate': day, 'reviewMode': 'mastery',
                            'sequential': True, 'sourceMaterial': 'Fictional source note',
                            'concepts': [{'id': 'source', 'label': 'Support', 'goal': 'Use a source'}],
                            'questions': [{'id': 'evidence', 'conceptId': 'source', 'type': 'rubric',
                                           'prompt': 'Explain the evidence.', 'rubric': 'Use fictional evidence.',
                                           'required': True}]}
                root = '/api/delegated-schoolwork/exercises'
                self.assertEqual(call(root, exercise, reader)[0], 401)
                code, draft = call(root, exercise, writer)
                self.assertEqual(code, 200, draft)
                quiz_id = draft['quizId']
                code, pub = call(root + '/' + quiz_id + '/publish', {
                    'expectedRevision': draft['revision'], 'plannedMinutes': 10,
                    'instructions': 'Draft and revise a fictional paragraph.'
                }, writer)
                self.assertEqual(code, 200, pub)
                self.assertEqual(call('/api/tasks/' + pub['taskId'] + '/complete', {})[0], 409)
                native = '/api/practice/mastery/' + quiz_id
                def answer_and_review(answer, correct):
                    code, response = call(native + '/answer', {'questionId': 'evidence', 'answer': answer})
                    self.assertEqual(code, 200, response)
                    attempt = server.store.state['practice']['attempts'][-1]['id']
                    code, result = call('/api/assistant/practice/attempts/' + attempt + '/review',
                                        {'correct': correct, 'independent': True, 'rubricEvidence': 'Synthetic private evidence.',
                                         'feedback': 'Synthetic private feedback.'}, server.store.assistant_token)
                    self.assertEqual(code, 200, result)
                answer_and_review('Synthetic unsupported draft.', False)
                self.assertFalse(call(check, key=reader)[1]['exercises'][0]['allRequiredAccepted'])
                answer_and_review('Synthetic revision with evidence from the named source.', True)
                code, result = call(check, key=reader)
                self.assertEqual(code, 200, result)
                item = result['exercises'][0]
                self.assertTrue(item['allRequiredAccepted'])
                self.assertTrue(item['taskCompletedAt'])
                self.assertNotIn('Synthetic private', json.dumps(result))
                self.assertNotIn('Synthetic revision', json.dumps(result))
                self.assertEqual(call(native + '/reopen', {'questionId': 'evidence'})[0], 200)
                reopened = call(check, key=reader)[1]['exercises'][0]
                self.assertEqual(reopened['acceptedSteps'], 0)
                self.assertIsNone(reopened['taskCompletedAt'])
                self.assertEqual(len(server.store.state['practice']['attempts']), 2)
            finally:
                server.shutdown()
                thread.join(timeout=5)
                server.server_close()
                server.store.db.close()
