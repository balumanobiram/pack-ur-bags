"""Money helpers. Amounts are always ints in the currency's smallest unit (paise, cents)."""
import re
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

ZERO_DECIMAL_CURRENCIES = {"JPY", "KRW", "VND", "IDR"}
SYMBOLS = {"INR": "₹", "USD": "$", "EUR": "€", "GBP": "£", "JPY": "¥", "KRW": "₩", "VND": "₫", "THB": "฿"}


def decimals(currency: str) -> int:
    return 0 if currency.upper() in ZERO_DECIMAL_CURRENCIES else 2


def to_small_units(text: str, currency: str) -> int:
    """"1,234.50" + "INR" -> 123450. Raises ValueError for anything that is not a plain amount."""
    cleaned = re.sub(r"[,\s_]", "", str(text))
    if not re.fullmatch(r"\d+(\.\d*)?|\.\d+", cleaned):
        raise ValueError(f"Not an amount: {text!r}")
    places = decimals(currency)
    fraction = cleaned.partition(".")[2]
    if len(fraction.rstrip("0")) > places:
        raise ValueError(f"{currency} amounts can have at most {places} decimal places")
    return int(Decimal(cleaned).scaleb(places))


def _group(digits: str, indian: bool) -> str:
    if len(digits) <= 3:
        return digits
    if not indian:
        return f"{int(digits):,}"
    head, tail = digits[:-3], digits[-3:]
    groups = []
    while len(head) > 2:
        groups.insert(0, head[-2:])
        head = head[:-2]
    if head:
        groups.insert(0, head)
    return ",".join(groups + [tail])


def format_money(amount: int, currency: str) -> str:
    """12345650 paise -> "₹1,23,456.50"; whole amounts drop the decimals: 240000 -> "₹2,400"."""
    currency = currency.upper()
    places = decimals(currency)
    sign = "-" if amount < 0 else ""
    whole, fraction = divmod(abs(amount), 10**places)
    text = _group(str(whole), indian=currency == "INR")
    if fraction:
        text += "." + str(fraction).zfill(places)
    symbol = SYMBOLS.get(currency)
    return f"{sign}{symbol}{text}" if symbol else f"{sign}{currency} {text}"


def convert(amount: int, from_currency: str, to_currency: str, rate: Decimal) -> int:
    """Convert small units of one currency to small units of another (1 from = rate to), rounding half up."""
    try:
        exact = Decimal(amount) * Decimal(rate) * Decimal(10) ** (decimals(to_currency) - decimals(from_currency))
    except InvalidOperation as error:
        raise ValueError("Invalid exchange rate") from error
    return int(exact.quantize(Decimal(1), rounding=ROUND_HALF_UP))


def to_decimal_string(amount: int, currency: str) -> str:
    """12345 paise -> "123.45" (exact, no floats); for CSV files and UPI links."""
    places = decimals(currency)
    sign = "-" if amount < 0 else ""
    whole, fraction = divmod(abs(amount), 10**places)
    return f"{sign}{whole}.{str(fraction).zfill(places)}" if places else f"{sign}{whole}"
