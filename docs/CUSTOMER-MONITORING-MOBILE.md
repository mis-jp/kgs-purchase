# Customer Monitoring mobile API

Phone clients read the saved sales-order year and can sync one month at a time. The data lives in MySQL (`cm_orders`, `cm_order_lines`, `cm_customers`, `cm_sync_months`). Nothing is returned until that year has been synced. Completed sales orders are type `SO` only.

Paths below are relative to the app origin. Local development is `http://localhost:3002`. In production, prefix every path with `NEXT_PUBLIC_BASE_PATH` when that value is set (often `/kgs-purchase`).

## Sign in

`POST /api/auth/login`

```json
{ "username": "the-app-user", "password": "the-app-password" }
```

Success `200`:

```json
{
  "success": true,
  "sessionId": "session-token",
  "authType": "local",
  "user": {}
}
```

The response also sets the `acu_session` cookie. A phone app should keep `sessionId` and send it on every later call:

```http
Authorization: Bearer <sessionId>
```

The cookie works too when the request is same-origin. If both are sent, the cookie is the one the server uses.

The signed-in user must be an admin, or a limited user who has the `customer-monitoring` module. Admins see every saved order. A limited user only sees orders whose saved branch id is in that user's branch list. An account with no branches gets empty lists and `restricted: true` on the summary, not an error.

## Envelope

Every route under `/api/mobile/customer-monitoring` answers:

- `OPTIONS` → `204` with CORS `Access-Control-Allow-Origin: *`, headers `Content-Type, Authorization`, methods `GET, POST, OPTIONS`.
- Success → `{ "success": true, "data": { } }`
- Failure from the route → `{ "success": false, "message": "..." }`

Status codes from these routes: `400` bad query, `404` missing saved row, `502` server or database failure. Sync can also return `401` when Acumatica is not signed in.

The sign-in gate runs before the route. It does not add the CORS headers above.

| Status | Body | When |
| --- | --- | --- |
| 401 | `{ "success": false, "message": "Sign in required." }` | No cookie and no bearer token |
| 401 | `{ "success": false, "message": "Unauthorized" }` | Token is not a known session |
| 403 | `{ "message": "This account does not have access to that module." }` | Signed in, but this module is not granted. There is no `success` field. |

## Filters

Every list route echoes the filters it applied in `data.filters`:

```json
{
  "year": 2026,
  "branch": ["BCD"],
  "month": "2026-03",
  "q": "",
  "quiet": false,
  "family": "",
  "mode": "machines"
}
```

`data.options` is the picker data for that account and year: `years` (2021 through the current year), `branches` (every order-number series in the saved year), `months` (twelve `YYYY-MM` slots with `orders`, `orderTotal`, `orderedQty`), and `families` (machine families in the current branch and month).

| Query | Applies to | Behavior |
| --- | --- | --- |
| `year` | All reads except one order and AI | Optional. Defaults to the current calendar year. Allowed years are 2021 through the current year. Anything else is `400` `Choose a year from the list.` |
| `branch` | Monitoring, orders, customer, machines, analysis, notifications | Optional comma-separated order-number series, such as `BCD,BOH`. `BCD2600001` belongs to `BCD`. A number with no letters belongs to `UNASSIGNED`. Applied after the account's own branch access. Omit it to include every series that account can see. Changes totals, not only the list. |
| `month` | Same reads as `branch` | Optional `1`–`12` or `YYYY-MM` inside the requested year. A future-looking number such as `13`, or a month from another year, is `400` `Choose a month from 1 to 12.` Changes totals to that month. `options.months` still lists the whole year. |
| `q` | Monitoring, orders, machines | Case-insensitive search. On customers it matches id and name. On orders it matches order number, id, and name. On machines it matches inventory id, name, and family, or the client when `mode` is `customers` or `supplies`. It narrows the list. Headline metrics stay on the year, branch, and month. |
| `quiet` | Monitoring, orders | `1`, `true`, or `yes` keeps clients whose last completed order is more than 45 days before the end of the year (or before today when the year is the current year). Orders then include only those clients. Metrics stay the full branch and month. |
| `family` | Machines | Exact family name, such as `Printer`. Other families drop out of the list. |
| `mode` | Machines | `machines` (default), `unsold`, `customers`, or `supplies`. Anything else is `400` `Choose a machine view: machines, unsold, customers, or supplies.` |
| `page` | Paged lists | Defaults to `1`. |
| `pageSize` | Paged lists | Defaults to `20`. Clamped to `1`–`50`. |
| `id` | Customer detail | Required customer id. |
| `nbr` | Order detail | Required order number. |

On Sync, `month` is required and is the month to write. It is not the read filter above.

## Submodules

`GET /api/mobile/customer-monitoring/modules?year=&branch=&month=`

`data.submodules` lists every phone submodule. `data.ai` repeats the waiting AI status. `data.options` is the filter picker for the year.

| id | Method and path | What it is |
| --- | --- | --- |
| monitoring | `GET /api/mobile/customer-monitoring` | Totals, branches, months, and a page of clients |
| orders | `GET /api/mobile/customer-monitoring/orders` | Page of completed sales orders |
| customer | `GET /api/mobile/customer-monitoring/customer` | One client, machines bought, and orders |
| order | `GET /api/mobile/customer-monitoring/order` | One saved sales order and its lines |
| machines | `GET /api/mobile/customer-monitoring/machines` | Equipment list, unsold, per client, or supplies only |
| analysis | `GET /api/mobile/customer-monitoring/analysis` | Repeat clients, concentration, months, machines |
| ai | `GET /api/mobile/customer-monitoring/ai` | Waiting. No model is connected |
| notifications | `GET /api/mobile/customer-monitoring/notifications` | Sync, quiet clients, and unsold machines |
| sync | `POST /api/mobile/customer-monitoring/sync` | Save one month from Acumatica |

The same submodules exist on the web screen: Customers, Orders, No recent order, Machines, Analysis, and AI. The web JSON routes are listed at the end of this file.

## Summary

`GET /api/mobile/customer-monitoring?year=&branch=&month=&q=&quiet=&page=&pageSize=`

`data`:

| Field | Meaning |
| --- | --- |
| `year` | Number |
| `syncedAt` | Latest saved month timestamp, or `""` when the year has never been synced |
| `restricted` | `true` when the account has no branch access |
| `filters` | The filters object above |
| `options` | Years, branches, months, and families for the pickers |
| `metrics` | `orders`, `customers`, `orderTotal`, `orderedQty`, `quietCustomers` |
| `branches` | `{ branchId, orders, customers, orderTotal, orderedQty }` sorted by amount |
| `months` | Twelve slots `{ month: "YYYY-MM", orders, orderTotal, orderedQty }` |
| `coverage` | Saved months only: `{ month, orders, syncedAt }` |
| `machines` | `{ machines, sold, unsold, customers }` from the equipment catalog plus saved machine lines |
| `customers` | One page of customer cards |
| `page`, `pageSize`, `totalCount`, `hasMore` | Paging |

`q` matches customer id and customer name. `quiet=1` returns only clients with no recent order. `branch` and `month` change `metrics` as well as the list.

A customer card is:

```json
{
  "customerId": "C0001",
  "customerName": "Name or empty",
  "branches": ["BCD"],
  "lastOrderDate": "2026-03-01",
  "daysSinceLastOrder": 260,
  "orders": 2,
  "orderTotal": 1000,
  "quiet": true
}
```

`quiet` is true when the last completed order is more than 45 days before the end of the requested year, or before today when the year is the current year.

## Orders

`GET /api/mobile/customer-monitoring/orders?year=&branch=&month=&q=&quiet=&page=&pageSize=`

`data`: `year`, `filters`, `options`, `orders`, `page`, `pageSize`, `totalCount`, `hasMore`.

`q` matches order number, customer id, and customer name. `quiet=1` keeps orders for clients with no recent order.

An order card is:

```json
{
  "orderType": "SO",
  "orderNbr": "BCD2600001",
  "date": "2026-03-01",
  "customerId": "C0001",
  "customerName": "Name or empty",
  "branches": ["BCD"],
  "qty": 1,
  "amount": 800
}
```

## One customer

`GET /api/mobile/customer-monitoring/customer?id=C0001&year=&branch=&month=`

`id` is required. Missing id is `400` `Customer id is required.` A customer with no saved order in that year and branch filter is `404` `Customer was not found in this saved year.`

`data`:

| Field | Meaning |
| --- | --- |
| `customer` | Customer card plus `customerStatus` |
| `machinesBought` | Up to 40: `{ inventoryId, name, family, qty, amount, lastDate }` |
| `machinesNotBought` | Count of catalog machines this client has not bought |
| `missingFamilies` | `{ family, count }` |
| `orders` | Up to 40 order cards, newest first |

## One order

`GET /api/mobile/customer-monitoring/order?nbr=BCD2600001`

`nbr` must match `^[A-Za-z0-9-]{1,20}$`. Otherwise `400` `Order number is not valid.` An order that has not been synced is `404` `This order is not saved yet.` This route does not take `year` or `branch`.

`data.order`:

```json
{
  "orderType": "SO",
  "orderNbr": "BCD2600001",
  "status": "Completed",
  "customerId": "C0001",
  "date": "2026-03-01",
  "orderTotal": 800,
  "orderedQty": 1,
  "description": "",
  "customerOrder": "",
  "branchId": "BCD",
  "lines": [
    {
      "inventoryId": "SKU",
      "description": "",
      "branchId": "",
      "warehouseId": "",
      "qty": 1,
      "unitPrice": 800,
      "amount": 800
    }
  ]
}
```

## Machines

`GET /api/mobile/customer-monitoring/machines?year=&branch=&month=&family=&mode=&q=&page=&pageSize=`

`mode` chooses the rows:

| mode | Each row |
| --- | --- |
| `machines` | `{ inventoryId, name, family, customers, qty, amount, orders, lastDate, unlisted }` |
| `unsold` | Same card, only machines with no sale in this view |
| `customers` | `{ customerId, customerName, boughtCount, missingCount, qty, amount }` |
| `supplies` | Customer cards for clients who bought no machine |

`data` also includes `filters`, `options`, `metrics` (`machines`, `sold`, `unsold`, `customers`), `families`, `mode`, and the usual page fields. `families` is `{ family, machines, sold, qty, amount }`.

## Analysis

`GET /api/mobile/customer-monitoring/analysis?year=&branch=&month=`

`data.analysis` is `null` until the year has been synced. After that it is:

| Field | Meaning |
| --- | --- |
| `averageOrder` | Amount divided by completed orders in this filter |
| `repeatCustomers`, `oneTimeCustomers` | Clients with 2 or more orders, and clients with one |
| `repeatShare`, `topShare` | Fractions from 0 to 1 |
| `topCustomers` | Up to 5: `{ customerId, customerName, orders, orderTotal, share }` |
| `bestMonth`, `slowMonth` | `{ month, orders, orderTotal, orderedQty }` or `null` |
| `quietCustomers`, `quietShare` | Clients with no order in the last 45 days |
| `branches` | Up to 6 branch totals |
| `families` | Up to 8 machine families |
| `machinesSold`, `machinesUnsold`, `machineCount` | Equipment in this filter |
| `suppliesOnly` | Clients who bought no machine |

`branch` and `month` change this analysis. The response also includes `filters` and `options`.

## AI

`GET /api/mobile/customer-monitoring/ai`

No year or filters. This submodule is waiting and does not call a model.

```json
{
  "id": "ai",
  "label": "AI",
  "status": "waiting",
  "connected": false,
  "message": "This submodule is ready and waiting. It is not connected yet.",
  "sections": [
    { "id": "questions", "label": "Questions", "message": "Waiting. Ask about customers, branches, or a year once this is connected." },
    { "id": "drafts", "label": "Drafts", "message": "Waiting. Summaries and follow-ups will be written here." },
    { "id": "prompts", "label": "Saved prompts", "message": "Waiting. Prompts you want to reuse will be listed here." }
  ]
}
```

## Notifications

`GET /api/mobile/customer-monitoring/notifications?year=&branch=&month=`

`data` also includes `filters`. `branch` and `month` change the quiet clients and the unsold-machine count. The missing-month notice still looks at the whole saved year.

`data`: `{ year, filters, count, notifications }`. Build the list in this order:

1. If `syncedAt` is empty: one `sync` / `warning` item, `{ id, type, severity, title, message, year }`. Title is `{year} is not saved`.
2. If the year is saved and any month from January through the last started month is missing: one `sync` / `info` item. `message` is the missing `YYYY-MM` values joined by comma. `count` is how many are missing. Past years go through December. The current year stops at the current month.
3. If any client is quiet: one `quiet` / `warning` summary with `count`, then up to 20 `quiet_customer` / `warning` rows. Each row has `customerId`, `daysSinceLastOrder`, `title` (name or id), and `message`.
4. If the machine catalog count is greater than 0: one `machines` / `info` item. `count` is how many catalog machines have no sale in this view. `message` is `{unsold} of {machineCount} machines have no completed sale in this view.`

There is no push channel. The phone polls this route.

## Sync one month

`POST /api/mobile/customer-monitoring/sync?year=&month=`

`month` is `1`–`12` and cannot be a month that has not started. A future month, or a missing month, is `400` `Choose a month that has already started.` A bad year is `400` `Choose a year from the list.`

This call reads completed `SO` orders for that month from Acumatica and replaces that month in MySQL. It does not sync the rest of the year. To fill a year, call it once per month, newest first. Each call can take several minutes. The route allows up to 300 seconds.

Success `data` is the saved month, not the whole year:

```json
{
  "month": "2026-11",
  "orders": 12,
  "lines": 40,
  "names": 3,
  "syncedAt": "2026-11-27T02:00:00.000Z"
}
```

`orders` and `lines` are counts. `names` is how many missing client names were filled on this call.

Failure messages:

| Status | Message |
| --- | --- |
| 401 | `Acumatica is not signed in. Check the API user in .env and try again.` |
| 502 | The thrown error message, or `Could not sync this month.` |

After a successful month, read the summary and notifications again. They change only for months that have been saved.

## Web API

The web screen uses these routes. They use the same sign-in cookie or bearer token. Success is the JSON body itself, without the mobile `{ success, data }` envelope. Errors are `{ "message": "..." }`.

| Path | Filters |
| --- | --- |
| `GET /api/customer-monitoring` | `year`, `branch`, `month`, `q`, `quiet`. Returns `orders`, `names`, `coverage`, `syncedAt`, `filters`, `submodules` |
| `GET /api/customer-monitoring/lines` | `year`, `month`, `branch`. Machine lines for Machines and Analysis |
| `GET /api/customer-monitoring/machines` | Catalog only |
| `GET /api/customer-monitoring/order?nbr=` | One saved order |
| `GET /api/customer-monitoring/analysis` | `year`, `branch`, `month`. Same analysis object as the phone |
| `GET /api/customer-monitoring/ai` | Waiting status. No model |
| `GET /api/customer-monitoring/modules` | `year`, `branch`, `month`. Lists `submodules` and `options` |
| `POST /api/customer-monitoring/sync` | `year`, `month`. Same write as the phone sync, without the `success` wrapper |

`GET /api/customer-monitoring/modules` is the web list. `GET /api/mobile/customer-monitoring/modules` is the phone list.
