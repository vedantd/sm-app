from fastapi import HTTPException


def fail(status: int, code: str, message: str | None = None):
    raise HTTPException(status, detail={"code": code, "message": message or code.replace("_", " ").capitalize()})
