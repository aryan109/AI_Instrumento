"""Teacher Studio (plan X6): teacher profiles, courses (a teacher's lessons, published with a share
link), classes that students join with a code, and a progress dashboard.

Permissions (tested as a matrix in tests/test_teach.py):
  - a course is edited only by its teacher; a published course is readable by anyone with its link
  - a class, its join code, its courses and its dashboard belong to its teacher only
  - a student sees their own classes and the courses assigned to them, never other students
  - a teacher sees a student's progress only while that student shares it with that class
    (consent per class, off until the student turns it on; turning it off hides it again)
  - deleting an account removes the teacher's courses and classes, and the student's
    memberships and progress
Marketplace and commissions are deferred (§8).
"""

from __future__ import annotations

import secrets
import time
import uuid

from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel, Field

from .db import Database, dumps, loads

SCHEMA = """
CREATE TABLE IF NOT EXISTS teacher_profiles (user_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, bio TEXT NOT NULL DEFAULT '', updated_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS courses (id TEXT PRIMARY KEY, teacher_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', lessons TEXT NOT NULL, share_token TEXT UNIQUE, updated_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS classes (id TEXT PRIMARY KEY, teacher_id TEXT NOT NULL, name TEXT NOT NULL, join_code TEXT UNIQUE NOT NULL, created_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS class_courses (class_id TEXT NOT NULL, course_id TEXT NOT NULL, PRIMARY KEY (class_id, course_id));
CREATE TABLE IF NOT EXISTS class_members (class_id TEXT NOT NULL, student_id TEXT NOT NULL, display_name TEXT NOT NULL, share_progress INTEGER NOT NULL DEFAULT 0, joined_at REAL NOT NULL, PRIMARY KEY (class_id, student_id));
CREATE TABLE IF NOT EXISTS progress (student_id TEXT NOT NULL, course_id TEXT NOT NULL, lesson_id TEXT NOT NULL, attempts INTEGER NOT NULL, tests_passed INTEGER NOT NULL, best_accuracy REAL, mastered INTEGER NOT NULL, minutes REAL NOT NULL, updated_at REAL NOT NULL, PRIMARY KEY (student_id, course_id, lesson_id));
"""

MAX_LESSONS = 40
MAX_COURSE_BYTES = 6 << 20  # lessons may embed their MIDI file


def migrate(db: Database) -> None:
    with db.tx() as c:
        for stmt in [s for s in SCHEMA.split(";") if s.strip()]:
            c.execute(stmt)


def purge_user(c, uid: str) -> None:
    """account deletion (X7): everything this person made or reported"""
    mine = [r["id"] for r in c.execute("SELECT id FROM classes WHERE teacher_id=?", (uid,)).fetchall()]
    for cid in mine:
        c.execute("DELETE FROM class_members WHERE class_id=?", (cid,))
        c.execute("DELETE FROM class_courses WHERE class_id=?", (cid,))
    c.execute("DELETE FROM classes WHERE teacher_id=?", (uid,))
    courses = [r["id"] for r in c.execute("SELECT id FROM courses WHERE teacher_id=?", (uid,)).fetchall()]
    for co in courses:
        c.execute("DELETE FROM class_courses WHERE course_id=?", (co,))
        c.execute("DELETE FROM progress WHERE course_id=?", (co,))
    c.execute("DELETE FROM courses WHERE teacher_id=?", (uid,))
    c.execute("DELETE FROM teacher_profiles WHERE user_id=?", (uid,))
    c.execute("DELETE FROM class_members WHERE student_id=?", (uid,))
    c.execute("DELETE FROM progress WHERE student_id=?", (uid,))


class Profile(BaseModel):
    displayName: str = Field(min_length=1, max_length=80)
    bio: str = Field(default="", max_length=1000)


class CourseBody(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)
    # lesson packages (timeline-schema LessonSchema), validated on the device that made them
    lessons: list[dict] = Field(default_factory=list, max_length=MAX_LESSONS)


class ClassBody(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class AssignBody(BaseModel):
    courseId: str = Field(min_length=1, max_length=40)


class JoinBody(BaseModel):
    code: str = Field(min_length=4, max_length=20)
    displayName: str = Field(min_length=1, max_length=80)
    shareProgress: bool = False


class SharingBody(BaseModel):
    shareProgress: bool


class ProgressItem(BaseModel):
    courseId: str = Field(min_length=1, max_length=40)
    lessonId: str = Field(min_length=1, max_length=80)
    attempts: int = Field(ge=0, le=100000)
    testsPassed: int = Field(ge=0, le=100000)
    bestAccuracy: float | None = Field(default=None, ge=0, le=1)
    mastered: bool = False
    minutes: float = Field(default=0, ge=0, le=100000)


class ProgressBody(BaseModel):
    items: list[ProgressItem] = Field(max_length=500)


def _lesson_summary(lessons: list[dict]) -> list[dict]:
    return [{"id": l.get("id"), "title": l.get("title"), "difficulty": l.get("difficulty")} for l in lessons]


def _new_code() -> str:
    alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no 0/O, 1/I/L
    return "".join(secrets.choice(alphabet) for _ in range(8))


def register(app: FastAPI, db: Database, user, limit) -> None:
    migrate(db)

    def own_course(c, cid: str, uid: str):
        r = c.execute("SELECT * FROM courses WHERE id=?", (cid,)).fetchone()
        if not r or r["teacher_id"] != uid:
            raise HTTPException(404, "no such course")
        return r

    def own_class(c, cid: str, uid: str):
        r = c.execute("SELECT * FROM classes WHERE id=?", (cid,)).fetchone()
        if not r or r["teacher_id"] != uid:
            raise HTTPException(404, "no such class")
        return r

    def course_out(r, full: bool) -> dict:
        lessons = loads(r["lessons"])
        out = {"id": r["id"], "title": r["title"], "description": r["description"], "published": r["share_token"] is not None, "shareToken": r["share_token"], "lessons": _lesson_summary(lessons), "updatedAt": r["updated_at"]}
        if full:
            out["lessonPackages"] = lessons
        return out

    # ---------------------------------------------------------- profile

    @app.get("/teacher/profile", dependencies=[Depends(limit("default"))])
    def get_profile(uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            r = c.execute("SELECT * FROM teacher_profiles WHERE user_id=?", (uid,)).fetchone()
        return {"displayName": r["display_name"], "bio": r["bio"]} if r else {"displayName": None, "bio": ""}

    @app.put("/teacher/profile", dependencies=[Depends(limit("default"))])
    def put_profile(body: Profile, uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            c.execute(
                "INSERT INTO teacher_profiles(user_id, display_name, bio, updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET display_name=excluded.display_name, bio=excluded.bio, updated_at=excluded.updated_at",
                (uid, body.displayName, body.bio, time.time()),
            )
        return {"displayName": body.displayName, "bio": body.bio}

    # ---------------------------------------------------------- courses

    def check_size(lessons: list[dict]) -> str:
        text = dumps(lessons)
        if len(text) > MAX_COURSE_BYTES:
            raise HTTPException(413, "this course is too large (embedded songs); use fewer lessons")
        if any(not isinstance(l.get("id"), str) or l.get("kind") != "keysutra-lesson" for l in lessons):
            raise HTTPException(422, "every lesson must be a KeySutra lesson package")
        return text

    @app.post("/courses", status_code=201, dependencies=[Depends(limit("default"))])
    def create_course(body: CourseBody, uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            if not c.execute("SELECT 1 FROM teacher_profiles WHERE user_id=?", (uid,)).fetchone():
                raise HTTPException(409, "set up your teacher profile first")
            cid = uuid.uuid4().hex[:12]
            c.execute("INSERT INTO courses(id, teacher_id, title, description, lessons, updated_at) VALUES(?,?,?,?,?,?)", (cid, uid, body.title, body.description, check_size(body.lessons), time.time()))
            return course_out(c.execute("SELECT * FROM courses WHERE id=?", (cid,)).fetchone(), False)

    @app.get("/courses", dependencies=[Depends(limit("default"))])
    def my_courses(uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            rows = c.execute("SELECT * FROM courses WHERE teacher_id=? ORDER BY updated_at DESC", (uid,)).fetchall()
        return {"courses": [course_out(r, False) for r in rows]}

    @app.put("/courses/{cid}", dependencies=[Depends(limit("default"))])
    def update_course(cid: str, body: CourseBody, uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            own_course(c, cid, uid)
            c.execute("UPDATE courses SET title=?, description=?, lessons=?, updated_at=? WHERE id=?", (body.title, body.description, check_size(body.lessons), time.time(), cid))
            return course_out(c.execute("SELECT * FROM courses WHERE id=?", (cid,)).fetchone(), False)

    @app.delete("/courses/{cid}", dependencies=[Depends(limit("default"))])
    def delete_course(cid: str, uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            own_course(c, cid, uid)
            c.execute("DELETE FROM class_courses WHERE course_id=?", (cid,))
            c.execute("DELETE FROM progress WHERE course_id=?", (cid,))
            c.execute("DELETE FROM courses WHERE id=?", (cid,))
        return {"ok": True}

    @app.post("/courses/{cid}/publish", dependencies=[Depends(limit("default"))])
    def publish(cid: str, uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            r = own_course(c, cid, uid)
            token = r["share_token"] or secrets.token_urlsafe(12)
            c.execute("UPDATE courses SET share_token=? WHERE id=?", (token, cid))
        return {"shareToken": token}

    @app.post("/courses/{cid}/unpublish", dependencies=[Depends(limit("default"))])
    def unpublish(cid: str, uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            own_course(c, cid, uid)
            c.execute("UPDATE courses SET share_token=NULL WHERE id=?", (cid,))
        return {"ok": True}

    @app.get("/shared/{token}", dependencies=[Depends(limit("default"))])
    def shared(token: str) -> dict:
        """a published course, for anyone with the link (no account needed)"""
        with db.tx() as c:
            r = c.execute("SELECT * FROM courses WHERE share_token=?", (token,)).fetchone()
            if not r:
                raise HTTPException(404, "this link is not shared (any more)")
            t = c.execute("SELECT display_name FROM teacher_profiles WHERE user_id=?", (r["teacher_id"],)).fetchone()
        out = course_out(r, True)
        out.pop("shareToken")
        return out | {"teacher": t["display_name"] if t else "A teacher"}

    # ---------------------------------------------------------- classes

    @app.post("/classes", status_code=201, dependencies=[Depends(limit("default"))])
    def create_class(body: ClassBody, uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            if not c.execute("SELECT 1 FROM teacher_profiles WHERE user_id=?", (uid,)).fetchone():
                raise HTTPException(409, "set up your teacher profile first")
            cid = uuid.uuid4().hex[:12]
            code = _new_code()
            c.execute("INSERT INTO classes(id, teacher_id, name, join_code, created_at) VALUES(?,?,?,?,?)", (cid, uid, body.name, code, time.time()))
        return {"id": cid, "name": body.name, "joinCode": code}

    @app.get("/classes", dependencies=[Depends(limit("default"))])
    def my_classes(uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            rows = c.execute("SELECT * FROM classes WHERE teacher_id=? ORDER BY created_at", (uid,)).fetchall()
            out = []
            for r in rows:
                n = c.execute("SELECT COUNT(*) n FROM class_members WHERE class_id=?", (r["id"],)).fetchone()["n"]
                courses = [x["course_id"] for x in c.execute("SELECT course_id FROM class_courses WHERE class_id=?", (r["id"],)).fetchall()]
                out.append({"id": r["id"], "name": r["name"], "joinCode": r["join_code"], "students": n, "courseIds": courses})
        return {"classes": out}

    @app.post("/classes/{cid}/courses", dependencies=[Depends(limit("default"))])
    def assign(cid: str, body: AssignBody, uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            own_class(c, cid, uid)
            own_course(c, body.courseId, uid)  # only your own courses
            c.execute("INSERT OR IGNORE INTO class_courses(class_id, course_id) VALUES(?,?)", (cid, body.courseId))
        return {"ok": True}

    @app.delete("/classes/{cid}/students/{sid}", dependencies=[Depends(limit("default"))])
    def remove_student(cid: str, sid: str, uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            own_class(c, cid, uid)
            c.execute("DELETE FROM class_members WHERE class_id=? AND student_id=?", (cid, sid))
        return {"ok": True}

    @app.get("/classes/{cid}/dashboard", dependencies=[Depends(limit("default"))])
    def dashboard(cid: str, uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            cls = own_class(c, cid, uid)
            courses = [c.execute("SELECT * FROM courses WHERE id=?", (x["course_id"],)).fetchone() for x in c.execute("SELECT course_id FROM class_courses WHERE class_id=?", (cid,)).fetchall()]
            lessons = [{"courseId": co["id"], "course": co["title"], **l} for co in courses if co for l in _lesson_summary(loads(co["lessons"]))]
            students = []
            for m in c.execute("SELECT * FROM class_members WHERE class_id=? ORDER BY display_name", (cid,)).fetchall():
                row = {"id": m["student_id"], "name": m["display_name"], "sharing": bool(m["share_progress"])}
                if m["share_progress"]:
                    prog = {}
                    for p in c.execute(
                        f"SELECT * FROM progress WHERE student_id=? AND course_id IN ({','.join('?' * len(courses)) or 'NULL'})",
                        [m["student_id"], *[co["id"] for co in courses if co]],
                    ).fetchall():
                        prog[f"{p['course_id']}/{p['lesson_id']}"] = {"attempts": p["attempts"], "testsPassed": p["tests_passed"], "bestAccuracy": p["best_accuracy"], "mastered": bool(p["mastered"]), "minutes": p["minutes"], "updatedAt": p["updated_at"]}
                    row["progress"] = prog
                students.append(row)
        return {"class": {"id": cls["id"], "name": cls["name"]}, "lessons": lessons, "students": students}

    # ---------------------------------------------------------- the student side

    @app.post("/classes/join", dependencies=[Depends(limit("auth"))])
    def join(body: JoinBody, uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            r = c.execute("SELECT * FROM classes WHERE join_code=?", (body.code.strip().upper(),)).fetchone()
            if not r:
                raise HTTPException(404, "no class with that code")
            if r["teacher_id"] == uid:
                raise HTTPException(409, "this is your own class")
            c.execute(
                "INSERT INTO class_members(class_id, student_id, display_name, share_progress, joined_at) VALUES(?,?,?,?,?) ON CONFLICT(class_id, student_id) DO UPDATE SET display_name=excluded.display_name, share_progress=excluded.share_progress",
                (r["id"], uid, body.displayName, int(body.shareProgress), time.time()),
            )
        return {"classId": r["id"], "name": r["name"]}

    @app.get("/me/classes", dependencies=[Depends(limit("default"))])
    def student_classes(uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            out = []
            for m in c.execute("SELECT * FROM class_members WHERE student_id=?", (uid,)).fetchall():
                cls = c.execute("SELECT * FROM classes WHERE id=?", (m["class_id"],)).fetchone()
                t = c.execute("SELECT display_name FROM teacher_profiles WHERE user_id=?", (cls["teacher_id"],)).fetchone()
                courses = [course_out(co, True) for x in c.execute("SELECT course_id FROM class_courses WHERE class_id=?", (cls["id"],)).fetchall() if (co := c.execute("SELECT * FROM courses WHERE id=?", (x["course_id"],)).fetchone())]
                for co in courses:
                    co.pop("shareToken")
                out.append({"id": cls["id"], "name": cls["name"], "teacher": t["display_name"] if t else "", "shareProgress": bool(m["share_progress"]), "courses": courses})
        return {"classes": out}

    @app.put("/me/classes/{cid}/sharing", dependencies=[Depends(limit("default"))])
    def set_sharing(cid: str, body: SharingBody, uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            n = c.execute("UPDATE class_members SET share_progress=? WHERE class_id=? AND student_id=?", (int(body.shareProgress), cid, uid)).rowcount
        if not n:
            raise HTTPException(404, "you are not in that class")
        return {"shareProgress": body.shareProgress}

    @app.delete("/me/classes/{cid}", dependencies=[Depends(limit("default"))])
    def leave(cid: str, uid: str = Depends(user)) -> dict:
        with db.tx() as c:
            c.execute("DELETE FROM class_members WHERE class_id=? AND student_id=?", (cid, uid))
        return {"ok": True}

    @app.post("/me/progress", dependencies=[Depends(limit("sync"))])
    def report(body: ProgressBody, uid: str = Depends(user)) -> dict:
        """a student's own summary per lesson; only for courses assigned to a class they are in"""
        with db.tx() as c:
            allowed = {
                r["course_id"]
                for r in c.execute("SELECT cc.course_id FROM class_courses cc JOIN class_members m ON m.class_id = cc.class_id WHERE m.student_id=?", (uid,)).fetchall()
            }
            kept = 0
            for it in body.items:
                if it.courseId not in allowed:
                    continue
                c.execute(
                    "INSERT INTO progress(student_id, course_id, lesson_id, attempts, tests_passed, best_accuracy, mastered, minutes, updated_at) VALUES(?,?,?,?,?,?,?,?,?) "
                    "ON CONFLICT(student_id, course_id, lesson_id) DO UPDATE SET attempts=excluded.attempts, tests_passed=excluded.tests_passed, best_accuracy=excluded.best_accuracy, mastered=excluded.mastered, minutes=excluded.minutes, updated_at=excluded.updated_at",
                    (uid, it.courseId, it.lessonId, it.attempts, it.testsPassed, it.bestAccuracy, int(it.mastered), it.minutes, time.time()),
                )
                kept += 1
        return {"kept": kept, "ignored": len(body.items) - kept}
