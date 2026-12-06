from datetime import datetime, timezone
from typing import Literal
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import admin_user
from app.db import get_db
from app.models import User
from app.schemas import UserResponse

router = APIRouter(prefix="/api/admin", tags=["admin"])
UserStatus = Literal["pending", "approved", "denied", "disabled"]


@router.get("/pending-count")
def pending_count(
    _: User = Depends(admin_user),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    count = db.scalar(select(func.count()).select_from(User).where(User.status == "pending"))
    return {"count": int(count or 0)}


@router.get("/users", response_model=list[UserResponse])
def list_users(
    status_filter: UserStatus = Query(alias="status"),
    _: User = Depends(admin_user),
    db: Session = Depends(get_db),
) -> list[User]:
    return list(
        db.scalars(
            select(User).where(User.status == status_filter).order_by(User.created_at.desc())
        ).all()
    )


def find_user(user_id: uuid.UUID, db: Session) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return user


@router.post("/users/{user_id}/approve", response_model=UserResponse)
def approve_user(
    user_id: uuid.UUID,
    actor: User = Depends(admin_user),
    db: Session = Depends(get_db),
) -> User:
    user = find_user(user_id, db)
    user.status = "approved"
    user.approved_by = actor.id
    user.approved_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)
    return user


@router.post("/users/{user_id}/deny", response_model=UserResponse)
def deny_user(
    user_id: uuid.UUID,
    _: User = Depends(admin_user),
    db: Session = Depends(get_db),
) -> User:
    user = find_user(user_id, db)
    user.status = "denied"
    user.approved_by = None
    user.approved_at = None
    db.commit()
    db.refresh(user)
    return user


@router.post("/users/{user_id}/disable", response_model=UserResponse)
def disable_user(
    user_id: uuid.UUID,
    actor: User = Depends(admin_user),
    db: Session = Depends(get_db),
) -> User:
    if user_id == actor.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot disable your own account")
    user = find_user(user_id, db)
    user.status = "disabled"
    db.commit()
    db.refresh(user)
    return user


@router.post("/users/{user_id}/enable", response_model=UserResponse)
def enable_user(
    user_id: uuid.UUID,
    _: User = Depends(admin_user),
    db: Session = Depends(get_db),
) -> User:
    user = find_user(user_id, db)
    user.status = "approved"
    db.commit()
    db.refresh(user)
    return user


@router.post("/users/{user_id}/make-admin", response_model=UserResponse)
def make_admin(
    user_id: uuid.UUID,
    _: User = Depends(admin_user),
    db: Session = Depends(get_db),
) -> User:
    user = find_user(user_id, db)
    user.is_admin = True
    db.commit()
    db.refresh(user)
    return user


@router.post("/users/{user_id}/remove-admin", response_model=UserResponse)
def remove_admin(
    user_id: uuid.UUID,
    actor: User = Depends(admin_user),
    db: Session = Depends(get_db),
) -> User:
    if user_id == actor.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot remove your own admin role")
    user = find_user(user_id, db)
    user.is_admin = False
    db.commit()
    db.refresh(user)
    return user
