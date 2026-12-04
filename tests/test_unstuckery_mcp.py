import io
import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from integrations.unstuckery_mcp import register_unstuckery_tools


class Host:
    def tool(self):
        return lambda fn: fn


class Response(io.BytesIO):
    pass


class BridgeTests(unittest.TestCase):
    exercise = {"title": "Practice", "subject": "Math", "planDate": "2030-02-01",
                "concepts": [{"id": "concept"}], "questions": [{"id": "question"}]}
    token = "fake-test-credential-not-valid"

    def tool(self, permitted=True, origin="https://learning.example.com"):
        return register_unstuckery_tools(Host(), origin=origin, planner_token=self.token,
                                         authorize=lambda: permitted)

    def test_denied_never_reaches_backend(self):
        with patch("integrations.unstuckery_mcp.build_opener") as factory:
            with self.assertRaises(PermissionError):
                self.tool(False)("req", self.exercise, 5, "Try it.")
            factory.return_value.open.assert_not_called()

    def test_exact_routes_and_repeat_request(self):
        def draft():
            return Response(b'{"quizId":"quiz_1","revision":1}')
        def published():
            return Response(b'{"published":true,"taskId":"task_1","attempts":["private"]}')
        with patch("integrations.unstuckery_mcp.build_opener") as factory:
            request = factory.return_value.open
            request.side_effect = [draft(), published(), draft(), published()]
            invoke = self.tool()
            result = invoke("req", self.exercise, 5, "Try it.")
            self.assertEqual(invoke("req", self.exercise, 5, "Try it."), result)
            self.assertEqual(result, {"quizId":"quiz_1","taskId":"task_1","published":True,
                                      "planDate":"2030-02-01"})
            calls = [call.args[0] for call in request.call_args_list]
            self.assertEqual([c.full_url for c in calls[:2]], [
                "https://learning.example.com/api/planner/practice/drafts",
                "https://learning.example.com/api/planner/practice/quizzes/quiz_1/publish",
            ])
            self.assertEqual(json.loads(calls[0].data)["requestId"], "req")
            self.assertEqual(calls[1].data, calls[3].data)
            self.assertEqual(calls[0].data, calls[2].data)

    def test_rejects_bad_origin_and_backend_resource_path(self):
        for origin in ("http://learning.example.com", "https://learning.example.com/path",
                       "https://user@learning.example.com"):
            with self.assertRaises(ValueError):
                self.tool(origin=origin)
        with patch("integrations.unstuckery_mcp.build_opener") as factory:
            request = factory.return_value.open
            request.return_value = Response(b'{"quizId":"../other"}')
            with self.assertRaisesRegex(RuntimeError, "usable draft ID"):
                self.tool()("req", self.exercise, 5, "Try it.")
            self.assertEqual(request.call_count, 1)

    def test_publication_failure_does_not_leak_response(self):
        with patch("integrations.unstuckery_mcp.build_opener") as factory:
            factory.return_value.open.side_effect = [
                Response(b'{"quizId":"q"}'),
                HTTPError("https://learning.example.com", 409, "hidden", {}, io.BytesIO(b"private")),
            ]
            with self.assertRaisesRegex(RuntimeError, "Draft confirmed, publication not verified") as ctx:
                self.tool()("req", self.exercise, 5, "Try it.")
            self.assertNotIn("private", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
