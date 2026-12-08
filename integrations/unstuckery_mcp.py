"""Register one exercise-writing tool on a private, authenticated MCP host."""

import json
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import (
    HTTPRedirectHandler, ProxyHandler, Request, build_opener,
)


class _NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def register_unstuckery_tools(mcp, *, origin, planner_token, authorize):
    """authorize() must positively verify the current caller's exercise-write grant."""
    url = urlsplit(origin)
    if (url.scheme != "https" or not url.hostname or url.username is not None
            or url.password is not None or url.path not in ("", "/")
            or url.query or url.fragment or any(c.isspace() for c in origin)):
        raise ValueError("Set an exact HTTPS Unstuckery origin.")
    if (not planner_token or not isinstance(planner_token, str)
            or not re.fullmatch(r"[A-Za-z0-9._~-]{20,512}", planner_token)):
        raise ValueError("Set the dedicated Unstuckery planner credential.")
    if not callable(authorize):
        raise ValueError("An explicit per-request authorization check is required.")
    base = f"https://{url.netloc}"
    opener = build_opener(ProxyHandler({}), _NoRedirects())

    def post(path, value):
        data = json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8")
        if len(data) > 128_000:
            raise ValueError("Exercise data is too large.")
        req = Request(base + path, data=data, headers={
            "Authorization": "Bearer " + planner_token,
            "Content-Type": "application/json",
            "Accept": "application/json",
        }, method="POST")
        try:
            with opener.open(req, timeout=12) as response:
                raw = response.read(1_000_001)
            if len(raw) > 1_000_000:
                raise ValueError("Oversized response.")
            result = json.loads(raw)
            if not isinstance(result, dict):
                raise ValueError("Unexpected response.")
            return result
        except HTTPError as exc:
            code = exc.code
            exc.close()
            if code in (401, 403):
                raise RuntimeError("Unstuckery planner access was denied.") from None
            if code in (400, 409, 422):
                raise RuntimeError(f"Unstuckery rejected the request ({code}). Check the exercise, date, revision, and daily limit.") from None
            raise RuntimeError(f"Unstuckery returned HTTP {code}; if retrying, use exactly the same request.") from None
        except (URLError, OSError, ValueError):
            raise RuntimeError("Unstuckery did not return a usable result. Retry only with exactly the same request.") from None

    @mcp.tool()
    def add_unstuckery_exercise(request_id: str, exercise: dict, planned_minutes: int,
                                instructions: str) -> dict:
        """Add a dated mastery exercise when the parent asks. Reuse the exact request ID and inputs on retry.
        Exercise needs title, subject, planDate (YYYY-MM-DD), concepts, and complete rubric questions.
        This creates a dated practice task, not a reusable optional activity or a school submission.
        """
        if authorize() is not True:
            raise PermissionError("Unstuckery exercise permission is required.")
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", request_id):
            raise ValueError("Use a stable request ID of 1–80 letters, numbers, underscores, or hyphens.")
        if type(planned_minutes) is not int or not 1 <= planned_minutes <= 90:
            raise ValueError("Planned minutes must be a whole number between 1 and 90.")
        instructions = instructions.strip()
        if not instructions or len(instructions) > 4000:
            raise ValueError("Provide student-facing instructions of at most 4,000 characters.")
        allowed = {"title", "subject", "planDate", "reviewMode", "sequential", "sourceMaterial",
                   "concepts", "questions", "sharedBackground"}
        if not isinstance(exercise, dict) or set(exercise) - allowed:
            raise ValueError("Provide exercise fields only.")
        if not all(exercise.get(key) for key in ("title", "subject", "planDate", "concepts", "questions")):
            raise ValueError("Supply title, subject, planDate, concepts, and questions.")
        if exercise.get("reviewMode", "mastery") != "mastery":
            raise ValueError("Only mastery exercises are supported.")
        draft = post("/api/planner/practice/drafts", {
            **exercise, "reviewMode": "mastery", "requestId": request_id,
        })
        quiz_id = draft.get("quizId")
        if not isinstance(quiz_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", quiz_id):
            raise RuntimeError("Unstuckery did not return a usable draft ID. Retry with the same request ID.")
        try:
            published = post(f"/api/planner/practice/quizzes/{quiz_id}/publish", {
                "expectedRevision": 1, "plannedMinutes": planned_minutes, "instructions": instructions,
            })
        except RuntimeError as exc:
            # Do not disclose backend responses, student data, or credential details.
            raise RuntimeError(f"Draft confirmed, publication not verified. {exc}") from None
        task_id = published.get("taskId")
        if published.get("published") is not True or not isinstance(task_id, str) or not task_id:
            raise RuntimeError("Draft confirmed, publication not verified. Retry with the same request ID.")
        return {"quizId": quiz_id, "taskId": task_id, "published": True,
                "planDate": exercise["planDate"]}

    return add_unstuckery_exercise
