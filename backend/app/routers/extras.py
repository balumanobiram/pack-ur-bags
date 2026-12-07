"""Extras: packing checklist, polls and CSV export. Any trip member can use them."""
import csv
import io
import re
import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.auth import approved_user
from app.db import get_db
from app.logic.money import to_decimal_string
from app.models import ChecklistItem, Expense, JournalEntry, Poll, TravelDocument, Trip, User
from app.routers.trips import can_manage, get_trip_for_user
from app.schemas import (
    ChecklistItemIn,
    ChecklistItemOut,
    ChecklistItemUpdate,
    JournalEntryIn,
    JournalEntryOut,
    PollIn,
    TravelDocumentIn,
    TravelDocumentOut,
    PollOptionOut,
    PollOut,
    VoteIn,
)

router = APIRouter(prefix="/api", tags=["extras"])

STARTER_LIST = ["Phone chargers", "ID cards", "Medicines", "Power bank", "Travel adapter"]


def check_member(trip: Trip, member_id: uuid.UUID | None) -> None:
    if member_id is not None and member_id not in {m.id for m in trip.members}:
        raise HTTPException(status_code=422, detail="Assign the item to a member of this trip")


def find_checklist_item(trip: Trip, item_id: uuid.UUID, db: Session) -> ChecklistItem:
    item = db.get(ChecklistItem, item_id)
    if item is None or item.trip_id != trip.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Checklist item not found")
    return item


def checklist(trip: Trip, db: Session) -> list[ChecklistItem]:
    return list(
        db.scalars(
            select(ChecklistItem).where(ChecklistItem.trip_id == trip.id).order_by(ChecklistItem.created_at)
        ).all()
    )


# ---------- packing checklist ----------

@router.get("/trips/{trip_id}/checklist", response_model=list[ChecklistItemOut])
def list_checklist(trip_id: uuid.UUID, user: User = Depends(approved_user), db: Session = Depends(get_db)):
    return checklist(get_trip_for_user(trip_id, user, db), db)


@router.post("/trips/{trip_id}/checklist", response_model=ChecklistItemOut, status_code=status.HTTP_201_CREATED)
def add_checklist_item(
    trip_id: uuid.UUID, payload: ChecklistItemIn, user: User = Depends(approved_user), db: Session = Depends(get_db)
):
    trip = get_trip_for_user(trip_id, user, db)
    check_member(trip, payload.assigned_to)
    item = ChecklistItem(trip_id=trip.id, text=payload.text, assigned_to=payload.assigned_to)
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@router.post("/trips/{trip_id}/checklist/starter", response_model=list[ChecklistItemOut])
def add_starter_list(trip_id: uuid.UUID, user: User = Depends(approved_user), db: Session = Depends(get_db)):
    """Add chargers, ID cards, medicines, power bank and adapter (skipping any already on the list)."""
    trip = get_trip_for_user(trip_id, user, db)
    existing = {item.text.lower() for item in checklist(trip, db)}
    for text in STARTER_LIST:
        if text.lower() not in existing:
            db.add(ChecklistItem(trip_id=trip.id, text=text))
    db.commit()
    return checklist(trip, db)


@router.patch("/trips/{trip_id}/checklist/{item_id}", response_model=ChecklistItemOut)
def update_checklist_item(
    trip_id: uuid.UUID,
    item_id: uuid.UUID,
    payload: ChecklistItemUpdate,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
):
    trip = get_trip_for_user(trip_id, user, db)
    item = find_checklist_item(trip, item_id, db)
    changes = payload.model_dump(exclude_unset=True)
    if "assigned_to" in changes:
        check_member(trip, changes["assigned_to"])
    for field, value in changes.items():
        setattr(item, field, value)
    db.commit()
    db.refresh(item)
    return item


@router.delete("/trips/{trip_id}/checklist/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_checklist_item(
    trip_id: uuid.UUID, item_id: uuid.UUID, user: User = Depends(approved_user), db: Session = Depends(get_db)
) -> Response:
    trip = get_trip_for_user(trip_id, user, db)
    db.delete(find_checklist_item(trip, item_id, db))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- polls ----------

def poll_out(poll: Poll, trip: Trip, user: User) -> PollOut:
    names = {str(m.user_id): m.name for m in trip.members if m.user_id is not None}
    votes: dict[str, int] = poll.votes or {}
    options = [
        PollOptionOut(
            text=text,
            votes=sum(1 for choice in votes.values() if choice == index),
            voters=sorted(names.get(voter, "Someone") for voter, choice in votes.items() if choice == index),
        )
        for index, text in enumerate(poll.options)
    ]
    return PollOut(
        id=poll.id,
        question=poll.question,
        options=options,
        total_votes=len(votes),
        my_vote=votes.get(str(user.id)),
        can_delete=can_manage(trip, user),
        created_at=poll.created_at,
    )


def find_poll(trip: Trip, poll_id: uuid.UUID, db: Session) -> Poll:
    poll = db.get(Poll, poll_id)
    if poll is None or poll.trip_id != trip.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Poll not found")
    return poll


@router.get("/trips/{trip_id}/polls", response_model=list[PollOut])
def list_polls(trip_id: uuid.UUID, user: User = Depends(approved_user), db: Session = Depends(get_db)):
    trip = get_trip_for_user(trip_id, user, db)
    polls = db.scalars(select(Poll).where(Poll.trip_id == trip.id).order_by(Poll.created_at.desc())).all()
    return [poll_out(p, trip, user) for p in polls]


@router.post("/trips/{trip_id}/polls", response_model=PollOut, status_code=status.HTTP_201_CREATED)
def create_poll(trip_id: uuid.UUID, payload: PollIn, user: User = Depends(approved_user), db: Session = Depends(get_db)):
    trip = get_trip_for_user(trip_id, user, db)
    poll = Poll(trip_id=trip.id, question=payload.question, options=payload.options, votes={})
    db.add(poll)
    db.commit()
    db.refresh(poll)
    return poll_out(poll, trip, user)


@router.post("/trips/{trip_id}/polls/{poll_id}/vote", response_model=PollOut)
def vote(
    trip_id: uuid.UUID,
    poll_id: uuid.UUID,
    payload: VoteIn,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
):
    """One vote per member; voting again changes it."""
    trip = get_trip_for_user(trip_id, user, db)
    poll = find_poll(trip, poll_id, db)
    if not any(m.user_id == user.id and m.active for m in trip.members):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only people on this trip can vote")
    if payload.option >= len(poll.options):
        raise HTTPException(status_code=422, detail="That option does not exist")
    poll.votes = {**(poll.votes or {}), str(user.id): payload.option}  # new dict so the JSON change is saved
    db.commit()
    db.refresh(poll)
    return poll_out(poll, trip, user)


@router.delete("/trips/{trip_id}/polls/{poll_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_poll(
    trip_id: uuid.UUID, poll_id: uuid.UUID, user: User = Depends(approved_user), db: Session = Depends(get_db)
) -> Response:
    trip = get_trip_for_user(trip_id, user, db)
    poll = find_poll(trip, poll_id, db)
    if not can_manage(trip, user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the trip's creator or an admin can delete polls")
    db.delete(poll)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- CSV export ----------

def safe_cell(value: str) -> str:
    """Stop spreadsheet formula injection: a cell starting with = + - @ is shown as text."""
    return "'" + value if value[:1] in ("=", "+", "-", "@", "\t", "\r") else value


@router.get("/trips/{trip_id}/export.csv")
def export_csv(trip_id: uuid.UUID, user: User = Depends(approved_user), db: Session = Depends(get_db)) -> Response:
    """Every expense with who paid and each member's share (amounts exact, from the stored integers)."""
    trip = get_trip_for_user(trip_id, user, db)
    expenses = db.scalars(
        select(Expense)
        .options(selectinload(Expense.payers), selectinload(Expense.shares))
        .where(Expense.trip_id == trip.id, Expense.deleted.is_(False))
        .order_by(Expense.spent_on, Expense.created_at)
    ).all()
    members = list(trip.members)
    names = {m.id: m.name for m in members}
    base = trip.base_currency

    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(
        ["Date", "Description", "Category", "Paid by", "Amount", "Currency", "Exchange rate", f"Amount ({base})", "Personal", "Note"]
        + [f"{m.name} share ({base})" for m in members]
    )
    for e in expenses:
        shares = {s.member_id: s.owed_base for s in e.shares}
        paid_by = ", ".join(
            names.get(p.member_id, "?") if len(e.payers) == 1 else f"{names.get(p.member_id, '?')} ({to_decimal_string(p.amount, e.currency)})"
            for p in e.payers
        )
        writer.writerow(
            [
                e.spent_on.isoformat(),
                safe_cell(e.description),
                e.category,
                safe_cell(paid_by),
                to_decimal_string(e.amount, e.currency),
                e.currency,
                format(e.fx_rate.normalize(), "f"),
                to_decimal_string(e.base_amount, base),
                "yes" if e.is_personal else "",
                safe_cell(e.note or ""),
            ]
            + [to_decimal_string(shares[m.id], base) if m.id in shares else "" for m in members]
        )
    filename = re.sub(r"[^A-Za-z0-9_-]+", "-", trip.name).strip("-") or "trip"
    return Response(
        content="\ufeff" + out.getvalue(),  # BOM so Excel opens ₹ and names correctly
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}-expenses.csv"'},
    )


# ---------- travel documents (passport, visa, insurance… as text) ----------

def document_out(doc: TravelDocument, trip: Trip, user: User) -> TravelDocumentOut:
    return TravelDocumentOut(
        id=doc.id, kind=doc.kind, title=doc.title, member_id=doc.member_id, number=doc.number,
        expires_on=doc.expires_on, notes=doc.notes, added_by=doc.added_by, created_at=doc.created_at,
        can_edit=doc.added_by == user.id or can_manage(trip, user),
    )


def find_document(trip: Trip, doc_id: uuid.UUID, user: User, db: Session) -> TravelDocument:
    doc = db.get(TravelDocument, doc_id)
    if doc is None or doc.trip_id != trip.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")
    if not (doc.added_by == user.id or can_manage(trip, user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the person who added this, the trip's creator or an admin can change it",
        )
    return doc


@router.get("/trips/{trip_id}/documents", response_model=list[TravelDocumentOut])
def list_documents(trip_id: uuid.UUID, user: User = Depends(approved_user), db: Session = Depends(get_db)):
    trip = get_trip_for_user(trip_id, user, db)
    docs = db.scalars(
        select(TravelDocument).where(TravelDocument.trip_id == trip.id).order_by(TravelDocument.created_at)
    ).all()
    return [document_out(d, trip, user) for d in docs]


@router.post("/trips/{trip_id}/documents", response_model=TravelDocumentOut, status_code=status.HTTP_201_CREATED)
def add_document(
    trip_id: uuid.UUID, payload: TravelDocumentIn, user: User = Depends(approved_user), db: Session = Depends(get_db)
):
    trip = get_trip_for_user(trip_id, user, db)
    check_member(trip, payload.member_id)
    doc = TravelDocument(trip_id=trip.id, added_by=user.id, **payload.model_dump())
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return document_out(doc, trip, user)


@router.put("/trips/{trip_id}/documents/{doc_id}", response_model=TravelDocumentOut)
def update_document(
    trip_id: uuid.UUID,
    doc_id: uuid.UUID,
    payload: TravelDocumentIn,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
):
    trip = get_trip_for_user(trip_id, user, db)
    doc = find_document(trip, doc_id, user, db)
    check_member(trip, payload.member_id)
    for field_name, value in payload.model_dump().items():
        setattr(doc, field_name, value)
    db.commit()
    db.refresh(doc)
    return document_out(doc, trip, user)


@router.delete("/trips/{trip_id}/documents/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(
    trip_id: uuid.UUID, doc_id: uuid.UUID, user: User = Depends(approved_user), db: Session = Depends(get_db)
) -> Response:
    trip = get_trip_for_user(trip_id, user, db)
    db.delete(find_document(trip, doc_id, user, db))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- journal: a few lines per day ----------

def journal_out(entry: JournalEntry, trip: Trip, user: User, names: dict[uuid.UUID, str]) -> JournalEntryOut:
    return JournalEntryOut(
        id=entry.id, day=entry.day, text=entry.text, added_by=entry.added_by,
        added_by_name=names.get(entry.added_by, "Someone"), created_at=entry.created_at,
        can_edit=entry.added_by == user.id or can_manage(trip, user),
    )


def find_entry(trip: Trip, entry_id: uuid.UUID, user: User, db: Session) -> JournalEntry:
    entry = db.get(JournalEntry, entry_id)
    if entry is None or entry.trip_id != trip.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note not found")
    if not (entry.added_by == user.id or can_manage(trip, user)):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the person who wrote this can change it")
    return entry


@router.get("/trips/{trip_id}/journal", response_model=list[JournalEntryOut])
def list_journal(trip_id: uuid.UUID, user: User = Depends(approved_user), db: Session = Depends(get_db)):
    trip = get_trip_for_user(trip_id, user, db)
    entries = db.scalars(
        select(JournalEntry).where(JournalEntry.trip_id == trip.id).order_by(JournalEntry.day, JournalEntry.created_at)
    ).all()
    names = dict(db.execute(select(User.id, User.name).where(User.id.in_({e.added_by for e in entries}))).all())
    return [journal_out(e, trip, user, names) for e in entries]


@router.post("/trips/{trip_id}/journal", response_model=JournalEntryOut, status_code=status.HTTP_201_CREATED)
def add_journal_entry(
    trip_id: uuid.UUID, payload: JournalEntryIn, user: User = Depends(approved_user), db: Session = Depends(get_db)
):
    trip = get_trip_for_user(trip_id, user, db)
    entry = JournalEntry(trip_id=trip.id, day=payload.day, text=payload.text, added_by=user.id)
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return journal_out(entry, trip, user, {user.id: user.name})


@router.put("/trips/{trip_id}/journal/{entry_id}", response_model=JournalEntryOut)
def update_journal_entry(
    trip_id: uuid.UUID,
    entry_id: uuid.UUID,
    payload: JournalEntryIn,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
):
    trip = get_trip_for_user(trip_id, user, db)
    entry = find_entry(trip, entry_id, user, db)
    entry.day, entry.text = payload.day, payload.text
    db.commit()
    db.refresh(entry)
    names = dict(db.execute(select(User.id, User.name).where(User.id == entry.added_by)).all())
    return journal_out(entry, trip, user, names)


@router.delete("/trips/{trip_id}/journal/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_journal_entry(
    trip_id: uuid.UUID, entry_id: uuid.UUID, user: User = Depends(approved_user), db: Session = Depends(get_db)
) -> Response:
    trip = get_trip_for_user(trip_id, user, db)
    db.delete(find_entry(trip, entry_id, user, db))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
