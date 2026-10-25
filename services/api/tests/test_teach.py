"""Teacher Studio (plan X6): courses, share links, classes, consent-gated progress, and the
permission matrix (a student never sees another student's data; a teacher sees only their own
classes, and a student's progress only while the student shares it)."""

import pytest
from fastapi.testclient import TestClient

from api.db import Database
from api.main import State, create_app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("KEYSUTRA_DEV_AUTH", "1")
    st = State(db=Database(tmp_path / "t.db"), secret=b"test-secret", object_root=tmp_path / "objects")
    return TestClient(create_app(st))


def login(client, email):
    r = client.post("/auth/dev-login", json={"email": email})
    return {"Authorization": f"Bearer {r.json()['token']}"}


def lesson(i: int) -> dict:
    return {"kind": "keysutra-lesson", "version": 1, "id": f"lesson-{i}", "title": f"Lesson {i}", "difficulty": "beginner", "source": {"kind": "example", "name": "jan gan man_piano_lead.mid"}}


def setup(client):
    t = login(client, "teacher@example.com")
    assert client.post("/courses", json={"title": "x"}, headers=t).status_code == 409  # profile first
    client.put("/teacher/profile", json={"displayName": "Ms Rao", "bio": "Piano"}, headers=t)
    course = client.post("/courses", json={"title": "Anthem in 3 steps", "lessons": [lesson(1), lesson(2)]}, headers=t).json()
    cls = client.post("/classes", json={"name": "Tuesday group"}, headers=t).json()
    assert client.post(f"/classes/{cls['id']}/courses", json={"courseId": course["id"]}, headers=t).json() == {"ok": True}
    return t, course, cls


def test_courses_and_share_links(client):
    t, course, _ = setup(client)
    assert course["lessons"] == [{"id": "lesson-1", "title": "Lesson 1", "difficulty": "beginner"}, {"id": "lesson-2", "title": "Lesson 2", "difficulty": "beginner"}]
    assert not course["published"]
    token = client.post(f"/courses/{course['id']}/publish", headers=t).json()["shareToken"]
    shared = client.get(f"/shared/{token}").json()  # no account needed
    assert shared["teacher"] == "Ms Rao" and shared["lessonPackages"][0]["id"] == "lesson-1" and "shareToken" not in shared
    client.post(f"/courses/{course['id']}/unpublish", headers=t)
    assert client.get(f"/shared/{token}").status_code == 404
    # not a lesson package → refused
    assert client.put(f"/courses/{course['id']}", json={"title": "x", "lessons": [{"id": "a"}]}, headers=t).status_code == 422


def test_join_consent_progress_and_dashboard(client):
    t, course, cls = setup(client)
    s1 = login(client, "asha@example.com")
    s2 = login(client, "ben@example.com")
    assert client.post("/classes/join", json={"code": "WRONG123", "displayName": "Asha"}, headers=s1).status_code == 404
    client.post("/classes/join", json={"code": cls["joinCode"].lower(), "displayName": "Asha", "shareProgress": True}, headers=s1)
    client.post("/classes/join", json={"code": cls["joinCode"], "displayName": "Ben"}, headers=s2)  # not sharing (the default)
    mine = client.get("/me/classes", headers=s1).json()["classes"]
    assert mine[0]["name"] == "Tuesday group" and mine[0]["teacher"] == "Ms Rao" and mine[0]["courses"][0]["lessonPackages"][1]["id"] == "lesson-2"
    item = {"courseId": course["id"], "lessonId": "lesson-1", "attempts": 5, "testsPassed": 2, "bestAccuracy": 0.92, "mastered": True, "minutes": 12}
    assert client.post("/me/progress", json={"items": [item, {**item, "courseId": "not-mine"}]}, headers=s1).json() == {"kept": 1, "ignored": 1}
    client.post("/me/progress", json={"items": [{**item, "attempts": 3, "mastered": False}]}, headers=s2)
    d = client.get(f"/classes/{cls['id']}/dashboard", headers=t).json()
    assert [l["id"] for l in d["lessons"]] == ["lesson-1", "lesson-2"]
    by = {s["name"]: s for s in d["students"]}
    assert by["Asha"]["sharing"] and by["Asha"]["progress"][f"{course['id']}/lesson-1"]["mastered"] is True
    assert not by["Ben"]["sharing"] and "progress" not in by["Ben"]  # no consent, no data
    # Asha stops sharing: hidden again; starts again: back
    client.put(f"/me/classes/{cls['id']}/sharing", json={"shareProgress": False}, headers=s1)
    assert "progress" not in {s["name"]: s for s in client.get(f"/classes/{cls['id']}/dashboard", headers=t).json()["students"]}["Asha"]
    client.put(f"/me/classes/{cls['id']}/sharing", json={"shareProgress": True}, headers=s1)
    # leaving the class
    client.delete(f"/me/classes/{cls['id']}", headers=s2)
    assert [s["name"] for s in client.get(f"/classes/{cls['id']}/dashboard", headers=t).json()["students"]] == ["Asha"]


def test_permission_matrix(client):
    t, course, cls = setup(client)
    other_t = login(client, "other-teacher@example.com")
    client.put("/teacher/profile", json={"displayName": "Mr Iyer"}, headers=other_t)
    other_course = client.post("/courses", json={"title": "Mine", "lessons": [lesson(9)]}, headers=other_t).json()
    s1 = login(client, "asha@example.com")
    s2 = login(client, "ben@example.com")
    client.post("/classes/join", json={"code": cls["joinCode"], "displayName": "Asha", "shareProgress": True}, headers=s1)
    cid, co = cls["id"], course["id"]

    # (who, method, path, body) → expected status
    denied = [
        (other_t, "get", f"/classes/{cid}/dashboard", None),
        (other_t, "post", f"/classes/{cid}/courses", {"courseId": other_course["id"]}),
        (other_t, "put", f"/courses/{co}", {"title": "taken over", "lessons": []}),
        (other_t, "delete", f"/courses/{co}", None),
        (other_t, "post", f"/courses/{co}/publish", None),
        (other_t, "delete", f"/classes/{cid}/students/x", None),
        (s1, "get", f"/classes/{cid}/dashboard", None),  # a student is not the teacher
        (s1, "put", f"/courses/{co}", {"title": "x", "lessons": []}),
        (s2, "get", f"/classes/{cid}/dashboard", None),
        (s2, "put", f"/me/classes/{cid}/sharing", {"shareProgress": True}),  # not in the class
        (t, "post", f"/classes/{cid}/courses", {"courseId": other_course["id"]}),  # someone else's course
    ]
    for who, method, path, body in denied:
        r = getattr(client, method)(path, headers=who, **({"json": body} if body is not None else {}))
        assert r.status_code == 404, (path, r.status_code)
    assert client.post("/classes/join", json={"code": cls["joinCode"], "displayName": "Me"}, headers=t).status_code == 409
    for path in ("/courses", "/classes", "/me/classes", "/teacher/profile", f"/classes/{cid}/dashboard"):
        assert client.get(path).status_code == 401  # signed out
    # lists only show your own
    assert [c["title"] for c in client.get("/courses", headers=other_t).json()["courses"]] == ["Mine"]
    assert client.get("/classes", headers=other_t).json()["classes"] == []
    assert client.get("/me/classes", headers=s2).json()["classes"] == []  # Ben is in no class: sees nothing of Asha's
    # a student cannot report progress for a course they are not assigned
    assert client.post("/me/progress", json={"items": [{"courseId": other_course["id"], "lessonId": "lesson-9", "attempts": 1, "testsPassed": 0}]}, headers=s1).json()["kept"] == 0


def test_account_deletion_removes_teaching_and_learning_data(client):
    t, course, cls = setup(client)
    s1 = login(client, "asha@example.com")
    client.post("/classes/join", json={"code": cls["joinCode"], "displayName": "Asha", "shareProgress": True}, headers=s1)
    client.post("/me/progress", json={"items": [{"courseId": course["id"], "lessonId": "lesson-1", "attempts": 1, "testsPassed": 1}]}, headers=s1)
    assert client.delete("/me", headers=s1).status_code == 200
    assert client.get(f"/classes/{cls['id']}/dashboard", headers=t).json()["students"] == []
    token = client.post(f"/courses/{course['id']}/publish", headers=t).json()["shareToken"]
    assert client.delete("/me", headers=t).status_code == 200
    assert client.get(f"/shared/{token}").status_code == 404
    st = client.app.state.keysutra
    with st.db.tx() as c:
        for table in ("teacher_profiles", "courses", "classes", "class_courses", "class_members", "progress"):
            assert c.execute(f"SELECT COUNT(*) n FROM {table}").fetchone()["n"] == 0, table
