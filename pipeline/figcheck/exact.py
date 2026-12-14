"""Exact decimals for the cause engine. A number is read from its decimal digits,
so every comparison and difference is exact and nothing is rounded until it is
displayed. Mirrors lib/exact.ts."""
from __future__ import annotations

import math
import re
from decimal import MAX_PREC, ROUND_HALF_UP, Context, Decimal, Inexact

# No rounding: an inexact result raises instead of being rounded silently.
CTX = Context(prec=MAX_PREC, traps=[Inexact])
DECIMAL_TEXT = re.compile(r"^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$")


def dec(x) -> Decimal:
    """A number as written. A str keeps every digit, trailing zeros included. A float
    is read in its shortest round-trip form (repr), the digits JSON and JavaScript print;
    a whole float is read as an integer, since JavaScript cannot tell 75311.0 from 75311."""
    if isinstance(x, Decimal):
        return x
    if hasattr(x, "item"):          # numpy scalars from DuckDB
        x = x.item()
    if isinstance(x, bool):
        raise TypeError("not a number: bool")
    if isinstance(x, int):
        return Decimal(x)
    if isinstance(x, float):
        if not math.isfinite(x):
            raise ValueError(f"not a finite number: {x}")
        return Decimal(int(x)) if x.is_integer() else Decimal(repr(x))
    s = str(x).strip()
    if not DECIMAL_TEXT.match(s):
        raise ValueError(f'not a decimal number: "{s}"')
    return Decimal(s)


def decimals(x) -> int:
    """Decimals written: '75.3' -> 1, 75311.00001 -> 5, '75311.000' -> 3."""
    return max(0, -dec(x).as_tuple().exponent)


def add(a, b) -> Decimal:
    return CTX.add(dec(a), dec(b))


def sub(a, b) -> Decimal:
    return CTX.subtract(dec(a), dec(b))


def shift(x, k: int) -> Decimal:
    """x times 10^k, exactly: thousands to dollars is shift(x, 3)."""
    return dec(x).scaleb(k, CTX)


def round_half_up(x, places: int) -> Decimal:
    """Rounded half away from zero to exactly `places` decimals. For display only."""
    return dec(x).quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP)


def plain(x) -> str:
    """Fixed point, every digit kept: '75311406.0000001'."""
    d = dec(x)
    return format(d.copy_abs() if d == 0 else d, "f")


def grouped(x) -> str:
    """plain() with the whole part grouped: '75,311,406.0000001'."""
    d = dec(x)
    return format(d.copy_abs() if d == 0 else d, ",f")
