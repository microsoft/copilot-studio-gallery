#!/usr/bin/env python3
"""Answers questions about a purchase order file. Reads only, never writes.

Standard library only. Prints JSON. Every result says which file, date and
filters it used, so the answer can be checked.

  po_query.py info
  po_query.py suppliers [--text sample]
  po_query.py show PO-4001
  po_query.py list    [filters] [--limit 20]
  po_query.py summary --by supplier [filters]

Filters: --supplier --plant --buyer --category --item --approval
         --status open|late|received  --ordered-from --ordered-to --due-from --due-to
"""
import argparse
import csv
import json
import sys
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path

DEFAULT_DATA = Path(__file__).resolve().parent.parent / "assets" / "purchase_orders.csv"
DEFAULT_AS_OF = "2026-11-30"  # the day the sample file describes. Use --as-of with your own data.
REQUIRED = ["po_number", "line", "order_date", "supplier_id", "supplier_name", "plant", "buyer", "item",
            "category", "quantity", "unit", "unit_price", "currency", "delivery_date", "received_quantity",
            "approval"]
GROUPS = {"supplier": "supplier_name", "plant": "plant", "buyer": "buyer", "category": "category",
          "item": "item", "approval": "approval", "order-month": "order_month"}
CENT = Decimal("0.01")


class UserError(Exception):
    """A problem the person can fix. Shown as a plain message."""


def parse_date(text, what):
    try:
        return date.fromisoformat(text)
    except ValueError:
        raise UserError(f"{what}: '{text}' is not a date like 2026-11-30") from None


def load(path, as_of):
    try:
        with open(path, newline="", encoding="utf-8-sig") as f:
            reader = csv.DictReader(f)
            missing = [c for c in REQUIRED if c not in (reader.fieldnames or [])]
            if missing:
                raise UserError("The file has no column: " + ", ".join(missing))
            raw = list(reader)
    except OSError as e:
        raise UserError(f"Cannot read the file: {e.strerror}") from None
    lines = []
    for number, r in enumerate(raw, 2):
        try:
            qty, received, price = (Decimal(r[c]) for c in ("quantity", "received_quantity", "unit_price"))
        except (InvalidOperation, TypeError):
            raise UserError(f"Row {number}: quantity, received_quantity and unit_price must be numbers") from None
        r["_order"] = parse_date(r["order_date"], f"Row {number}, order_date")
        r["_due"] = parse_date(r["delivery_date"], f"Row {number}, delivery_date")
        left = max(qty - received, Decimal(0))
        r["order_month"] = r["order_date"][:7]
        r["_value"] = (qty * price).quantize(CENT)
        r["_open_value"] = (left * price).quantize(CENT)
        r["open_quantity"] = str(left)
        r["status"] = "received" if left == 0 else ("late" if r["_due"] < as_of else "open")
        r["days_late"] = (as_of - r["_due"]).days if r["status"] == "late" else 0
        lines.append(r)
    return lines


def has(cell, wanted):
    return wanted.lower() in cell.lower()


def apply_filters(lines, a):
    tests, used = [], {}

    def add(name, value, test):
        if value is not None:
            used[name] = value
            tests.append(test)

    add("supplier", a.supplier, lambda r: has(r["supplier_name"], a.supplier) or r["supplier_id"].lower() == a.supplier.lower())
    for name in ("plant", "buyer", "category", "item"):
        value = getattr(a, name)
        add(name, value, lambda r, n=name, v=value: has(r[n], v))
    add("approval", a.approval, lambda r: r["approval"] == a.approval)
    # "open" means not fully received, so it includes the late lines.
    add("status", a.status, lambda r: r["status"] in ("open", "late") if a.status == "open" else r["status"] == a.status)
    for name, key, after in (("ordered_from", "_order", True), ("ordered_to", "_order", False),
                             ("due_from", "_due", True), ("due_to", "_due", False)):
        value = getattr(a, name)
        if value:
            limit = parse_date(value, name)
            add(name, value, lambda r, k=key, d=limit, up=after: r[k] >= d if up else r[k] <= d)
    return [r for r in lines if all(t(r) for t in tests)], used


def totals(lines):
    """One total per currency. Different currencies are never added together."""
    out = {}
    for r in lines:
        t = out.setdefault(r["currency"], [Decimal(0), Decimal(0)])
        t[0] += r["_value"]
        t[1] += r["_open_value"]
    return {c: {"order_value": str(v), "open_value": str(o)} for c, (v, o) in sorted(out.items())}


def counts(lines):
    return {"orders": len({r["po_number"] for r in lines}), "lines": len(lines)}


def public(r):
    keep = ["po_number", "line", "supplier_name", "plant", "buyer", "item", "quantity", "received_quantity",
            "open_quantity", "unit", "unit_price", "currency", "order_date", "delivery_date", "status",
            "days_late", "approval"]
    return {k: r[k] for k in keep} | {"order_value": str(r["_value"]), "open_value": str(r["_open_value"])}


def run(a):
    as_of = parse_date(a.as_of, "--as-of")
    lines = load(a.data, as_of)
    source = {"file": Path(a.data).name, "as_of": a.as_of}
    if a.command == "info":
        return {"source": source, **counts(lines), "currencies": sorted({r["currency"] for r in lines}),
                "first_order_date": min((r["order_date"] for r in lines), default=None),
                "last_order_date": max((r["order_date"] for r in lines), default=None),
                "plants": sorted({r["plant"] for r in lines}), "buyers": sorted({r["buyer"] for r in lines}),
                "categories": sorted({r["category"] for r in lines}),
                "meaning": {"open": "not fully received, late lines included",
                            "late": "not fully received and the delivery date is before the as-of date",
                            "open_value": "quantity still to come x unit price"}}
    if a.command == "suppliers":
        found = sorted({(r["supplier_id"], r["supplier_name"]) for r in lines
                        if not a.text or has(r["supplier_name"], a.text) or r["supplier_id"].lower() == a.text.lower()})
        return {"source": source, "count": len(found), "suppliers": [{"id": i, "name": n} for i, n in found]}
    if a.command == "show":
        found = [r for r in lines if r["po_number"].lower() == a.po_number.lower()]
        if not found:
            return {"source": source, "found": False, "message": f"No order {a.po_number} in this file"}
        return {"source": source, "found": True, "totals": totals(found), "lines": [public(r) for r in found]}

    found, used = apply_filters(lines, a)
    source["filters"] = used
    result = {"source": source, **counts(found), "totals": totals(found)}
    suppliers = sorted({r["supplier_name"] for r in found})
    if a.supplier and len(suppliers) > 1:
        result["note"] = "The supplier text matches more than one supplier: " + ", ".join(suppliers)
    if a.command == "list":
        if a.limit < 1:
            raise UserError("--limit must be 1 or more")
        found.sort(key=lambda r: (-r["days_late"], r["delivery_date"], r["po_number"], int(r["line"])))
        result["shown"] = min(a.limit, len(found))
        result["rows"] = [public(r) for r in found[:a.limit]]
        return result
    groups = {}
    for r in found:
        groups.setdefault((r[GROUPS[a.by]], r["currency"]), []).append(r)
    rows = [{a.by: name, "currency": cur, **counts(g), **totals(g)[cur]} for (name, cur), g in groups.items()]
    if a.by == "order-month":
        rows.sort(key=lambda x: (x[a.by], x["currency"]))
    else:
        rows.sort(key=lambda x: (x["currency"], -Decimal(x["order_value"]), x[a.by]))
    result["by"] = a.by
    result["groups"] = rows
    return result


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise UserError(message)


def build_parser():
    common = Parser(add_help=False)
    common.add_argument("--data", default=str(DEFAULT_DATA))
    common.add_argument("--as-of", default=DEFAULT_AS_OF)
    filters = Parser(add_help=False)
    for name in ("supplier", "plant", "buyer", "category", "item", "ordered-from", "ordered-to", "due-from", "due-to"):
        filters.add_argument("--" + name)
    filters.add_argument("--approval", choices=["approved", "pending"])
    filters.add_argument("--status", choices=["open", "late", "received"])
    p = Parser(description="Read-only questions about a purchase order file")
    sub = p.add_subparsers(dest="command", required=True, parser_class=Parser)
    sub.add_parser("info", parents=[common])
    sub.add_parser("suppliers", parents=[common]).add_argument("--text")
    sub.add_parser("show", parents=[common]).add_argument("po_number")
    sub.add_parser("list", parents=[common, filters]).add_argument("--limit", type=int, default=20)
    sub.add_parser("summary", parents=[common, filters]).add_argument("--by", choices=list(GROUPS), required=True)
    return p


def main(argv=None):
    try:
        result, code = run(build_parser().parse_args(argv)), 0
    except UserError as e:
        result, code = {"error": str(e)}, 2
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return code


if __name__ == "__main__":
    sys.exit(main())
