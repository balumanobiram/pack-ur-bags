import uuid
from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import approved_user
from app.db import get_db
from app.models import PlanItem, Trip, User
from app.routers.trips import can_manage, get_trip_for_user
from app.schemas import PlanDetails, PlanItemIn, PlanItemOut, PlanOrderIn

router = APIRouter(prefix="/api", tags=["plan"])


def _created(item: PlanItem) -> datetime:
    """created_at without its timezone (all are UTC; SQLite drops the zone on reload)."""
    return item.created_at.replace(tzinfo=None)


def sort_key(item: PlanItem) -> tuple:
    """Day (undated last), then the saved order, then time (untimed last)."""
    return (
        item.day is None,
        item.day or date.max,
        item.sort_order,
        item.start_time is None,
        item.start_time or "",
        _created(item),
    )


def can_edit(item: PlanItem, trip: Trip, user: User) -> bool:
    return item.added_by == user.id or can_manage(trip, user)


def item_out(item: PlanItem, trip: Trip, user: User) -> PlanItemOut:
    return PlanItemOut(
        id=item.id,
        type=item.type,
        title=item.title,
        day=item.day,
        start_time=item.start_time,
        end_time=item.end_time,
        from_place=item.from_place,
        to_place=item.to_place,
        details=PlanDetails.model_validate(item.details or {}),
        notes=item.notes,
        sort_order=item.sort_order,
        added_by=item.added_by,
        can_edit=can_edit(item, trip, user),
    )


def day_items(trip: Trip, day: date | None, db: Session) -> list[PlanItem]:
    condition = PlanItem.day.is_(None) if day is None else PlanItem.day == day
    return list(db.scalars(select(PlanItem).where(PlanItem.trip_id == trip.id, condition)).all())


def renumber_by_time(items: list[PlanItem]) -> None:
    """Put one day's items in time order (untimed ones keep their place after timed ones)."""
    ordered = sorted(
        items,
        key=lambda i: (i.start_time is None, i.start_time or "", i.sort_order, _created(i)),
    )
    for index, item in enumerate(ordered):
        item.sort_order = index


def check_members(trip: Trip, payload: PlanItemIn) -> None:
    member_ids = {m.id for m in trip.members}
    used = set(payload.details.travellers or [])
    for room in payload.details.rooms or []:
        used |= set(room.member_ids)
    if not used <= member_ids:
        raise HTTPException(status_code=422, detail="Travellers and room guests must be members of this trip")


def apply(item: PlanItem, payload: PlanItemIn) -> None:
    item.type = payload.type
    item.title = payload.title
    item.day = payload.day
    item.start_time = payload.start_time
    item.end_time = payload.end_time
    item.from_place = payload.from_place
    item.to_place = payload.to_place
    item.details = payload.details.model_dump(mode="json", exclude_none=True)
    item.notes = payload.notes


def find_item(trip: Trip, item_id: uuid.UUID, db: Session) -> PlanItem:
    item = db.get(PlanItem, item_id)
    if item is None or item.trip_id != trip.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plan item not found")
    return item


def require_editor(item: PlanItem, trip: Trip, user: User) -> None:
    if not can_edit(item, trip, user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the person who added this, the trip's creator or an admin can change it",
        )


@router.get("/trips/{trip_id}/plan", response_model=list[PlanItemOut])
def list_plan(
    trip_id: uuid.UUID,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> list[PlanItemOut]:
    trip = get_trip_for_user(trip_id, user, db)
    items = db.scalars(select(PlanItem).where(PlanItem.trip_id == trip.id)).all()
    return [item_out(i, trip, user) for i in sorted(items, key=sort_key)]


@router.post("/trips/{trip_id}/plan", response_model=PlanItemOut, status_code=status.HTTP_201_CREATED)
def create_plan_item(
    trip_id: uuid.UUID,
    payload: PlanItemIn,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> PlanItemOut:
    """Any member can add to the plan. The new item slots into its day by time."""
    trip = get_trip_for_user(trip_id, user, db)
    check_members(trip, payload)
    item = PlanItem(trip_id=trip.id, added_by=user.id, sort_order=0)
    apply(item, payload)
    db.add(item)
    db.flush()
    renumber_by_time(day_items(trip, item.day, db))
    db.commit()
    db.refresh(item)
    return item_out(item, trip, user)


@router.put("/trips/{trip_id}/plan/{item_id}", response_model=PlanItemOut)
def update_plan_item(
    trip_id: uuid.UUID,
    item_id: uuid.UUID,
    payload: PlanItemIn,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> PlanItemOut:
    trip = get_trip_for_user(trip_id, user, db)
    item = find_item(trip, item_id, db)
    require_editor(item, trip, user)
    check_members(trip, payload)
    moved = (item.day, item.start_time) != (payload.day, payload.start_time)
    apply(item, payload)
    db.flush()
    if moved:  # a new day or time: put it back in time order (manual order elsewhere is kept)
        renumber_by_time(day_items(trip, item.day, db))
    db.commit()
    db.refresh(item)
    return item_out(item, trip, user)


@router.delete("/trips/{trip_id}/plan/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_plan_item(
    trip_id: uuid.UUID,
    item_id: uuid.UUID,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> Response:
    trip = get_trip_for_user(trip_id, user, db)
    item = find_item(trip, item_id, db)
    require_editor(item, trip, user)
    db.delete(item)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch("/trips/{trip_id}/plan/order", response_model=list[PlanItemOut])
def reorder_plan(
    trip_id: uuid.UUID,
    payload: PlanOrderIn,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> list[PlanItemOut]:
    """Save a new order: the given items get sort_order 0, 1, 2… in that order. Any member can reorder."""
    trip = get_trip_for_user(trip_id, user, db)
    if len(set(payload.item_ids)) != len(payload.item_ids):
        raise HTTPException(status_code=422, detail="Each item can appear only once")
    items = {i.id: i for i in db.scalars(select(PlanItem).where(PlanItem.trip_id == trip.id)).all()}
    if any(item_id not in items for item_id in payload.item_ids):
        raise HTTPException(status_code=422, detail="All items must belong to this trip")
    for index, item_id in enumerate(payload.item_ids):
        items[item_id].sort_order = index
    db.commit()
    return [item_out(i, trip, user) for i in sorted(items.values(), key=sort_key)]
