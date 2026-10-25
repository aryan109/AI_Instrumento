"""Run the API on this machine for development: dev sign-in on, bound to 127.0.0.1 by default.
    uv run --project services/api python -m api.dev        (port 8100)
For the two-device test on your own network: KEYSUTRA_API_HOST=0.0.0.0 and
KEYSUTRA_API_ORIGINS=http://<this computer's IP>:3000 (see OWNER_TEST_GUIDE Session J)."""

import os

import uvicorn


def main() -> None:
    os.environ.setdefault("KEYSUTRA_DEV_AUTH", "1")
    uvicorn.run("api.main:app", host=os.environ.get("KEYSUTRA_API_HOST", "127.0.0.1"), port=int(os.environ.get("KEYSUTRA_API_PORT", "8100")))


if __name__ == "__main__":
    main()
