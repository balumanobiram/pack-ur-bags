from datetime import date
from decimal import Decimal

import httpx
import pytest

from app.logic import fx
from app.logic.money import convert, decimals, format_money, to_small_units
from app.logic.splits import SplitError, allocate, check_payers, split

A, B, C, D = "asha", "ravi", "meera", "kiran"


# ---------- money ----------

def test_decimals():
    assert [decimals(c) for c in ("INR", "USD", "JPY", "KRW", "VND", "IDR", "eur")] == [2, 2, 0, 0, 0, 0, 2]


@pytest.mark.parametrize(
    "text, currency, expected",
    [("1,234.50", "INR", 123450), ("100", "INR", 10000), ("0.5", "USD", 50), (".75", "USD", 75),
     ("1 500", "JPY", 1500), ("12.30", "INR", 1230), ("1500.00", "JPY", 1500)],
)
def test_to_small_units(text, currency, expected):
    assert to_small_units(text, currency) == expected


@pytest.mark.parametrize("text, currency", [("abc", "INR"), ("1.234", "INR"), ("1.5", "JPY"), ("-5", "INR"), ("", "INR")])
def test_to_small_units_rejects(text, currency):
    with pytest.raises(ValueError):
        to_small_units(text, currency)


def test_format_money():
    assert format_money(12345650, "INR") == "₹1,23,456.50"
    assert format_money(240000, "INR") == "₹2,400"
    assert format_money(1000000000, "INR") == "₹1,00,00,000"
    assert format_money(199, "USD") == "$1.99"
    assert format_money(123456789, "USD") == "$1,234,567.89"
    assert format_money(1500, "JPY") == "¥1,500"
    assert format_money(-3333, "INR") == "-₹33.33"
    assert format_money(1050, "CHF") == "CHF 10.50"


def test_convert_usd_to_inr_and_jpy():
    assert convert(1234, "USD", "INR", Decimal("83.42")) == 102940  # $12.34 -> ₹1,029.40 (102940.28)
    assert convert(1500, "JPY", "INR", Decimal("0.5612")) == 84180  # ¥1,500 -> ₹841.80
    assert convert(10000, "INR", "JPY", Decimal("1.78")) == 178  # ₹100 -> ¥178
    assert convert(5, "USD", "INR", Decimal("0.5")) == 3  # 2.5 rounds half up


# ---------- splits ----------

def test_100_rupees_three_ways():
    assert split(10000, "equal", [A, B, C]) == {A: 3334, B: 3333, C: 3333}


def test_equal_split_always_adds_up():
    for total in range(0, 200):
        for people in ([A], [A, B], [A, B, C], [A, B, C, D]):
            assert sum(split(total, "equal", people).values()) == total


def test_one_person_left_out():
    owed = split(10000, "equal", [A, C])
    assert owed == {A: 5000, C: 5000}
    assert B not in owed


def test_shares_2_1_1():
    assert split(10000, "shares", [A, B, C], {A: 2, B: 1, C: 1}) == {A: 5000, B: 2500, C: 2500}
    assert split(10001, "shares", [A, B, C], {A: 2, B: 1, C: 1}) == {A: 5001, B: 2500, C: 2500}
    assert split(1000, "shares", [A, B, C], {A: "1.5", B: "0", C: 1}) == {A: 600, B: 0, C: 400}


def test_percent():
    assert split(10000, "percent", [A, B, C], {A: 50, B: 25, C: 25}) == {A: 5000, B: 2500, C: 2500}
    assert split(10000, "percent", [A, B, C], {A: "33.34", B: "33.33", C: "33.33"}) == {A: 3334, B: 3333, C: 3333}
    assert split(101, "percent", [A, B], {A: 50, B: 50}) == {A: 51, B: 50}
    # a 0% member never receives a leftover paisa
    assert split(101, "percent", [A, B, C], {A: 0, B: 50, C: 50}) == {A: 0, B: 51, C: 50}


def test_percent_must_add_to_100():
    with pytest.raises(SplitError, match=r"99.99%, not 100%"):
        split(10000, "percent", [A, B, C], {A: "33.33", B: "33.33", C: "33.33"})


def test_exact():
    assert split(10000, "exact", [A, B, C], {A: 5000, B: 3000, C: 2000}) == {A: 5000, B: 3000, C: 2000}


def test_exact_must_match_total():
    with pytest.raises(SplitError, match="add up to 9000, but the total is 10000"):
        split(10000, "exact", [A, B], {A: 5000, B: 4000})
    with pytest.raises(SplitError):
        split(10000, "exact", [A, B], {A: "5000.5", B: "4999.5"})


def test_jpy_has_no_decimals():
    yen = to_small_units("1000", "JPY")
    assert yen == 1000
    assert split(yen, "equal", [A, B, C]) == {A: 334, B: 333, C: 333}


def test_usd_expense_in_inr_trip():
    """$100 dinner split 3 ways in an INR trip: shares in USD and in INR both add up exactly."""
    usd = to_small_units("100", "USD")
    owed = split(usd, "equal", [A, B, C])
    assert owed == {A: 3334, B: 3333, C: 3333}
    base = convert(usd, "USD", "INR", Decimal("83.42"))
    assert base == 834200
    owed_base = allocate(base, owed)
    assert sum(owed_base.values()) == base
    # each share is its USD share x 83.42 (3333 cents -> 278038.86 paise), leftovers in order
    assert owed_base == {A: 278123, B: 278039, C: 278038}


@pytest.mark.parametrize(
    "args, message",
    [
        ((10000, "equal", []), "at least one"),
        ((10000, "equal", [A, A]), "only once"),
        ((10000, "shares", [A, B], {A: 0, B: 0}), "at least one"),
        ((10000, "shares", [A, B], {A: -1, B: 2}), "negative"),
        ((10000, "shares", [A], {A: 1, B: 1}), "not in the split"),
        ((10000, "percent", [A, B], {A: 100}), "everyone"),
        ((10000, "magic", [A]), "Unknown"),
    ],
)
def test_split_errors(args, message):
    with pytest.raises(SplitError, match=f"(?i){message}"):
        split(*args)


def test_check_payers():
    check_payers(10000, {A: 6000, B: 4000})
    with pytest.raises(SplitError):
        check_payers(10000, {A: 6000})
    with pytest.raises(SplitError):
        check_payers(10000, {A: 10000, B: 0})
    with pytest.raises(SplitError):
        check_payers(10000, {})


# ---------- fx ----------

class FakeResponse:
    def __init__(self, status_code, payload=None):
        self.status_code = status_code
        self._payload = payload or {}

    def json(self):
        return self._payload


@pytest.fixture
def fake_fx(monkeypatch):
    calls = []
    responses = {}

    def fetch(url):
        calls.append(url)
        result = responses.get(url.split("?")[1], FakeResponse(404))
        if isinstance(result, Exception):
            raise result
        return result

    monkeypatch.setattr(fx, "_fetch", fetch)
    monkeypatch.setattr(fx, "_cache", {})
    return calls, responses


def test_get_rate_fetches_once_per_day(fake_fx):
    calls, responses = fake_fx
    responses["from=USD&to=INR"] = FakeResponse(200, {"rates": {"INR": 83.42}})
    day = date(2026, 12, 1)
    assert fx.get_rate("usd", "INR", day) == Decimal("83.42")
    assert fx.get_rate("USD", "INR", day) == Decimal("83.42")
    assert calls == ["https://api.frankfurter.app/2026-12-01?from=USD&to=INR"]
    fx.get_rate("USD", "INR", date(2026, 12, 2))
    assert len(calls) == 2


def test_get_rate_same_currency_and_unsupported(fake_fx):
    calls, _ = fake_fx
    assert fx.get_rate("INR", "INR", date(2026, 12, 1)) == 1
    assert fx.get_rate("XYZ", "INR", date(2026, 12, 1)) is None
    assert fx.get_rate("XYZ", "INR", date(2026, 12, 1)) is None
    assert len(calls) == 1  # unsupported answers are cached too


def test_get_rate_offline_is_not_cached(fake_fx):
    calls, responses = fake_fx
    responses["from=USD&to=INR"] = httpx.ConnectError("offline")
    assert fx.get_rate("USD", "INR", date(2026, 12, 1)) is None
    responses["from=USD&to=INR"] = FakeResponse(200, {"rates": {"INR": 83}})
    assert fx.get_rate("USD", "INR", date(2026, 12, 1)) == 83


def test_future_dates_use_today(fake_fx):
    calls, _ = fake_fx
    fx.get_rate("USD", "INR", date(2999, 1, 1))
    assert date.today().isoformat() in calls[0]
