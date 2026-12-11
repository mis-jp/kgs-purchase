# Customer Monitoring mobile API

Phone clients read one saved year of customer monitoring. A year is one of two sources, and the response says which:

| `recordSource` | Meaning | Stored in |
| --- | --- | --- |
| `CM` | Customer Product Report. Invoice lines for every branch. This is the source once that year has any product-report rows. | `cm_product_lines`, `cm_product_months` |
| `SO` | Completed sales orders. Used only when that year has no product-report rows. | `cm_orders`, `cm_order_lines`, `cm_customers`, `cm_sync_months` |

Each document also has `orderType`:

| `orderType` | Meaning |
| --- | --- |
| `SO` | Sales order |
| `CM` | Credit memo |
| other, such as `ND` | Kept as printed on the report |

`recordSource` is the year's source. `orderType` is the document. A CM year can contain both SO and CM documents.

On a CM year, `customerId` is the customer name folded to uppercase, and `customerName` keeps the spelling from the report. A detail lookup matches either spelling. On an SO year, `customerId` is the Acumatica customer id.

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

The signed-in user must be an admin, or a limited user who has the `customer-monitoring` module. Admins see every saved branch. A limited user only sees branches in that user's branch list. An account with no branches gets empty lists and `restricted: true` on the summary, not an error.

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

List routes echo the filters they applied in `data.filters`:

```json
{
  "year": 2026,
  "branch": ["TAC"],
  "month": "2026-03",
  "itemClass": ["Eco-Solvent"],
  "orderType": ["SO"],
  "q": "",
  "quiet": false,
  "family": "",
  "mode": "machines"
}
```

`data.options` is the picker data for that account and year.

| Field | Contents |
| --- | --- |
| `years` | 2021 through the current year |
| `branches` | Branch series in the saved year. On a CM year each row can include `branchName`, such as Tacloban for `TAC` |
| `months` | Twelve `YYYY-MM` slots with `orders`, `orderTotal`, `orderedQty` |
| `families` | Machine families in the current branch and month |
| `itemClasses` | On a CM year: `{ itemClass, lines, orderTotal }`. Empty on an SO year |
| `orderTypes` | `{ orderType, orders, orderTotal }` for the document codes in this year |

| Query | Applies to | Behavior |
| --- | --- | --- |
| `year` | All reads except one order and AI | Optional. Defaults to the current calendar year. Allowed years are 2021 through the current year. Anything else is `400` `Choose a year from the list.` |
| `branch` | Monitoring, orders, customer, machines, analysis, notifications | Optional comma-separated branch series, such as `TAC,BCD`. `TAC2611729` belongs to `TAC`. A number with no letters belongs to `UNASSIGNED`. Applied after the account's own branch access. Omit it to include every series that account can see. Changes totals, not only the list. |
| `month` | Same reads as `branch` | Optional `1`–`12` or `YYYY-MM` inside the requested year. A future-looking number such as `13`, or a month from another year, is `400` `Choose a month from 1 to 12.` Changes totals to that month. `options.months` still lists the whole year. |
| `itemClass` | Same reads as `branch` | Optional comma-separated item-class labels from the report, such as `Eco-Solvent,DTF Ink`. On a CM year this keeps only matching lines, so customer and invoice totals change. On an SO year the class list is empty and the filter does not change sales-order totals. |
| `orderType` | Same reads as `branch` | Optional comma-separated document codes. `SO` is a sales order. `CM` is a credit memo. `Credit Memo` is accepted and treated as `CM`. Other codes, such as `ND`, stay as printed. Omit it to include every document type. |
| `q` | Monitoring, orders, machines | Case-insensitive search. On customers it matches id and name. On CM orders it matches invoice ref, customer, product, item class, and order type. On SO orders it matches order number, id, and name. On machines it matches inventory id, name, and family, or the client when `mode` is `customers` or `supplies`. It narrows the list. Headline metrics stay on the other filters. |
| `quiet` | Monitoring | `1`, `true`, or `yes` keeps clients past the follow-up line. Metrics stay on the branch, month, class, and document filter. |
| `quietDays` | Monitoring, orders, customer, machines, analysis, notifications | `30`, `45`, `60`, or `90`. Anything else is `45`. This is the same control as Follow-up after on the web. |
| `family` | Machines | Exact family name, such as `Printer`. Other families drop out of the list. |
| `mode` | Machines | `machines` (default), `unsold`, `customers`, or `supplies`. Anything else is `400` `Choose a machine view: machines, unsold, customers, or supplies.` |
| `page` | Paged lists | Defaults to `1`. |
| `pageSize` | Paged lists | Defaults to `20`. Clamped to `1`–`50`. |
| `id` | Customer detail | Required. On a CM year this is the customer name. On an SO year this is the Acumatica customer id. |
| `nbr` | Order detail | Required invoice or order number, 1–40 letters, digits, or hyphens. |

On Sync, `month` is required and is the month to check. It is not the read filter above.

## Submodules

`GET /api/mobile/customer-monitoring/modules?year=&branch=&month=`

`data.submodules` lists every phone submodule, including the filters each one accepts. `data.ai` repeats the waiting AI status. `data.options` is the filter picker for the year.

| id | Method and path | What it is |
| --- | --- | --- |
| monitoring | `GET /api/mobile/customer-monitoring` | Totals, branches, months, classes, document types, and a page of clients |
| orders | `GET /api/mobile/customer-monitoring/orders` | Page of invoices or sales orders |
| customer | `GET /api/mobile/customer-monitoring/customer` | One client, machines bought, and documents |
| order | `GET /api/mobile/customer-monitoring/order` | One invoice or sales order and its lines |
| machines | `GET /api/mobile/customer-monitoring/machines` | Equipment list, unsold, per client, or supplies only |
| analysis | `GET /api/mobile/customer-monitoring/analysis` | Repeat clients, concentration, months, machines |
| ai | `GET /api/mobile/customer-monitoring/ai` | Waiting. No model is connected |
| notifications | `GET /api/mobile/customer-monitoring/notifications` | Sync, quiet clients, and unsold machines |
| sync | `POST /api/mobile/customer-monitoring/sync` | Check one month of the Customer Product Report and save it when it changed |

## Summary

`GET /api/mobile/customer-monitoring?year=&branch=&month=&itemClass=&orderType=&q=&quiet=&quietDays=&page=&pageSize=`

`data`:

| Field | Meaning |
| --- | --- |
| `year` | Number |
| `recordSource` | `CM` or `SO`. Empty when the account has no branch access |
| `syncedAt` | Latest saved month timestamp, or `""` when the year has never been saved |
| `restricted` | `true` when the account has no branch access |
| `filters` | The filters object above |
| `options` | Years, branches, months, families, item classes, and document types |
| `metrics` | `orders`, `customers`, `orderTotal`, `orderedQty`, `quietCustomers`, `quietDays`, `salesOrders`, `salesTotal`, `creditOrders`, `creditTotal` |
| `salespeople` | Every salesperson `{ name, salesperson, orders, customers, orderTotal, discountAmount }`, largest first. Empty on a sales-order year |
| `creators` | The same shape for the created-by column |
| `salespersonClients`, `creatorClients` | Clients under each name. A client amount is only that person’s lines |
| `peopleCoverage` | Named and blank line totals for both columns, plus the invoice-line total. Null on a sales-order year |
| `discount` | `{ discountAmount, discountedLines, orderTotal }` from `qty * unit price * discount percent / 100`. Zero on a sales-order year |
| `documents` | The same sales and credit pair as `metrics`, for this filter |
| `compare` | One earlier year with the same branch, month, and document filters: `{ year, orders, orderTotal, months, classesApplied, comparisonYears }`. `against` chooses the year. Allowed values are 2021 through the year before the one requested. Omit it and the previous year is used. `comparisonYears` lists every earlier year, including 2021. `classesApplied` is false when an item class is selected and that year is still the sales-order file. `null` when the requested year is 2021 |
| `branches` | `{ branchId, branchName, orders, customers, orderTotal, orderedQty }` sorted by amount. `branchName` is set on a CM year |
| `months` | Twelve slots `{ month: "YYYY-MM", orders, orderTotal, orderedQty, saved }`. `saved` is false when that month has no coverage row. A zero with `saved: false` is a missing month, not a quiet month |
| `coverage` | Saved months only: `{ month, orders, syncedAt }` |
| `machines` | `{ machines, sold, unsold, customers }` from the equipment catalog plus saved machine lines |
| `customers` | One page of customer cards |
| `page`, `pageSize`, `totalCount`, `hasMore` | Paging |

A customer card is:

```json
{
  "customerId": "KNOW WELL",
  "customerName": "Know Well",
  "branches": ["TAC"],
  "lastOrderDate": "2026-03-01",
  "daysSinceLastOrder": 12,
  "orders": 2,
  "orderTotal": 1000,
  "orderTypes": ["SO"],
  "quiet": false
}
```

`orderTypes` lists the document codes on that customer's saved rows, such as `SO` and `CM`. `quiet` is true when the last document is at least `quietDays` before the end of the requested year, or before today when the year is the current year. On a product-report year `customerId` is the customer name folded to uppercase, and `customerName` keeps the spelling from the report. A lookup matches either spelling. Display `customerName`.

## Orders

`GET /api/mobile/customer-monitoring/orders?year=&branch=&month=&itemClass=&orderType=&q=&page=&pageSize=`

`data`: `year`, `recordSource`, `filters`, `options`, `orders`, `page`, `pageSize`, `totalCount`, `hasMore`.

An order card is:

```json
{
  "orderType": "SO",
  "orderNbr": "TAC2611729",
  "date": "2026-12-08",
  "customerId": "KNOW WELL",
  "customerName": "Know Well",
  "branches": ["TAC"],
  "qty": 1,
  "amount": 1413
}
```

`orderType` `SO` is a sales order. `orderType` `CM` is a credit memo. `amount` is the report total, already net of discount, on a CM year.

## One customer

`GET /api/mobile/customer-monitoring/customer?id=Know%20Well&year=&branch=&month=&itemClass=&orderType=`

`id` is required. Missing id is `400` `Customer id is required.` A customer with no saved row in that year and filter is `404` `Customer was not found in this saved year.`

`data`:

| Field | Meaning |
| --- | --- |
| `recordSource` | `CM` or `SO` |
| `customer` | Customer card, plus `customerStatus` and `salespeople` |
| `machinesBought` | Up to 40: `{ inventoryId, name, family, qty, amount, lastDate }` |
| `machinesNotBought` | Count of catalog machines this client has not bought |
| `missingFamilies` | `{ family, count }` |
| `orders` | Up to 40 order cards, newest first |

`salespeople` is a comma-separated list from the product report. It is empty on an SO year.

## One order

`GET /api/mobile/customer-monitoring/order?nbr=TAC2611729`

`nbr` must match `^[A-Za-z0-9-]{1,40}$`. Otherwise `400` `Order number is not valid.` A number that has not been saved is `404` `This order is not saved yet.` This route does not take `year` or `branch`. A product-report invoice is preferred when the same number exists in both sources.

`data.order`:

```json
{
  "orderType": "SO",
  "orderNbr": "TAC2611729",
  "status": "Invoiced",
  "customerId": "KNOW WELL",
  "customerName": "Know Well",
  "date": "2026-12-08",
  "orderTotal": 1413,
  "orderedQty": 1,
  "description": "M21 Yellow (i3200)",
  "customerOrder": "",
  "branchId": "TAC",
  "branchName": "Tacloban",
  "salesperson": "Jastine Cabanza",
  "createdBy": "Jastine Cabanza",
  "lines": [
    {
      "inventoryId": "Eco-Solvent",
      "description": "M21 Yellow (i3200)",
      "itemClass": "Eco-Solvent",
      "branchId": "TAC",
      "branchName": "Tacloban",
      "warehouseId": "",
      "qty": 1,
      "unitPrice": 1570,
      "discountPercent": 10,
      "amount": 1413
    }
  ]
}
```

On a CM invoice, `inventoryId` and `itemClass` are the report item class, and `description` is the product. `amount` is the line total after discount. On an SO order, `inventoryId` is the stock id, `status` is the sales-order status, and `discountPercent`, `branchName`, `salesperson`, and `createdBy` are empty.

## Machines

`GET /api/mobile/customer-monitoring/machines?year=&branch=&month=&itemClass=&orderType=&family=&mode=&q=&page=&pageSize=`

`mode` chooses the rows:

| mode | Each row |
| --- | --- |
| `machines` | `{ inventoryId, name, family, customers, qty, amount, orders, lastDate, unlisted }` |
| `unsold` | Same card, only machines with no sale in this view |
| `customers` | `{ customerId, customerName, boughtCount, missingCount, qty, amount }` |
| `supplies` | Customer cards for clients who bought no machine |

`data` also includes `filters`, `options`, `metrics` (`machines`, `sold`, `unsold`, `customers`), `families`, `mode`, and the usual page fields. `families` is `{ family, machines, sold, qty, amount }`.

On a CM year, a machine line is a product whose item class maps to a known machine class, or whose product name matches equipment such as printer, laminator, plotter, or heat press. Item class and document type narrow those lines.

## Screen map

The phone uses the routes above. The web screen splits the same saved year into these pages. Build the phone the same way so the two stay aligned. Detail is a popout on the web, not a side panel. Open `customer` or `order` for that popout.

| Web page | Phone read |
| --- | --- |
| Summary | `GET /api/mobile/customer-monitoring`. Use `metrics`, `branches`, `months`, and `machines` for the cards. |
| Customers | The same summary route. `customers` is one page of outside clients. `quiet=1` with `quietDays` is the follow-up list. Use 30, 45, 60, or 90, the same choices as the web. |
| Orders | `GET /api/mobile/customer-monitoring/orders` |
| Machines | `GET /api/mobile/customer-monitoring/machines` with `mode` `machines`, `unsold`, `customers`, or `supplies` |
| Analysis, Overview | `GET /api/mobile/customer-monitoring/analysis`. Read `averageOrder`, `repeatCustomers`, `quietCustomers`, `bestMonth`. |
| Analysis, Rankings | The same analysis payload. Read `topCustomers` and `branches`. |
| Analysis, One customer | `GET /api/mobile/customer-monitoring/customer?id=` |
| Analysis, Months | The same analysis payload. Read `bestMonth` and `slowMonth`, plus `options.months`. |
| Analysis, Machines | The same analysis payload. Read `families`, `machinesSold`, `machinesUnsold`, `machineCount`, `suppliesOnly`. |
| Analysis, Supplies | Not a separate route. The web computes the gap in the browser from machine lines and supply purchases. The phone analysis field `suppliesOnly` is the count of clients who bought no machine. |
| Customer or order popout | `GET /api/mobile/customer-monitoring/customer?id=` or `GET /api/mobile/customer-monitoring/order?nbr=` |

Years in `options.years` are 2021 through the current calendar year.

A year with no saved product-report rows returns empty totals and `syncedAt` `""`. The workbooks for 2021 through 2026 can be imported with `scripts/import-customer-product-reports.mjs`. Until that import is saved, those years stay empty on both the web and the phone. Sync from the phone checks one month in Acumatica. It does not read the Excel files.

## Analysis

`GET /api/mobile/customer-monitoring/analysis?year=&branch=&month=&itemClass=&orderType=`

One response covers Overview, Rankings, Months, and Machines. The phone should show one of those pages at a time, the same way the web does. `data.recordSource` is `CM` or `SO`. `data.analysis` is `null` until the year has been saved. After that it is:

| Field | Meaning |
| --- | --- |
| `averageOrder` | Customer sales divided by customer documents. Our companies are left out, the same way the web book does it |
| `repeatCustomers`, `oneTimeCustomers` | Outside clients with 2 or more documents, and outside clients with one |
| `repeatShare`, `topShare` | Fractions of outside sales, from 0 to 1 |
| `quietDays` | The follow-up line used for `quietCustomers` |
| `topCustomers` | Up to 8: `{ customerId, customerName, orders, orderTotal, share }` |
| `bestMonth`, `slowMonth` | `{ month, orders, orderTotal, orderedQty }` or `null`. Months with no documents are skipped |
| `quietCustomers`, `quietShare` | Outside clients with no document in the last `quietDays` |
| `branches` | Up to 6 branch totals |
| `families` | Up to 8 machine families |
| `machinesSold`, `machinesUnsold`, `machineCount` | Equipment in this filter |
| `suppliesOnly` | Clients who bought no machine |

The response also includes `filters`, `options`, `salespeople`, `discount`, `documents`, and `compare`. Those four match the summary route. `averageOrder` and `repeatShare` match the web book: outside customers only.

`GET /api/mobile/customer-monitoring/order?nbr=` returns 404 when the invoice is missing or its branch is outside the account. The same check is on the web order route. `POST /api/mobile/customer-monitoring/sync` is limited to an admin, or a session with no local user. A limited user receives `403` `Only an admin can sync the Customer Product Report.`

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

`GET /api/mobile/customer-monitoring/notifications?year=&branch=&month=&itemClass=&orderType=`

`data` includes `recordSource` and `filters`. Branch, month, item class, and document type change the quiet clients and the unsold-machine count. The missing-month notice still looks at the whole saved year.

`data`: `{ year, recordSource, filters, count, notifications }`. Build the list in this order:

1. If `syncedAt` is empty: one `sync` / `warning` item, `{ id, type, severity, title, message, year }`. Title is `{year} is not saved`.
2. If the year is saved and any month from January through the last started month is missing: one `sync` / `info` item. `message` is the missing `YYYY-MM` values joined by comma. `count` is how many are missing. Past years go through December. The current year stops at the current month.
3. If any client is quiet: one `quiet` / `warning` summary with `count`, then up to 20 `quiet_customer` / `warning` rows. Each row has `customerId`, `daysSinceLastOrder`, `title` (name or id), and `message`.
4. If the machine catalog count is greater than 0: one `machines` / `info` item. `count` is how many catalog machines have no sale in this view. `message` is `{unsold} of {machineCount} machines have no completed sale in this view.`

There is no push channel. The phone polls this route.

## Sync one month

`POST /api/mobile/customer-monitoring/sync?year=&month=`

`month` is `1`–`12` and cannot be a month that has not started. A future month, or a missing month, is `400` `Choose a month that has already started.` A bad year is `400` `Choose a year from the list.`

This call downloads the Customer Product Report for that month from Acumatica and compares it with the saved month. It does not sync the rest of the year. To fill a year, call it once per month, newest first. Each call can take several minutes. The route allows up to 300 seconds.

Success `data`:

```json
{
  "month": "2026-12",
  "changed": true,
  "lines": 1200,
  "previousLines": 1100,
  "orders": 340,
  "names": 0,
  "syncedAt": "2026-12-09T01:00:00.000Z"
}
```

`lines` is the product-report row count. `orders` is the invoice count. `changed` is false when the month already matches, or when Acumatica returns no rows and a saved month was left in place. In that empty case, `message` is `The Customer Product Report returned no rows, so the saved month was left in place.`

If Acumatica rejects the login, the route returns that error's status and message. Any other failure is `502` with the thrown message, or `Could not check the Customer Product Report.` when there is no message.

After a changed month, read the summary again. A year that gains its first product-report rows switches `recordSource` from `SO` to `CM`.

## Web API

The web screen uses these routes. They use the same sign-in cookie or bearer token. Success is the JSON body itself, without the mobile `{ success, data }` envelope. Errors are `{ "message": "..." }`.

| Path | Filters |
| --- | --- |
| `GET /api/customer-monitoring?view=board` | `year`, `branch`, `months`, `itemClass`, `orderType`. Returns customers, metrics, branches, months, `itemClasses`, `orderTypes`, and `recordSource` |
| `GET /api/customer-monitoring?view=orders` | Same filters, plus `q`, `page`, `pageSize` |
| `GET /api/customer-monitoring?view=customer&id=` | Same filters. One customer, invoices, lines, and salespeople |
| `GET /api/customer-monitoring/order?nbr=` | One invoice or sales order, including price, discount, item class, branch, salesperson, and created by |
| `POST /api/customer-monitoring/sync` | `year`, `month`. Same write as the phone sync, without the `success` wrapper |
