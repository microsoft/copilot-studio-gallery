# Columns and meanings

One row is one line of a purchase order. An order can have several lines.

| Column | Meaning |
|---|---|
| `po_number`, `line` | Order number and line number |
| `order_date` | Day the order was made, like 2026-11-30 |
| `supplier_id`, `supplier_name` | Supplier |
| `plant`, `buyer` | Who the goods are for, and who ordered them |
| `item`, `category` | What was ordered |
| `quantity`, `unit`, `unit_price`, `currency` | How much, and the price for one unit |
| `delivery_date` | Day the goods should arrive |
| `received_quantity` | How much has arrived |
| `approval` | `approved` or `pending` |

Calculated by the script:

| Word | Meaning |
|---|---|
| `order_value` | quantity x unit price, for each line |
| `open_value` | quantity still to come x unit price |
| `received` | everything has arrived |
| `open` | not everything has arrived. With `--status open` this includes the late lines |
| `late` | not everything has arrived and the delivery date is before the as-of date |

## Use your own data

Replace `assets/purchase_orders.csv` with your own export. Keep the column names. Then change the as-of date: `DEFAULT_AS_OF` at the top of `scripts/po_query.py`, and the date in `SKILL.md`.
