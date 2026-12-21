from fastapi import HTTPException


def fail(status: int, code: str, message: str | None = None, retry: int | None = None):
    raise HTTPException(status, detail={"code": code, "message": message or code.replace("_", " ").capitalize()},
                        headers={"Retry-After": str(retry)} if retry else None)
