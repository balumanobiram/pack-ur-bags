"""Exchange rates from frankfurter.app (free, no key), cached in memory per day."""
from datetime import date
from decimal import Decimal

import httpx

FRANKFURTER_URL = "https://api.frankfurter.app"

# (from, to, date) -> rate, or None when frankfurter does not support the currency.
_cache: dict[tuple[str, str, str], Decimal | None] = {}


def _fetch(url: str) -> httpx.Response:
    return httpx.get(url, timeout=6, follow_redirects=True)


def get_rate(from_currency: str, to_currency: str, on: date) -> Decimal | None:
    """1 from_currency = rate to_currency on that day (latest available for future dates).
    None if the currency is not supported: the user then types the rate."""
    from_currency, to_currency = from_currency.upper(), to_currency.upper()
    if from_currency == to_currency:
        return Decimal(1)
    on = min(on, date.today())
    key = (from_currency, to_currency, on.isoformat())
    if key in _cache:
        return _cache[key]

    try:
        response = _fetch(f"{FRANKFURTER_URL}/{on.isoformat()}?from={from_currency}&to={to_currency}")
    except httpx.HTTPError:
        return None  # offline or slow: the user can type the rate; don't cache
    if response.status_code in (400, 404, 422):
        _cache[key] = None
        return None
    if response.status_code != 200:
        return None
    rate = response.json().get("rates", {}).get(to_currency)
    result = Decimal(str(rate)) if rate is not None else None
    _cache[key] = result
    return result
