"""Splitting an amount between members. Pure functions; amounts are ints in the smallest unit.

Rounding rule: everyone gets the rounded-down amount, then leftover units are handed out
one by one, in member order, so the parts always add up to the total exactly.
"""
from collections.abc import Hashable, Mapping, Sequence
from decimal import Decimal, InvalidOperation
from typing import TypeVar

K = TypeVar("K", bound=Hashable)

SPLIT_TYPES = ("equal", "exact", "percent", "shares")


class SplitError(ValueError):
    """A split the user has to fix (shown to them as-is)."""


def _number(value: object) -> Decimal:
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError) as error:
        raise SplitError(f"Not a number: {value!r}") from error
    if not number.is_finite():
        raise SplitError(f"Not a number: {value!r}")
    return number


def allocate(total: int, weights: Mapping[K, object]) -> dict[K, int]:
    """Split total in proportion to weights (dict order matters for leftovers).
    Members with weight 0 get 0; leftover units go one by one to the members with weight > 0."""
    numbers = {key: _number(weight) for key, weight in weights.items()}
    if any(weight < 0 for weight in numbers.values()):
        raise SplitError("Values cannot be negative")
    weight_sum = sum(numbers.values(), Decimal(0))
    if weight_sum <= 0:
        if total == 0:
            return {key: 0 for key in numbers}
        raise SplitError("At least one person needs a share")
    parts = {key: int(total * weight // weight_sum) for key, weight in numbers.items()}
    receivers = [key for key, weight in numbers.items() if weight > 0]
    leftover = total - sum(parts.values())
    for index in range(leftover):
        parts[receivers[index % len(receivers)]] += 1
    return parts


def split(
    total: int,
    split_type: str,
    member_ids: Sequence[K],
    values: Mapping[K, object] | None = None,
) -> dict[K, int]:
    """Who owes what. member_ids are the people included (others are left out), in order.

    values per member: exact -> amount in smallest units; percent -> percent; shares -> share count.
    Equal splits ignore values.
    """
    if split_type not in SPLIT_TYPES:
        raise SplitError(f"Unknown split type: {split_type}")
    if total < 0:
        raise SplitError("The amount cannot be negative")
    if not member_ids:
        raise SplitError("Pick at least one person to split with")
    if len(set(member_ids)) != len(member_ids):
        raise SplitError("Each person can appear only once")
    values = values or {}
    extra = set(values) - set(member_ids)
    if extra:
        raise SplitError("Values given for people who are not in the split")

    if split_type == "equal":
        return allocate(total, {member: 1 for member in member_ids})

    missing = [member for member in member_ids if values.get(member) is None]
    if missing:
        raise SplitError("Enter a value for everyone in the split")
    numbers = {member: _number(values[member]) for member in member_ids}
    if any(number < 0 for number in numbers.values()):
        raise SplitError("Values cannot be negative")

    if split_type == "exact":
        if any(number != number.to_integral_value() for number in numbers.values()):
            raise SplitError("Exact amounts must be whole smallest units")
        entered = int(sum(numbers.values(), Decimal(0)))
        if entered != total:
            raise SplitError(f"Exact amounts add up to {entered}, but the total is {total}")
        return {member: int(number) for member, number in numbers.items()}

    if split_type == "percent":
        percent_sum = sum(numbers.values(), Decimal(0))
        if percent_sum != 100:
            raise SplitError(f"Percentages add up to {percent_sum.normalize():f}%, not 100%")
        return allocate(total, numbers)

    if split_type == "shares":
        if sum(numbers.values(), Decimal(0)) <= 0:
            raise SplitError("Give at least one person a share")
        return allocate(total, numbers)

    raise AssertionError(split_type)  # unreachable: checked above


def check_payers(total: int, paid: Mapping[K, int]) -> None:
    """Payers must each pay a positive amount, adding up to the total."""
    if not paid:
        raise SplitError("Pick who paid")
    if any(amount <= 0 for amount in paid.values()):
        raise SplitError("Each payer must pay more than zero")
    if sum(paid.values()) != total:
        raise SplitError(f"Payers add up to {sum(paid.values())}, but the total is {total}")
