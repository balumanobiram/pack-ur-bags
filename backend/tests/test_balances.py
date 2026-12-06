import random
from types import SimpleNamespace as Row

from app.logic.balances import Payment, balances, settle_up

A, B, C, D = "abhi", "rahul", "sara", "dev"


def expense(id, base_amount, payers, shares, personal=False):
    """payers: {member: amount in expense currency}; shares: {member: owed_base}."""
    return (
        Row(id=id, base_amount=base_amount, is_personal=personal),
        [Row(expense_id=id, member_id=m, amount=a) for m, a in payers.items()],
        [Row(expense_id=id, member_id=m, owed_base=a) for m, a in shares.items()],
    )


def build(*items, settlements=()):
    expenses, payers, shares = [], [], []
    for e, p, s in items:
        expenses.append(e)
        payers += p
        shares += s
    return balances(expenses, payers, shares, list(settlements), member_ids=[A, B, C])


def net(result):
    return {m: b.balance for m, b in result.items()}


def test_simple_dinner():
    result = build(expense(1, 300000, {A: 300000}, {A: 100000, B: 100000, C: 100000}))
    assert net(result) == {A: 200000, B: -100000, C: -100000}
    assert (result[A].paid, result[A].share) == (300000, 100000)


def test_personal_expenses_are_left_out():
    result = build(
        expense(1, 90000, {A: 90000}, {A: 30000, B: 30000, C: 30000}),
        expense(2, 500000, {B: 500000}, {B: 500000}, personal=True),
    )
    assert net(result) == {A: 60000, B: -30000, C: -30000}
    assert result[B].paid == 0


def test_foreign_expense_with_two_payers_uses_converted_total():
    # $100 paid $60 by abhi and $40 by rahul, converted to ₹8,342
    result = build(expense(1, 834200, {A: 6000, B: 4000}, {A: 278067, B: 278067, C: 278066}))
    assert (result[A].paid, result[B].paid) == (500520, 333680)
    assert sum(net(result).values()) == 0


def test_settlements_move_balances():
    dinner = expense(1, 300000, {A: 300000}, {A: 100000, B: 100000, C: 100000})
    result = build(dinner, settlements=[Row(from_member=B, to_member=A, amount=60000)])
    assert net(result) == {A: 140000, B: -40000, C: -100000}
    assert (result[B].sent, result[A].received) == (60000, 60000)


def test_members_with_nothing_are_listed_and_settled():
    result = build()
    assert net(result) == {A: 0, B: 0, C: 0}


def test_balances_always_add_up_to_zero():
    rng = random.Random(7)
    people = [A, B, C, D]
    for _ in range(200):
        items = []
        for expense_id in range(rng.randint(1, 8)):
            base_amount = rng.randint(1, 1_000_000)
            payer_people = rng.sample(people, rng.randint(1, 3))
            payers = {m: rng.randint(1, 50_000) for m in payer_people}
            share_people = rng.sample(people, rng.randint(1, 4))
            # owed_base must add up to base_amount, like the API stores it
            cut = sorted(rng.randint(0, base_amount) for _ in share_people[1:])
            parts = [b - a for a, b in zip([0, *cut], [*cut, base_amount])]
            items.append(expense(expense_id, base_amount, payers, dict(zip(share_people, parts)), personal=rng.random() < 0.1))
        settlements = [Row(from_member=rng.choice(people), to_member=rng.choice(people), amount=rng.randint(1, 9999)) for _ in range(rng.randint(0, 3))]
        assert sum(net(build(*items, settlements=settlements)).values()) == 0


def test_settle_up_biggest_debtor_pays_biggest_creditor():
    payments = settle_up({A: 200000, B: -125000, C: -75000})
    assert payments == [Payment(B, A, 125000), Payment(C, A, 75000)]


def test_settle_up_chain_needs_fewer_payments():
    # abhi +50, rahul +30, sara -60, dev -20  -> 3 payments
    payments = settle_up({A: 5000, B: 3000, C: -6000, D: -2000})
    assert payments == [Payment(C, A, 5000), Payment(D, B, 2000), Payment(C, B, 1000)]


def test_settle_up_ignores_tiny_amounts():
    assert settle_up({A: 50, B: -30, C: -20}, min_amount=100) == []
    payments = settle_up({A: 10050, B: -10000, C: -50}, min_amount=100)
    assert payments == [Payment(B, A, 10000)]


def test_settle_up_settles_everything_exactly():
    rng = random.Random(3)
    for _ in range(300):
        values = [rng.randint(-100_000, 100_000) for _ in range(5)]
        values.append(-sum(values))
        start = dict(zip("abcdef", values))
        payments = settle_up(start)
        assert len(payments) <= len([v for v in values if v]) - 1 or not payments
        end = dict(start)
        for p in payments:
            assert p.amount > 0 and p.from_member != p.to_member
            end[p.from_member] += p.amount
            end[p.to_member] -= p.amount
        assert all(v == 0 for v in end.values())


def test_settle_up_nothing_to_do():
    assert settle_up({A: 0, B: 0}) == []


# ---------- spending: what the trip cost each person (no owing) ----------

from app.logic.balances import spending  # noqa: E402


def spend(*items, member_ids=(A, B, C)):
    expenses, shares = [], []
    for (e, _, s), category in items:
        e.category = category
        expenses.append(e)
        shares += s
    return spending(expenses, shares, member_ids=member_ids)


def test_spending_is_each_persons_part_not_who_paid():
    """The user's example: flights ₹30,000 paid by A split equally; dinner ₹5,000 paid by B, A 3,000 / B 2,000."""
    flights = expense(1, 3000000, {A: 3000000}, {A: 1500000, B: 1500000})
    dinner = expense(2, 500000, {B: 500000}, {A: 300000, B: 200000})
    result = spend((flights, "Travel"), (dinner, "Food"), member_ids=(A, B))
    assert result[A].spent == 1800000  # ₹18,000
    assert result[B].spent == 1700000  # ₹17,000
    assert result[A].by_category == {"Travel": 1500000, "Food": 300000}
    assert result[A].expense_count == result[B].expense_count == 2


def test_spending_counts_personal_expenses_and_adds_up_to_total():
    result = spend(
        (expense(1, 90000, {A: 90000}, {A: 30000, B: 30000, C: 30000}), "Food"),
        (expense(2, 15000, {C: 15000}, {C: 15000}, personal=True), "Shopping"),
    )
    assert {m: s.spent for m, s in result.items()} == {A: 30000, B: 30000, C: 45000}
    assert sum(s.spent for s in result.values()) == 90000 + 15000


def test_left_out_person_spends_nothing():
    result = spend((expense(1, 10000, {A: 10000}, {A: 5000, B: 5000}), "Food"))
    assert (result[C].spent, result[C].expense_count) == (0, 0)
