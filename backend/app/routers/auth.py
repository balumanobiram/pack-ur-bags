from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import (
    approved_user,
    clear_session_cookie,
    current_user,
    hash_password,
    set_session_cookie,
    verify_password,
)
from app.config import settings
from app.db import get_db
from app.models import User
from app.schemas import AuthResponse, LoginRequest, MessageResponse, ProfileUpdate, SignupRequest, UserResponse

router = APIRouter(prefix="/api/auth", tags=["auth"])


def account_message(user: User) -> str | None:
    if user.status == "pending":
        return "Your account is waiting for approval by the admin."
    if user.status == "denied":
        return "Your request was not approved."
    if user.status == "disabled":
        return "Your account is disabled. Contact the admin."
    return None


@router.post("/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def signup(payload: SignupRequest, response: Response, db: Session = Depends(get_db)) -> AuthResponse:
    existing = db.scalar(select(User).where(User.email == payload.email))
    if existing is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists")

    is_first_admin = payload.email.lower() == str(settings.admin_email).lower()
    user = User(
        name=payload.name,
        email=payload.email,
        password_hash=hash_password(payload.password),
        status="approved" if is_first_admin else "pending",
        is_admin=is_first_admin,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    set_session_cookie(response, user)
    return AuthResponse(user=UserResponse.model_validate(user), message=account_message(user))


@router.post("/login", response_model=AuthResponse)
def login(payload: LoginRequest, response: Response, db: Session = Depends(get_db)) -> AuthResponse:
    user = db.scalar(select(User).where(User.email == payload.email))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    set_session_cookie(response, user)
    return AuthResponse(user=UserResponse.model_validate(user), message=account_message(user))


@router.post("/logout", response_model=MessageResponse)
def logout(response: Response) -> MessageResponse:
    clear_session_cookie(response)
    return MessageResponse(message="Logged out")


@router.get("/me", response_model=UserResponse)
def get_me(user: User = Depends(current_user)) -> UserResponse:
    return UserResponse.model_validate(user)


@router.patch("/me", response_model=UserResponse)
def update_me(
    payload: ProfileUpdate,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> UserResponse:
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(user, field, value)
    db.commit()
    db.refresh(user)
    return UserResponse.model_validate(user)
