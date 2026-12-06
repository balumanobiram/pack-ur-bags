"""Who paid what, who owes what, and the fewest payments to settle up. Pure functions.

All amounts are ints in the smallest unit of the trip's base currency.
Balance per member = paid - share + settlements paid - settlements received; they always add up to zero.
Inputs are any objects with the attributes below (ORM rows, dataclasses, SimpleNamespace…):
  expenses:    id, base_amount, is_personal
  payers:      expense_id, member_id, amount   (amount in the expense's own currency)
  shares:      expense_id, member_id, owed_base
  settlements: from_member, to_member, amount
"""
from collections import defaultdict
from collections.abc import Hashable, Iterable
from dataclasses import dataclass
from typing import Any

from app.logic.splits import allocate


@dataclass
class MemberBalance:
    paid: int = 0  # paid for group expenses
    share: int = 0  # their part of group expenses
    sent: int = 0  # settlements they paid back
    received: int = 0  # settlements they received

    @property
    def balance(self) -> int:
        """> 0: gets money back. < 0: owes money."""
        return self.paid - self.share + self.sent - self.received


@dataclass(frozen=True)
class Payment:
    from_member: Hashable
    to_member: Hashable
    amount: int


def balances(
    expenses: Iterable[Any],
    payers: Iterable[Any],
    shares: Iterable[Any],
    settlements: Iterable[Any],
    member_ids: Iterable[Hashable] = (),
) -> dict[Hashable, MemberBalance]:
    """Per member totals in base currency. Personal expenses are left out.
    member_ids (optional) are always included, even with nothing to show, in that order."""
    result: dict[Hashable, MemberBalance] = {member: MemberBalance() for member in member_ids}

    def entry(member: Hashable) -> MemberBalance:
        if member not in result:
            result[member] = MemberBalance()
        return result[member]

    group = {e.id: e for e in expenses if not e.is_personal}

    # What each payer paid, in base currency: the converted total split in proportion to what they paid.
    paid_by_expense: dict[Hashable, dict[Hashable, int]] = defaultdict(dict)
    for payer in payers:
        if payer.expense_id in group:
            weights = paid_by_expense[payer.expense_id]
            weights[payer.member_id] = weights.get(payer.member_id, 0) + payer.amount
    for expense_id, weights in paid_by_expense.items():
        for member, amount in allocate(group[expense_id].base_amount, weights).items():
            entry(member).paid += amount

    for share in shares:
        if share.expense_id in group:
            entry(share.member_id).share += share.owed_base

    for settlement in settlements:
        entry(settlement.from_member).sent += settlement.amount
        entry(settlement.to_member).received += settlement.amount
    return result


def settle_up(member_balances: dict[Hashable, int], min_amount: int = 1) -> list[Payment]:
    """Fewest payments to settle: the biggest debtor pays the biggest creditor, repeat.
    Amounts below min_amount (e.g. 100 paise = ₹1) are ignored. Ties keep the given member order."""
    order = {member: index for index, member in enumerate(member_balances)}
    left = {member: amount for member, amount in member_balances.items() if amount != 0}
    payments: list[Payment] = []
    while True:
        debtors = [m for m, amount in left.items() if amount <= -min_amount]
        creditors = [m for m, amount in left.items() if amount >= min_amount]
        if not debtors or not creditors:
            return payments
        debtor = min(debtors, key=lambda m: (left[m], order[m]))
        creditor = max(creditors, key=lambda m: (left[m], -order[m]))
        amount = min(-left[debtor], left[creditor])
        payments.append(Payment(debtor, creditor, amount))
        left[debtor] += amount
        left[creditor] -= amount


@dataclass
class MemberSpending:
    """What the trip has cost one person: their part of every expense, whoever paid the bill."""

    spent: int = 0
    expense_count: int = 0  # expenses they had a part in
    by_category: dict[str, int] | None = None


def spending(
    expenses: Iterable[Any],
    shares: Iterable[Any],
    member_ids: Iterable[Hashable] = (),
) -> dict[Hashable, MemberSpending]:
    """How much each person has spent on the trip, in base currency: the sum of their shares.

    Example: A pays flights ₹30,000 split equally (A 15,000, B 15,000); B pays dinner ₹5,000 split
    A 3,000 / B 2,000. A spent ₹18,000 and B spent ₹17,000 — who paid at the counter does not matter.
    Personal expenses count fully for their owner. Nothing here is about who owes whom.
    expenses need `id` and `category`; shares need `expense_id`, `member_id`, `owed_base`.
    """
    result: dict[Hashable, MemberSpending] = {}

    def entry(member: Hashable) -> MemberSpending:
        if member not in result:
            result[member] = MemberSpending(by_category={})
        return result[member]

    for member in member_ids:
        entry(member)
    categories = {e.id: e.category for e in expenses}
    for share in shares:
        if share.expense_id not in categories or share.owed_base == 0:
            continue
        person = entry(share.member_id)
        category = categories[share.expense_id]
        person.spent += share.owed_base
        person.expense_count += 1
        person.by_category[category] = person.by_category.get(category, 0) + share.owed_base
    return result
