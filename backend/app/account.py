from datetime import timedelta
from fastapi import APIRouter,Depends,Request,Response
from pydantic import BaseModel,ConfigDict
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from .auth import actor,clear_cookie,now
from .db import database
from .errors import fail
from .models import Activity, Group, GroupInvite, Membership, Report, User
from .social import resolve, rotate, notice, clear_request_notices
from .social_policy import blocked

router=APIRouter()


class DeleteBody(BaseModel):
    model_config=ConfigDict(extra="forbid")
    confirm:str


@router.delete("/me",status_code=204)
async def delete_account(body:DeleteBody,request:Request,db:AsyncSession=Depends(database)):
    session,user=await actor(request,db,named=False)
    if session.auth_at<now()-timedelta(minutes=10):
        fail(403,"REAUTH_REQUIRED","Sign in again with Google before deleting your account.")
    if body.confirm!=(user.handle or "DELETE"):
        fail(422,"CONFIRMATION_MISMATCH")
    uid=user.id
    user.status="deleting"
    gs=(await db.scalars(select(Group).where(Group.owner_id==uid))).all()
    for g in gs:
        successors=(await db.scalars(select(Membership).where(Membership.group_id==g.id,Membership.user_id!=uid,
            Membership.state=="active").order_by(Membership.joined_at,Membership.id))).all()
        if not successors:
            await db.delete(g);continue
        g.owner_id=successors[0].user_id
        await rotate(db,g,g.owner_id)
        pending=(await db.scalars(select(Membership).where(Membership.group_id==g.id,Membership.state.in_(["invited","requested"])))).all()
        for m in pending:
            if m.invited_by==uid or await blocked(db,g.owner_id,m.user_id):
                await resolve(db,m,False)
            elif m.state=="requested":
                await clear_request_notices(db,m.id);await notice(db,g.owner_id,m.user_id,"circle",group_id=g.id,request_id=m.id)
    # Cancel invitations issued by the departed account; redact its own reports.
    for m in (await db.scalars(select(Membership).where(Membership.invited_by==uid,Membership.state=="invited"))).all():
        await resolve(db,m,False)
    await db.execute(delete(Report).where(Report.reporter_id==uid))
    await db.flush()
    await db.delete(user)
    await db.commit()
    response=Response(status_code=204)
    clear_cookie(response,request.app.state.config.cookie_name,request.app.state.config.secure)
    return response
