import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import delete, exists, select
from sqlalchemy.orm import Session, selectinload

from app.auth import approved_user
from app.db import get_db
from app.models import Expense, Member, Trip, User
from app.schemas import (
    ArchiveRequest,
    MemberCreate,
    MemberResponse,
    MemberUpdate,
    TripCreate,
    TripResponse,
    TripUpdate,
    UserOption,
)

router = APIRouter(prefix="/api", tags=["trips"])

# Member colours, handed out in turn.
MEMBER_COLORS = [
    "#ff7a30", "#0ea5e9", "#8b5cf6", "#10b981", "#f43f5e",
    "#f59e0b", "#14b8a6", "#6366f1", "#ec4899", "#84cc16",
]


# ---------- access helpers: use get_trip_for_user in EVERY /api/trips/{id}/... route ----------

def get_trip_for_user(trip_id: uuid.UUID, user: User, db: Session) -> Trip:
    """The trip, if the user is an active member of it or an admin. Otherwise 404, as if it did not exist."""
    trip = db.get(Trip, trip_id)
    if trip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trip not found")
    if user.is_admin or any(m.user_id == user.id and m.active for m in trip.members):
        return trip
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trip not found")


def can_manage(trip: Trip, user: User) -> bool:
    return user.is_admin or trip.created_by == user.id


def require_manager(trip: Trip, user: User) -> None:
    if not can_manage(trip, user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the trip's creator or an admin can do this",
        )


def member_response(member: Member) -> MemberResponse:
    return MemberResponse(
        id=member.id,
        user_id=member.user_id,
        name=member.name,
        color=member.color,
        upi_id=member.upi_id,
        active=member.active,
        is_guest=member.user_id is None,
    )


def trip_response(trip: Trip, user: User) -> TripResponse:
    return TripResponse(
        id=trip.id,
        name=trip.name,
        destination=trip.destination,
        start_date=trip.start_date,
        end_date=trip.end_date,
        base_currency=trip.base_currency,
        budget=trip.budget,
        archived=trip.archived,
        fx_rates=trip.fx_rates or {},
        created_by=trip.created_by,
        created_at=trip.created_at,
        members=[member_response(m) for m in trip.members],
        can_manage=can_manage(trip, user),
    )


def approved_user_or_400(user_id: uuid.UUID, db: Session) -> User:
    user = db.get(User, user_id)
    if user is None or user.status != "approved":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only approved users can be added to a trip",
        )
    return user


def next_color(trip: Trip) -> str:
    return MEMBER_COLORS[len(trip.members) % len(MEMBER_COLORS)]


def add_user_member(trip: Trip, user: User) -> Member:
    member = Member(user_id=user.id, name=user.name, upi_id=user.upi_id, color=next_color(trip))
    trip.members.append(member)
    return member


def check_name_free(trip: Trip, name: str, except_id: uuid.UUID | None = None) -> None:
    if any(m.active and m.id != except_id and m.name.lower() == name.lower() for m in trip.members):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Someone with this name is already on the trip",
        )


# ---------- users (for the member picker) ----------

@router.get("/users/approved", response_model=list[UserOption])
def list_approved_users(
    _: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> list[User]:
    return list(db.scalars(select(User).where(User.status == "approved").order_by(User.name)).all())


# ---------- trips ----------

@router.get("/trips", response_model=list[TripResponse])
def list_trips(
    all: bool = False,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> list[TripResponse]:
    """Trips I am an active member of, newest first. Admins can pass ?all=true for every trip."""
    query = select(Trip).options(selectinload(Trip.members)).order_by(Trip.created_at.desc())
    if not (all and user.is_admin):
        query = query.where(
            Trip.id.in_(select(Member.trip_id).where(Member.user_id == user.id, Member.active.is_(True)))
        )
    return [trip_response(trip, user) for trip in db.scalars(query).all()]


@router.post("/trips", response_model=TripResponse, status_code=status.HTTP_201_CREATED)
def create_trip(
    payload: TripCreate,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> TripResponse:
    trip = Trip(**payload.model_dump(exclude={"member_user_ids", "guest_names"}), created_by=user.id)
    add_user_member(trip, user)
    for user_id in dict.fromkeys(payload.member_user_ids):
        if user_id != user.id:
            add_user_member(trip, approved_user_or_400(user_id, db))
    for guest_name in payload.guest_names:
        check_name_free(trip, guest_name)
        trip.members.append(Member(name=guest_name, color=next_color(trip)))
    db.add(trip)
    db.commit()
    db.refresh(trip)
    return trip_response(trip, user)


@router.get("/trips/{trip_id}", response_model=TripResponse)
def get_trip(
    trip_id: uuid.UUID,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> TripResponse:
    return trip_response(get_trip_for_user(trip_id, user, db), user)


@router.patch("/trips/{trip_id}", response_model=TripResponse)
def update_trip(
    trip_id: uuid.UUID,
    payload: TripUpdate,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> TripResponse:
    trip = get_trip_for_user(trip_id, user, db)
    require_manager(trip, user)
    changes = payload.model_dump(exclude_unset=True)
    if "base_currency" in changes and changes["base_currency"] != trip.base_currency:
        has_expenses = db.scalar(
            select(exists().where(Expense.trip_id == trip.id, Expense.deleted.is_(False)))
        )
        if has_expenses:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The base currency cannot change after expenses are added",
            )
    if "fx_rates" in changes:
        new_base = changes.get("base_currency", trip.base_currency)
        if new_base in changes["fx_rates"]:
            raise HTTPException(status_code=422, detail=f"No fixed rate is needed for {new_base}, the trip's own currency")
    for field, value in changes.items():
        setattr(trip, field, value)
    if trip.start_date and trip.end_date and trip.end_date < trip.start_date:
        db.rollback()
        raise HTTPException(status_code=422, detail="End date cannot be before start date")
    db.commit()
    db.refresh(trip)
    return trip_response(trip, user)


@router.post("/trips/{trip_id}/archive", response_model=TripResponse)
def archive_trip(
    trip_id: uuid.UUID,
    payload: ArchiveRequest | None = None,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> TripResponse:
    """Archive a trip; send {"archived": false} to bring it back."""
    trip = get_trip_for_user(trip_id, user, db)
    require_manager(trip, user)
    trip.archived = payload.archived if payload is not None else True
    db.commit()
    db.refresh(trip)
    return trip_response(trip, user)


@router.delete("/trips/{trip_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_trip(
    trip_id: uuid.UUID,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> Response:
    trip = get_trip_for_user(trip_id, user, db)
    require_manager(trip, user)
    # One statement: the database cascades to members, expenses, plan items and the rest.
    db.execute(delete(Trip).where(Trip.id == trip.id))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- members (never deleted: deactivate instead, so history stays intact) ----------

@router.get("/trips/{trip_id}/members", response_model=list[MemberResponse])
def list_members(
    trip_id: uuid.UUID,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> list[MemberResponse]:
    return [member_response(m) for m in get_trip_for_user(trip_id, user, db).members]


@router.post("/trips/{trip_id}/members", response_model=MemberResponse, status_code=status.HTTP_201_CREATED)
def add_member(
    trip_id: uuid.UUID,
    payload: MemberCreate,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> MemberResponse:
    trip = get_trip_for_user(trip_id, user, db)
    require_manager(trip, user)
    if payload.user_id is not None:
        new_user = approved_user_or_400(payload.user_id, db)
        existing = next((m for m in trip.members if m.user_id == new_user.id), None)
        if existing is not None and existing.active:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This person is already on the trip")
        if existing is not None:
            existing.active = True  # coming back: keep their history
            member = existing
        else:
            member = add_user_member(trip, new_user)
    else:
        guest_name = payload.guest_name or ""
        check_name_free(trip, guest_name)
        member = Member(name=guest_name, color=next_color(trip))
        trip.members.append(member)
    db.commit()
    db.refresh(member)
    return member_response(member)


@router.patch("/trips/{trip_id}/members/{member_id}", response_model=MemberResponse)
def update_member(
    trip_id: uuid.UUID,
    member_id: uuid.UUID,
    payload: MemberUpdate,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> MemberResponse:
    """Rename, set UPI ID, deactivate/reactivate, or link a guest to a user (creator or admin)."""
    trip = get_trip_for_user(trip_id, user, db)
    require_manager(trip, user)
    member = next((m for m in trip.members if m.id == member_id), None)
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")
    changes = payload.model_dump(exclude_unset=True)

    if "user_id" in changes:
        if member.user_id is not None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only a guest can be linked to a user")
        linked = approved_user_or_400(changes["user_id"], db)
        if any(m.user_id == linked.id for m in trip.members):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This person is already on the trip")
        member.user_id = linked.id
        if member.upi_id is None:
            member.upi_id = linked.upi_id
    if "name" in changes:
        check_name_free(trip, changes["name"], except_id=member.id)
        member.name = changes["name"]
    if "upi_id" in changes:
        member.upi_id = changes["upi_id"]
    if "active" in changes:
        if not changes["active"] and member.user_id == trip.created_by:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="The trip's creator cannot be deactivated",
            )
        if changes["active"]:
            check_name_free(trip, member.name, except_id=member.id)
        member.active = changes["active"]
    db.commit()
    db.refresh(member)
    return member_response(member)
