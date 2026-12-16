# Customer Monitoring & Analysis

The **Customer Monitoring & Analysis** module reads a saved year of customer sales from MySQL and turns it into customers, documents, machines, supply gaps, and a written analysis.

The screen is `/customer-monitoring`. The module id is `customer-monitoring`. An admin, a user with all branches, or a session that has no local user sees every saved row that account may see. A limited user sees only the branch ids assigned to that account. If the branch lookup throws, the request is treated as all branches.

A year uses one source. `recordSource` on the board says which one:

| `recordSource` | When | What a row is |
| --- | --- | --- |
| `CM` | `cm_product_lines` has any row in that year | One Customer Product Report line. Customers are grouped by name. Documents include sales orders (`SO`) and credit memos (`CM`). |
| `SO` | That year has no product-report rows | One completed Acumatica sales order in `cm_orders`. |

Nothing on the page is live from Acumatica until someone presses **Sync** or a workbook has been imported. Sync checks one month of the Customer Product Report and writes it only when the month changed. A month with no saved mark is missing from coverage.

Phone clients use the same saved tables through `/api/mobile/customer-monitoring`. That contract is also written in [CUSTOMER-MONITORING-MOBILE.md](./CUSTOMER-MONITORING-MOBILE.md).

Local development origin is `http://localhost:3002`. In production, prefix every path with `NEXT_PUBLIC_BASE_PATH` when that value is set (often `/kgs-purchase`).

## What a completed sales order is

Only sales orders that match all of these are kept:

| Rule | Value |
| --- | --- |
| Entity | Acumatica `SalesOrder` |
| Order type | `SO` |
| Status | `Completed` |
| Date | Inside the month being synced, Philippines offset `+08:00` |
| Years allowed | 2021 through the current calendar year |

A future month cannot be synced. For the current year, the last allowed month is the month that has already started. A past year can be synced through December.

The branch on a saved order is the letter series at the start of the order number. `BCD2600001` belongs to `BCD`. A number with no letters belongs to `UNASSIGNED`.

## End-to-end process

```text
Acumatica SalesOrder (Status = Completed, OrderType = SO)
        │
        │  POST /api/customer-monitoring/sync?year=&month=
        │  one month, pages of 200 headers
        ▼
MySQL  cm_orders          order headers
       cm_sync_months      mark that this month was saved
       cm_customers        name and status for customers that had no name yet
        │
        │  optional: node scripts/sync-cm-customers.mjs
        ▼
       cm_customers        also class, email, and phone
        │
        ▼
Web page and APIs read MySQL only
        │
        ├── Customers, orders, months, branches, quiet accounts
        ├── One customer profile
        ├── One order and its saved lines
        ├── Machine catalog vs saved machine lines
        ├── Ink, parts, and media, and the gaps those machines imply
        └── Analysis written from those totals
```

### 1. Sign in

The page and every API under `/api/customer-monitoring` and `/api/mobile/customer-monitoring` require a signed-in session.

`POST /api/auth/login`

```json
{ "username": "the-app-user", "password": "the-app-password" }
```

Success sets the `acu_session` cookie and returns `sessionId`. The web page sends the cookie through `fetchWithAuth`. A phone app sends:

```http
Authorization: Bearer <sessionId>
```

If both are sent, the cookie is the one the server uses.

The account must be allowed to open this module. Admins are allowed. A limited user must have `customer-monitoring` in the account’s module list. That check is separate from branch access. An account that may open the module but has no branches gets empty lists and `restricted: true`. That is not an error.

**Sync year** is limited to an admin, or a session with no local user. A limited user does not see the button, and the route answers `403` `Only an admin can sync the Customer Product Report.` Sync writes the shared MySQL tables, so one admin’s sync changes the year for every account. The button is disabled only while the first load has not returned, or while a sync is already running.

| Status | When |
| --- | --- |
| 401 | No cookie and no bearer token, or the token is not a known session |
| 403 | Signed in, but this module is not granted |

### 2. Sync one month from Acumatica

`POST /api/customer-monitoring/sync?year=2026&month=11`

The web **Sync** button does this itself, newest month first, down to January. Each call is allowed up to 300 seconds. A full year is twelve calls.

For that month the server:

1. Clears the in-memory cache for the year.
2. Signs in to Acumatica with the system API user (`withAcumaticaCredential`, label `CustomerProductReport`).
3. Posts the Customer Product Report generic inquiry for the first through the last day of the month and reads the Excel workbook.
4. Leaves the saved month in place when Acumatica returns no rows and that month already has rows, or when the row count and total match the saved fingerprint.
5. Otherwise replaces `cm_product_lines` for those dates and rewrites `cm_product_months`.
6. Clears the year cache again.

The download goes to `{ACUMATICA_BASE_URL}/ERP/Export/GenInqExcelQuery.axd`. The company is `ACUMATICA_COMPANY`, then `ACU_COMPANY`, then `KGSC`. Each saved line keeps the branch name, the branch code from the invoice prefix, the document type, the customer name, the product, the unit price, the quantity, the discount, the item class, the line total, the salesperson, and who created it.

A year of workbooks can also be loaded offline:

```bash
node scripts/import-customer-product-reports.mjs
```

The script reads `data/customer-product-reports/` and does not commit the `.xlsx` files.

Success body when the month changed (no `{ success, data }` wrapper on the web route):

```json
{
  "month": "2026-11",
  "changed": true,
  "lines": 1200,
  "previousLines": 1100,
  "orders": 340,
  "names": 0,
  "syncedAt": "2026-11-27T02:00:00.000Z"
}
```

`lines` is the product-report row count. `orders` is the invoice count. `changed` is false when the month already matches, or when Acumatica returns no rows and a saved month was left in place.

| Status | Message |
| --- | --- |
| 400 | `Choose a year from the list.` |
| 400 | `Choose a month that has already started.` |
| 401 | Acumatica rejected the login. |
| 502 | The thrown error, or `Could not check the Customer Product Report.` |

The phone uses the same write: `POST /api/mobile/customer-monitoring/sync?year=&month=`. Its success body is wrapped as `{ "success": true, "data": { ... } }`.

### What sync stores, and what it does not

The live sync writes Customer Product Report lines into `cm_product_lines` and the month mark into `cm_product_months`. It does not write `cm_orders`, `cm_order_lines`, or `cm_customers`.

Once a year has any product-report row, the page, the phone API, machine lines, and supply lines read that table. `cm_orders` remains the source only for a year that has no product-report rows. `view=full` still reads `cm_orders`.

Two Acumatica helpers exist for lines and are not called by this sync:

| Method | What it asks Acumatica for |
| --- | --- |
| `fetchCompletedSalesOrderLines` | Completed SO for a date range, `$expand=Details`, page size 40. Returns inventory id, description, qty, amount, and the branch from the order number. |
| `fetchCompletedSalesOrderSnapshot` | Same filter, plus line branch, warehouse, unit price, and amount. This is the shape `replaceCustomerMonitoringMonth` can store in `cm_order_lines`. |
| `fetchSalesOrderDetail` | One `SO` by order number, with lines. Not used by the order screen. The screen reads the saved row. |
| `fetchCompletedSalesOrders` | A whole year, month by month, using the header page. The screen does not call this. Sync is one month per request. |

`mapCompletedSalesOrder` can split one order across the branches on its lines when `Details` are present. A single-branch order keeps the header `OrderTotal`. A mixed order is split by line amount so the branch pieces add back to that total. The live sync never receives `Details`, so the saved branch is only the order-number prefix, and the whole header total sits on that one branch.

### 3. Customer names, class, email, and phone

The product-report sync stores the customer name on each line. It does not look up Acumatica customer ids. On that year the profile shows the salesperson from the report and leaves class, email, and phone empty.

The older sales-order tables can still hold a customer record. A missing name for that path is loaded with:

```text
GET {ACUMATICA}/Customer?$top=1
    &$select=CustomerID,CustomerName,Status
    &$filter=CustomerID eq '{id}'
```

That write stores id, name, and status. It does not store class, email, or phone, and it does not clear them. A later sync leaves class, email, and phone already saved by the script. A blank name or status from Acumatica does not wipe a name or status already stored. A lookup that fails for one id is skipped. The month is still saved.

`GET /api/customer-monitoring/names?ids=C0001,C0002` does the same lookup for up to 20 ids, four at a time, and returns `{ names: { "C0001": { customerId, customerName, customerStatus } } }`. It does not write MySQL. The page does not call this route.

Class, email, and phone are filled by the offline script:

```bash
node scripts/sync-cm-customers.mjs
```

The script signs in with the Acumatica user in `.env`, pages every `Customer` (`$top=200`), and upserts `customer_name`, `customer_status`, `customer_class`, `email`, and `phone`. It prefers `MainContact/Email` and `MainContact/Phone1` (then `Phone2`). If the contact expand is rejected, it saves name and class only. It prints counts and does not print customer records.

On a sales-order year the customer profile reads class, email, and phone from `cm_customers`. Until this script has run, those fields stay empty and the profile says the contact is not saved.

### 4. The page reads the saved year

Opening `/customer-monitoring` loads four reads, all from MySQL. The page does not call `/analysis`, `/ai`, `/modules`, or `/names`.

| Call | When it runs | Used for |
| --- | --- | --- |
| `GET /api/customer-monitoring?year=&view=board&branch=&months=&itemClass=&orderType=` | Year, branch, months, item class, or document type change, and again after sync | Headline totals, customers, house accounts, branches, months, item classes, document types, coverage |
| `GET /api/customer-monitoring/machines` | Once per visit | Equipment catalog. A failed catalog call leaves the list empty and shows no error |
| `GET /api/customer-monitoring/lines?year=` | Year change, and again after sync | Every saved machine line for that year. Branch, month, item class, and document type are filtered in the browser |
| `GET /api/customer-monitoring/supplies?year=` | Year change, and again after sync | Every supply-class purchase for that year. Branch, month, item class, and document type are filtered in the browser |

The lines and supplies calls do not send `branch`, `month`, `itemClass`, or `orderType`. Changing those filters does not ask the server for them again. Each line includes `orderType`, and the page keeps a line only when that document matches the selection.

The **Orders** tab calls `view=orders`. Search on that tab waits 250ms, then refetches. Page size is 25. Opening a customer calls `view=customer` when the Analysis **One customer** page is open or when the customer popout is open. Opening an order calls `/api/customer-monitoring/order`.

Analysis, the book brief, the machine board, the supply gap, and the on-page question box are computed in the browser from those payloads. They do not call a model.

**Sync year** walks every started month of the selected year, newest first. The first month that fails stops the walk. The page reloads the saved year either way, including the months that did save.

## Screen

Words on this screen:

| Words | Meaning |
| --- | --- |
| Customer sales | Invoices whose customer is not one of our companies. The saved field is still `outsideSales`. |
| Our companies | Invoices billed to our own companies. This is not a selling location. The saved field is still `houseSales`. |
| Completed sales | Customer sales plus our companies. The overview prints the addition. |
| Selling branch | The branch on the invoice, such as `BCD` or `MNL`. These amounts split the same completed sales. They are not added to customer sales or to our companies. |
| Salesperson | The salesperson column on the Customer Product Report. |
| Created by | The created-by column on the same report. Adding it to a salesperson total counts the same invoices twice. |

Tabs:

| Tab | What it shows |
| --- | --- |
| Summary | The sales, customer, and equipment cards. A card opens the list it names. |
| Customers | One line of totals, then the list filters, then customers. Default sort is largest sales first. Each row includes salesperson and created by. Opening a row opens the customer popout. Our companies are not rows here. |
| Orders | One line of totals, then saved documents, newest first, 25 per page. On a product-report year these are invoices. Each row and each line includes salesperson and created by. Search matches the document number, customer, product, item class, document type, salesperson, and created by. Opening a row opens the order popout. |
| Salesperson | Salesperson and created by as tables. Each row is a name, with sales, share of that column, share of invoice lines, clients, orders, average order, customer sales, and our companies. Open a row for the clients under that name. Search matches the person or a client. |
| Machines | Catalog compared with machine lines. Modes are Catalog, By client, Not sold, and Supplies only. Family narrows the list. Page size is 25. Opening a client opens a popout of machines bought and not bought. |
| Analysis | One page at a time: Overview, Rankings, People, Months, Machines, Supplies. People ranks salesperson and created by and lists the clients under each name. |

Filters on the page:

| Filter | Effect |
| --- | --- |
| Year | 2021 through the current year. On Analysis, check more years to compare them with the year the totals use. On the other tabs, one year is selected. |
| Branch | One or more branch codes. On a product-report year this is the selling branch, such as `TAC` for Tacloban. Empty means every branch this account can see. Changes totals, not only the list. |
| Months | One or more months. The page sends `01` through `12`. The API also accepts `YYYY-MM` inside the year, or a comma-separated list. Empty means the whole year. |
| Item class | Labels from the report, such as `Eco-Solvent`. Empty means every class. On a product-report year this changes totals. On a sales-order year the class list is empty. |
| Document | `SO`, `CM`, and any other code printed on the report. Empty means every document type. |
| Search | Matches customer names across every saved year and selling branch, and lists them in a dropdown. Choosing a result clears the branch and month filters and opens that customer. On Orders, the same text also narrows the invoice list. |
| Follow-up after | Customers, and the Analysis pages Overview, Rankings, and One customer. 30, 45, 60, or 90 days. Default is 45. This is a browser choice. It does not change the API. |
| Customer group | All, Follow-up, Stopped returning, Repeat buyers, One-time. |
| In the latest month | Last order falls in the latest month that has orders in this selection, or it does not. |
| Branch series span | One series, or more than one. |
| Equipment | Bought a machine on the saved lines, or no machine. Applied only after machine lines have loaded. If those lines fail, the filter is not applied. |
| Account status | Shown when the selection has more than one saved status. |
| Supplies | Chosen from a Summary card. It opens the Analysis Supplies page and sets ink, parts, or film, paper, and powder on that page. |

Clear filters keeps the selected year. It clears the branch, the months, the item class, the document type, and the list choices above.

The status line’s order count is the whole year the account can see. It ignores the branch and month filters. The cards use the filtered selection. A warning appears when a started month in the view has no saved mark. Future months are not called missing. The month menu disables months that have not started and marks a month saved when `coverage` contains it.

### Cards

The cards are on the Summary tab. Customers, Orders, and Analysis also show the same four headline figures on one line: invoices, customer sales, customers, and machines not sold. Machines uses its own catalog counts. Each card opens a list. Sales cards:

| Card | Figure | Opens |
| --- | --- | --- |
| Completed orders | `metrics.orders`, house accounts included | Orders |
| Customer sales | Sales to customers, and the average customer order. Our companies are not included | Analysis, Overview |
| Units | Quantity on customer orders only | Orders |
| Our companies | Invoices billed to our own companies. Kept out of the customer ranking. Not a selling branch | Analysis, Rankings |
| Leading selling branch | The selling branch with the largest amount, as a share of completed sales | That one selling branch |
| Strongest month | The month with the largest filtered amount | That one month |

Customer cards:

| Card | Figure | Opens |
| --- | --- | --- |
| Customers | Customers, with repeat and one-time counts. Our companies are not included | All customers |
| Follow-up | Customers past the selected day line, and their sales | Follow-up list, longest gap first |
| Stopped returning | Repeat buyers past that line, largest earlier sales first | That list |
| No order in the latest month | Customers whose last order is before the latest month that has sales | That list |
| Several selling branches | Customers invoiced by more than one selling branch | That list |

Equipment cards:

| Card | Figure | Opens |
| --- | --- | --- |
| Machines not sold | Catalog machines with no sale in this view | Machines, Not sold |
| No machine | Customers with no machine on the saved lines | Customers, equipment filter |
| Consumables | Ink plus film, paper, and powder | Analysis, Supplies |
| Parts | Print heads, nozzles, and tubes | Analysis, Supplies |
| Leading supply | The supply group with the largest amount | Analysis, Supplies |

### Customer table

Columns are customer, branches, last order, days, orders, and amount. Each row is tagged Repeat or One-time, Follow-up when it is past the selected day line, and Machine or Supplies only once machine lines have loaded. Page size is 25. The customer popout shows the same profile as Analysis, including that customer’s orders, and an order in the popout opens the order detail.

The order popout shows the document type, customer, date, status, branch, salesperson, total, quantity, and a line table of item class, product, branch, quantity, discount, and amount. On a product-report year those lines come from the saved report. On a sales-order year the line table stays empty unless `cm_order_lines` was filled by another write.

### Machines tab

| Mode | Rows |
| --- | --- |
| Catalog | Every catalog machine, and whether it sold in this selection. Search matches inventory id, name, and family |
| By client | Customers who bought a catalog machine. House accounts are hidden. Open a client in a popout for machines bought and families not bought |
| Not sold | Catalog machines with no completed sale in this selection |
| Supplies only | Customers who ordered and did not buy a machine |

### Supply gap

The Analysis **Supplies** page is separate from the cards. Its heading is “What they did not buy”.

- Per client or per machine.
- Window is the selected year, or one focus month. The focus month is the current month when the year is this year, otherwise the last month in the selection that has orders. The month window counts only purchases in that month.
- Who: no order in the focus month (disabled while the month window is on), has a machine (on by default), hide our branches (on by default).
- Missing: ink, parts, and film, paper, and powder. A Summary card for consumables, parts, or the leading supply sets these checks.
- A customer picker and a name search. The list shows 12 rows until it is asked for more.
- A customer with no machine has no gap to score.

### House accounts

A customer whose name is one of our own companies cannot be opened. Those invoices stay in completed sales as our companies and stay out of the customer ranking. This is not the selling branch on the invoice. The name test covers Kelin company and branch labels (Main, Manila, Cebu, Davao, Bacolod, and the other branch words), Maximma, Apollomax, Taryo, Lightstar, Waraynon, and a few service and warranty accounts. Marketplace stores such as Shopee_Kelin, Lazada_Kelin, and Tiktok Kelin stay in the customer ranking.

### Quiet customers

A customer is quiet when the last completed order in the selection is at least the follow-up line before the end of the view.

The end of the view is today when the year is the current year, and 31 December when the year is in the past. Days are counted from that date back to `lastOrderDate`.

The page and the phone both accept 30, 45, 60, or 90 days. The phone query is `quietDays`. Anything else stays on 45 (`QUIET_AFTER_DAYS`). `metrics.quietCustomers` on a board response is still the 45-day count. The book, the analysis object, and the phone quiet flag use the selected line. `daysSinceLastOrder` does not change when that control changes.

### On-page questions

The command box calls `answerCustomerQuestion` in the browser. It only uses figures already loaded for the selection. It does not call `/api/customer-monitoring/ai`.

Questions it recognizes: follow-up, repeat buyers, largest customers, branches, strongest or quietest month, machines not sold, supplies only, and a total. Anything else is matched against customer id and name. A match can switch the tab.

`GET /api/customer-monitoring/ai` is a waiting stub. No model is connected. The same stub is on the phone.

## How the numbers are built

`buildCustomerMonitoring` rolls saved orders into metrics, customers, branches, months, and the order list.

- Each order counts once in the selection.
- Branch cards use the branch stored on the order. Selecting a branch keeps only that series, so an order is not counted on two branches.
- Customer rows omit our own branches and companies. Their sales still sit in the order total and in `houseAccounts`.
- Customers are sorted by sales, then by order count.
- Months are always twelve slots for the year. A month with no orders is zeros, not a missing row.
- `coverage` is only the months that have a row in `cm_sync_months` with no error. That is separate from the twelve month slots.

Board metrics returned by `view=board`:

| Field | Meaning |
| --- | --- |
| `orders` | Completed orders in the selection, including house accounts |
| `orderTotal` | Sum of those order totals, including house accounts |
| `orderedQty` | Sum of ordered quantities, including house accounts. The Units card does not use this. It sums outside customers only |
| `customers` | Outside customers only |
| `quietCustomers` | Outside customers past 45 days. The book, the analysis object, and the phone use `quietDays` when that query is set |

`view=board` also returns `branchTotals` (the filtered selection) and `branches` (the whole year, still limited by the account’s branch access). `months` follows the month filter. `yearMonths` is the whole year.

### Analysis of the selection

`buildCustomerAnalysis` (`lib/customer-analysis.js`) and the Analysis tab use the outside-customer list:

| Figure | Rule |
| --- | --- |
| Average order | Customer sales divided by customer documents. Our companies are left out. The book and the analysis object use this same figure |
| Repeat customers | Customers with 2 or more orders |
| One-time customers | Customers with exactly one order |
| Repeat share | Repeat customers’ amount divided by customer sales. The book and the analysis object use this same figure |
| Top customers | Up to 8 largest customers, each with a share of customer sales |
| Top share | Those top customers’ shares added together |
| Best month | Month with the highest amount among months that have orders |
| Slow month | Lowest amount among months that still have orders. Empty when only one month has orders |
| Quiet customers and share | Quiet customers, and that count divided by customers. The analysis object uses the API’s 45-day count. The book uses the day line selected on the page |
| House customers | Counted only if our companies are still in the customer list passed in. The board and the analysis API remove them first, so this field is 0 there. Those sales are `houseSales` on the book and the Our companies card |
| Machines sold / unsold | Catalog machines with a sale in this view, and catalog machines with none |
| Supplies only | Customers who ordered and have no machine line |

Pace compares the later part of the active months with the earlier part. Later amount at least 15% above the earlier amount is rising. Later amount at most 85% of the earlier amount is slowing. Otherwise the pace is steady. With six or more active months, the comparison is the last three months against the three before them. The overview and the customer page print both windows, both amounts, the percent difference, and that 15% rule.

`buildBookBrief` is the paragraph at the top of Analysis. It shows customer sales plus our companies equaling completed sales, then the selling-branch split of that same total, concentration, pace with both windows and the percent change, and the quiet accounts that already spent the most (repeat buyers first). The People page ranks salesperson and created by and lists the clients under each name.

### One customer

`GET /api/customer-monitoring?view=customer&id=&year=&branch=&months=` returns the saved summary, the customer record, months, branches, up to 8 item lines, the months that have any lines, and up to 40 orders, newest first. The profile says when it is showing the 40 newest of a larger `orderCount`. Rank is the customer’s place in the full outside list, not in a filtered group.

`buildCustomerProfile` turns that into paragraphs:

- Standing: rank among customers, order count, dates, total, share of customer sales, average order against the selection average. Pace prints both windows, both amounts, the percent change, and the 15% rule.
- Rhythm: single order, same-day cluster, or a cadence in days. Then pace, the follow-up line, and the strongest month.
- Where: which order-number series hold the sales, and whether one order carries half or more of the account.
- Account: status, class, email, phone.
- Products: only from saved lines. If no lines are saved, it says so and does not guess machines or supplies.

Our companies are rejected with `404` `This account is one of our companies, not a customer.`

### Machines

The catalog is equipment in the inventory database (`getMachineCatalog`), cached for 10 minutes under `cm-machine-catalog`. A row is a machine when its item class is one of these and the name is not a spare:

| Item class | Family |
| --- | --- |
| `ECOEPSON` | Printer, or DTF shaker when the name says powder shaker |
| `SOLVENTPR` | Solvent printer |
| `UVPRINTER` | UV printer |
| `LASERMACH` | Laser |
| `HEATPRESS`, `HEAT PRESS` | Heat press |
| `LAMINATOR` | Laminator |
| `CNCROUTER` | CNC router |
| `CUTTERPLOT` | Cutter plotter |
| `FLATBED CU` | Flatbed cutter |
| `BENDING MA` | Bending machine |
| `EMBROIDERY` | Embroidery |
| `3D PRINTER` | 3D printer |
| `GARMACHINE` | Garment machine |
| `SEWINGMACH` | Sewing machine |
| `TRADEDMCH` | Traded machine |
| `OTHERMACH` | Other machine |

Names that are pads, sponges, Teflon sheets, tools, belts, heaters, guns, or rails are left out of the catalog even when the class matches.

`GET /api/customer-monitoring/lines` returns machine lines for the year or one month. On a product-report year it keeps lines whose item class is a machine class, and lines whose product name reads as equipment. On a sales-order year it returns saved `cm_order_lines` rows with `is_machine = 1`. The sales-order sync does not set that flag, so a year that has never had product-report rows has an empty machine-line list. `buildMachineCoverage` matches those lines to the catalog. A line whose name is not on the catalog can still count as unlisted when the description reads as a printer, laminator, plotter, router, cutter, bending machine, embroidery, heat press, or sublimation machine, and does not read as paper, ink, a pad, a blade, a cable, a heater, a sticker, or fabric.

“Not purchased” for a customer is every catalog machine that customer has no line for.

### Supplies and gaps

`GET /api/customer-monitoring/supplies?year=` returns supply-class purchases. On a product-report year it matches the report item-class label, including names such as `Eco-Solvent` and `DTF Ink`, to the classes below. On a sales-order year it joins `cm_order_lines` to `product_inventory_items` in the inventory database. The classes are:

| Group | Kind | Classes | Expected after a machine of kind |
| --- | --- | --- | --- |
| DTF ink | ink | `DTFINK` | dtf |
| DTF film and powder | media | `DTFCONSU` | dtf |
| Sublimation ink | ink | `SUBLIINK` | sublimation |
| Sublimation paper and fabric | media | `SUBLIFBRIC`, `PHOTOPAPER`, `SUBLIMTION` | sublimation, heat |
| Solvent and eco-solvent ink | ink | `SOLVENT`, `ECOSOLVENT` | solvent, printer |
| UV ink | ink | `UV`, `UVPASTE` | uv |
| Textile supplies | media | `TEXTILE` | textile |
| Print heads and nozzles | parts | `PRINTHEAD`, `HEAD PARTS`, `NOZZLEPT` | dtf, sublimation, solvent, uv, printer, textile |
| Laser tubes | parts | `LASER TUBE` | laser |
| Laminating film | media | `LAMINATING` | laminator |

Machine kind comes from the model name first, then the family. A DTF printer with no DTF ink or film, or a wide-format printer with no solvent ink, is a gap. `buildSupplyGap` lists, per customer, the groups that go with the machines they bought and that they have no purchase for. `summarizeSupplies` rolls ink, parts, media, and consumables (ink plus media) for the cards on the page.

The supply route reads every saved line in those classes. It does not require `is_machine`. On a sales-order year it answers `200` with `purchases: []` when the inventory join fails, and adds `message`. It does not use status `502` for that empty join.

## MySQL

Tables are created on first use in the purchase database (`MYSQL_PURCHASE_DATABASE`, default `db_purchase`).

### `cm_orders`

| Column | Meaning |
| --- | --- |
| `order_type`, `order_nbr` | Primary key. Type is `SO`. |
| `status` | `Completed` when it came from sync |
| `customer_id` | Acumatica customer id |
| `order_date` | Order date |
| `order_total`, `ordered_qty` | Header totals |
| `description`, `customer_order` | Header text |
| `branch_id` | Order-number series, stored at sync |
| `synced_at` | When this replace ran |

Indexes: `order_date`, `customer_id`.

### `cm_order_lines`

| Column | Meaning |
| --- | --- |
| `order_type`, `order_nbr`, `line_nbr` | Primary key. `line_nbr` is 1-based in the order the lines were given |
| `inventory_id`, `description` | Item |
| `branch_id`, `warehouse_id` | Line branch and warehouse when the writer had them |
| `qty`, `unit_price`, `amount` | Line amounts |
| `is_machine` | `1` when the writer flagged the line as equipment. Machine queries only read these rows |
| `unlisted` | `1` when the writer flagged a machine that is not on the catalog |

The live sync does not insert these rows. See [What sync stores, and what it does not](#what-sync-stores-and-what-it-does-not).

### `cm_customers`

| Column | Meaning |
| --- | --- |
| `customer_id` | Primary key |
| `customer_name`, `customer_status` | Filled by sync or by the customer script |
| `customer_class`, `email`, `phone` | Filled by `scripts/sync-cm-customers.mjs` |
| `synced_at` | Last write |

### `cm_sync_months`

| Column | Meaning |
| --- | --- |
| `sync_year`, `sync_month` | Primary key |
| `order_count`, `line_count` | Rows written on the last successful replace |
| `synced_at` | When that replace committed |
| `error_message` | Cleared on success. Months with an error are left out of coverage |

Replacing a sales-order month deletes `cm_orders` whose `order_date` falls in that month, deletes lines for the order numbers being inserted, inserts the new headers, and upserts the month mark inside one transaction. The live sync no longer calls that path.

### `cm_product_lines`

| Column | Meaning |
| --- | --- |
| `branch_name`, `branch_id` | Selling branch from the report. `branch_id` is the invoice prefix, such as `TAC` |
| `txn_date`, `invoice_ref`, `order_type` | Document date, invoice number, and type (`SO`, `CM`, or another code up to 8 characters) |
| `customer_name`, `customer_key` | Customer name. The key is that name, trimmed, up to 191 characters |
| `product`, `unit_price`, `qty`, `discount_percent`, `item_class`, `line_total` | The report line |
| `salesperson`, `created_by` | People named on the report |
| `source` | `api` from sync, or `excel` from the import script |
| `imported_at` | When this replace ran |

### `cm_product_months`

| Column | Meaning |
| --- | --- |
| `sync_year`, `sync_month` | Primary key |
| `line_count`, `invoice_count`, `line_total` | Rows, distinct documents, and the sum of line totals |
| `fingerprint` | `lineCount:lineTotal`, used to skip a month that has not changed |
| `source`, `checked_at` | Where the mark came from, and when it was last checked |

Replacing a product-report range deletes lines whose date falls in that range, inserts the new lines, and rewrites the month marks for every month the range touches.

The board is cached in memory for 60 seconds (`lib/customer-monitoring-cache.js`). The cache key includes year, branches, months, item classes, and document types. Sync clears every key for that year before and after the write. The machine catalog has its own 10-minute cache.

## Access

`getRequestBranchAccess` decides the rows.

| Account | Rows |
| --- | --- |
| Admin, or any account with all branches | Every saved order |
| Limited user with branch ids | Orders whose saved `branch_id` is in that list |
| No branches | Empty payload, `restricted: true`, message `This account has no branch access. Ask an admin to assign branches.` |

A requested `branch` filter is applied after that. Asking for a series the account cannot see yields no rows, not someone else’s orders.

Document numbers on the detail route are limited to `^[A-Za-z0-9-]{1,40}$`. That route checks `cm_product_lines` first, then `cm_orders`. A document outside the account's branches returns the same 404 as a missing number. It returns the saved document when the number matches and the branch is allowed.

## Web API

Success is the JSON body itself. Errors are `{ "message": "..." }` unless a route says otherwise. Responses send `Cache-Control: no-store`.

Paths below are the app paths. Add the base path in production.

### `GET /api/customer-monitoring`

Query:

| Param | Required | Behavior |
| --- | --- | --- |
| `year` | no | Defaults to the current year. Anything outside 2021 through this year is `400` `Choose a year from the list.` |
| `view` | no | `board` (default), `orders`, `customer`, `full`, or `compare`. Anything else is `400` `Choose a customer monitoring view.` |
| `month` or `months` | no | One month, or several separated by commas. Each value is `1`–`12` or `YYYY-MM` inside `year`. A bad value is `400` `Choose a month from 1 to 12.` |
| `branch` | no | Comma-separated branch codes, such as `TAC,CEB`. |
| `itemClass` | no | Comma-separated report labels. Applied on a product-report year. |
| `orderType` | no | Comma-separated document types, such as `SO,CM`. |
| `q` | no | Used by `view=orders`. On a product-report year it matches invoice, customer, product, item class, document type, salesperson, and created by. On a sales-order year it matches order number, customer id, and customer name. |
| `id` | for `customer` | Customer id. Missing is `400` `Customer id is required.` |
| `page`, `pageSize` | no | `view=orders` only. Page defaults to 1. Page size defaults to 25 and is clamped to 1–50. |

`quiet` is accepted by the shared filter list and is **not** applied on this web route. The page filters quiet customers itself. The phone route does apply `quiet`.

`view=compare` reads one or more other years: month totals and coverage, with the same branch, month, item class, and document filters on every year. `against` is one year or several separated by commas, such as `2024,2023,2021`. Allowed values are every saved year except the year on screen, so 2021 can be compared with 2022 through the current year. Omit it and the previous year is used. When the year on screen is 2021 and `against` is omitted, `compares` is empty. The page calls it from Analysis and from Credits, discount, and years. The response is `{ compare, compares, comparisonYears }`. `compare` is the first year in `compares`, kept for older clients. `compares` is one object per requested year: `{ year, orders, orderTotal, months, classesApplied }`. `comparisonYears` lists every other year. `classesApplied` is false when an item class is selected and that other year is still the sales-order file, which has no item class. The chart leaves that year off so the years are not shown as the same selection. `view=search` with `q` returns up to 8 customers whose name or id matches, across every saved year, with each year’s amount and invoice count.

#### `view=board`

```json
{
  "view": "board",
  "customers": [],
  "houseAccounts": [],
  "metrics": {
    "orders": 0,
    "orderTotal": 0,
    "orderedQty": 0,
    "customers": 0,
    "quietCustomers": 0
  },
  "branches": [],
  "branchTotals": [],
  "months": [],
  "yearMonths": [],
  "coverage": [],
  "syncedAt": "",
  "itemClasses": [],
  "orderTypes": [],
  "recordSource": "CM",
  "filters": { "year": 2026, "branch": [], "months": [], "itemClass": [], "orderType": [], "q": "", "view": "board" },
  "submodules": [],
  "window": { "year": 2026, "endDate": "2026-12-05", "recordSource": "CM", "source": "customer-product-report" }
}
```

A customer card:

```json
{
  "customerId": "C0001",
  "customerName": "",
  "customerStatus": "",
  "branches": ["BCD"],
  "lastOrderDate": "2026-03-01",
  "firstOrderDate": "2026-01-15",
  "daysSinceLastOrder": 260,
  "orders": 2,
  "orderTotal": 1000,
  "orderedQty": 4,
  "orderTypes": ["SO"],
  "quiet": true
}
```

`customers` has already dropped house accounts. `houseAccounts` is `{ customerId, customerName, orders, orderTotal, lastOrderDate }`.

A coverage row is `{ month, complete: true, orders, syncedAt }` and only includes saved months. `syncedAt` on the payload is the latest of those.

#### `view=orders`

```json
{
  "view": "orders",
  "orders": [
    {
      "orderType": "SO",
      "orderNbr": "BCD2600001",
      "date": "2026-03-01",
      "status": "Completed",
      "customerId": "C0001",
      "customerName": "",
      "branchIds": ["BCD"],
      "qty": 1,
      "amount": 800
    }
  ],
  "page": 1,
  "pageSize": 25,
  "totalCount": 1,
  "window": { "year": 2026, "endDate": "2026-12-05", "orderType": "SO" },
  "filters": {}
}
```

House-account names are returned as an empty string. Sort is newest date, then order number.

#### `view=customer`

`404` `Customer was not found in this saved year.` when that id has no order in the year and filters.

```json
{
  "view": "customer",
  "customer": {},
  "record": {
    "customerId": "C0001",
    "customerName": "",
    "customerStatus": "",
    "customerClass": "",
    "email": "",
    "phone": ""
  },
  "months": [
    { "month": "2026-03", "orders": 1, "orderTotal": 800, "orderedQty": 1, "largestOrder": 800 }
  ],
  "branches": [
    { "branchId": "BCD", "orders": 1, "orderTotal": 800 }
  ],
  "lines": [
    {
      "inventoryId": "SKU",
      "description": "",
      "isMachine": false,
      "qty": 1,
      "amount": 800,
      "lastDate": "2026-03-01"
    }
  ],
  "lineMonths": ["2026-03"],
  "orders": [],
  "orderCount": 1,
  "window": {}
}
```

`customer` is the board card plus `largestOrder`. `orders` is at most 40, newest first. `lines` is at most 8 inventory ids, largest amount first. `record` is `null` when the id was never written to `cm_customers`.

#### `view=full`

Used by older callers that want the order list and the name map in one response. It does not return the board cards.

```json
{
  "orders": [],
  "names": {},
  "coverage": [],
  "syncedAt": "",
  "filters": {},
  "submodules": [],
  "window": {}
}
```

Each order includes `allocations: [{ branchId, amount, qty }]`, the header fields, and the scoped `amount`, `qty`, and `branchIds` after the branch filter.

Failure for every view: `502` `{ "message": "Could not load the Customer Product Report." }` or the database error text. On a sales-order year the same route still reads `cm_orders`. `recordSource` is `SO` and `source` is `sales-order`.

### `GET /api/customer-monitoring/order?nbr=BCD2600001`

| Status | Message |
| --- | --- |
| 400 | `Order number is not valid.` |
| 404 | `This order is not saved yet. Press Sync to store it.` An invoice outside this account’s branches uses the same 404. |
| 502 | `Could not load the sales order.` |

```json
{
  "order": {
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
}
```

`lines` is empty when sync stored the header only.

### `GET /api/customer-monitoring/lines?year=&month=&branch=`

Machine lines only (`is_machine = 1`). A bad year or month returns `{ lines: [], hasMore: false }` with status 200. No branch access returns the same plus `window`.

```json
{
  "lines": [
    {
      "key": "BCD2600001-0",
      "orderNbr": "BCD2600001",
      "customerId": "C0001",
      "customerName": "",
      "date": "2026-03-01",
      "branchId": "BCD",
      "inventoryId": "SKU",
      "description": "",
      "qty": 1,
      "amount": 800,
      "unlisted": false
    }
  ],
  "hasMore": false,
  "window": { "year": 2026 }
}
```

`month` empty means the whole year. `hasMore` is always false. This route does not page.

### `GET /api/customer-monitoring/supplies?year=&branch=`

```json
{
  "purchases": [
    {
      "customerId": "C0001",
      "inventoryId": "INK1",
      "name": "",
      "itemClass": "DTFINK",
      "month": "2026-03",
      "branchId": "BCD",
      "qty": 2,
      "amount": 500,
      "lastDate": "2026-03-01"
    }
  ],
  "window": { "year": 2026 }
}
```

Rows are grouped by customer, item, month, and branch. A bad year returns `{ purchases: [] }`.

### `GET /api/customer-monitoring/machines`

No query. The equipment catalog, not the sales.

```json
{
  "machines": [
    { "inventoryId": "SKU", "name": "DTF printer", "itemClass": "ECOEPSON", "family": "Printer" }
  ]
}
```

`502` `Could not load the machine list.` on failure.

### `GET /api/customer-monitoring/names?ids=`

Comma-separated ids, cleaned to letters, digits, `_`, and `-`, capped at 20. Empty `ids` returns `{ names: {} }`.

This calls Acumatica. It needs the API user. A lookup that fails for one id is skipped.

### `GET /api/customer-monitoring/analysis?year=&branch=&month=`

Same analysis object the phone returns, computed on the server with `buildCustomerAnalysis`. `analysis` is still an object when the year has never been synced. Its counts are then zero. `month` here is a single month, not the web `months` list. This route builds the customer list with `buildCustomerMonitoring`, which has already removed house accounts, so `houseCustomers` is 0. Use the book on the page for house sales.

```json
{
  "year": 2026,
  "syncedAt": "",
  "restricted": false,
  "filters": {},
  "options": {},
  "analysis": {
    "averageOrder": 0,
    "repeatCustomers": 0,
    "oneTimeCustomers": 0,
    "repeatShare": 0,
    "topCustomers": [],
    "topShare": 0,
    "houseCustomers": 0,
    "outsideSales": 0,
    "bestMonth": null,
    "slowMonth": null,
    "quietCustomers": 0,
    "quietShare": 0,
    "branches": [],
    "families": [],
    "machinesSold": 0,
    "machinesUnsold": 0,
    "machineCount": 0,
    "suppliesOnly": 0
  }
}
```

The web page does not call this route. It builds the same reading in the browser, and its top-customer list holds 8 names. This route’s top list also holds 8. The phone description that says 5 is the older mobile note. The function returns 8.

`branches` on the analysis is at most 6. `families` is at most 8.

### `GET /api/customer-monitoring/modules?year=&branch=&month=`

```json
{
  "module": "customer-monitoring",
  "year": 2026,
  "syncedAt": "",
  "filters": {},
  "options": {},
  "submodules": [],
  "ai": {}
}
```

`submodules` is the web list in the next table. `options` is years, branches, months, and machine families for that account.

### `GET /api/customer-monitoring/ai`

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

### `POST /api/customer-monitoring/sync?year=&month=`

Documented in [Sync one month from Acumatica](#2-sync-one-month-from-acumatica).

### Web routes at a glance

| Method and path | What it returns |
| --- | --- |
| `GET /api/customer-monitoring` | Board, order page, one customer, or the full order list |
| `GET /api/customer-monitoring/order?nbr=` | One saved order and its lines |
| `GET /api/customer-monitoring/lines` | Saved machine lines |
| `GET /api/customer-monitoring/supplies` | Supply-class purchases for the year |
| `GET /api/customer-monitoring/machines` | Equipment catalog |
| `GET /api/customer-monitoring/names?ids=` | Live Acumatica names, not saved |
| `GET /api/customer-monitoring/analysis` | Server-side analysis for one month filter |
| `GET /api/customer-monitoring/modules` | Submodule list and filter options |
| `GET /api/customer-monitoring/ai` | Waiting status |
| `POST /api/customer-monitoring/sync` | Check one month of the Customer Product Report and save it when it changed |

## Mobile API

Every route under `/api/mobile/customer-monitoring` answers:

- `OPTIONS` → `204` with CORS `Access-Control-Allow-Origin: *`, headers `Content-Type, Authorization`, methods `GET, POST, OPTIONS`.
- Success → `{ "success": true, "data": { } }`
- Failure from the route → `{ "success": false, "message": "..." }`

The sign-in gate runs before the route and does not add those CORS headers. Module denial is `403` `{ "message": "This account does not have access to that module." }` with no `success` field.

| id | Method and path | What it is |
| --- | --- | --- |
| monitoring | `GET /api/mobile/customer-monitoring` | Totals, branches, months, and a page of clients |
| orders | `GET /api/mobile/customer-monitoring/orders` | Page of saved documents. On a product-report year these are invoices |
| customer | `GET /api/mobile/customer-monitoring/customer?id=` | One client from the in-memory year, up to 40 machines bought, families not bought, and up to 40 orders. It does not return class, email, or phone. A client who bought no catalog machine gets `machinesNotBought` equal to the catalog count |
| order | `GET /api/mobile/customer-monitoring/order?nbr=` | One saved sales order and its lines. `404` message is `This order is not saved yet.` The web order route adds `Press Sync to store it.` |
| machines | `GET /api/mobile/customer-monitoring/machines` | Equipment, unsold, per client, or supplies only. The page of rows is `data.rows` |
| analysis | `GET /api/mobile/customer-monitoring/analysis` | Repeat clients, concentration, months, machines |
| ai | `GET /api/mobile/customer-monitoring/ai` | Waiting. No model |
| notifications | `GET /api/mobile/customer-monitoring/notifications` | Missing months, quiet clients, unsold machines |
| sync | `POST /api/mobile/customer-monitoring/sync` | Same Customer Product Report month check as the web sync |

Shared query parameters:

| Query | Behavior |
| --- | --- |
| `year` | Optional. Current year by default. 2021 through this year. |
| `branch` | Optional comma-separated series. Applied after the account’s own branches. Changes totals. |
| `month` | Optional `1`–`12` or `YYYY-MM` inside the year. One month only. Changes totals. `options.months` still lists the whole year. |
| `q` | Case-insensitive search. Narrows the list. Headline metrics stay on the year, branch, and month. |
| `quiet` | `1`, `true`, or `yes`. Clients past the follow-up line. |
| `quietDays` | `30`, `45`, `60`, or `90`. The follow-up line for `quiet`, analysis, and notifications. |
| `family` | Machines only. Exact family name, such as `Printer`. |
| `mode` | Machines only. `machines` (default), `unsold`, `customers`, or `supplies`. |
| `page` | Defaults to 1. |
| `pageSize` | Defaults to 20. Clamped to 1–50. |
| `id` | Customer detail. Required. |
| `nbr` | Order detail. Required. |

On sync, `month` is required and is the month to write. It is not the read filter.

Notifications are polled. There is no push channel. The list is built in this order: year not saved, then missing months from January through the last started month, then quiet clients (one summary plus up to 20 people), then unsold machines when the catalog is not empty.

Field-by-field phone bodies, including the customer card, the order card, and each machine mode, are in [CUSTOMER-MONITORING-MOBILE.md](./CUSTOMER-MONITORING-MOBILE.md).

## Code map

| Path | Role |
| --- | --- |
| `app/customer-monitoring/page.js` | The screen |
| `app/customer-monitoring/layout.js` | Sidebar shell |
| `components/customer-monitoring/AnalysisBoard.js` | Selection charts and rankings |
| `components/customer-monitoring/BookBrief.js` | Opening analysis paragraph |
| `components/customer-monitoring/CustomerProfile.js` | One customer |
| `components/customer-monitoring/MachineBoard.js` | Equipment versus sales |
| `components/customer-monitoring/GapBoard.js` | Supply gaps |
| `components/customer-monitoring/CommandAssistant.js` | On-page questions |
| `components/customer-monitoring/AiPanel.js` | Waiting AI panel |
| `styles/customer-monitoring.css` | Module styles |
| `lib/customer-monitoring.js` | Years, branch-from-number, document types, house-account test, rollup, 45-day quiet rule |
| `lib/customer-product-report.js` | Report workbook parsing, item-class aliases, and the Acumatica export request |
| `lib/customer-analysis.js` | Book brief, selection analysis, one-customer profile |
| `lib/customer-ask.js` | Question matching |
| `lib/machines.js` | Catalog families and coverage |
| `lib/supply-gap.js` | Supply groups and gaps |
| `lib/mobile-monitoring.js` | Phone cards, filters, notifications, submodule lists |
| `lib/customer-monitoring-cache.js` | 60-second year cache |
| `app/api/customer-monitoring/` | Web routes |
| `app/api/mobile/customer-monitoring/` | Phone routes |
| `services/acumatica.js` | `fetchCustomerProductReport`, plus the older sales-order helpers |
| `services/mysql.js` | Tables and the saved-year queries |
| `scripts/import-customer-product-reports.mjs` | Load yearly report workbooks into `cm_product_lines` |
| `scripts/sync-cm-customers.mjs` | Class, email, and phone |
| `lib/module-access.js` | Module id `customer-monitoring` |
| `tests/customer-monitoring.test.js` | Rollup and house accounts |
| `tests/customer-product-report.test.js` | Report dates, rows, and the sync request |
| `tests/customer-analysis.test.js` | Analysis and profile |
| `tests/customer-ask.test.js` | Questions |
| `tests/machines.test.js` | Catalog matching |
| `tests/supply-gap.test.js` | Supply gaps |
| `tests/mobile-monitoring.test.js` | Phone shapes |

## Operational notes

- Sync the year, or import the workbooks, before trusting a product-report total. Months without a `cm_product_months` row are absent from coverage. The twelve month slots still show zero for an unsaved month, which looks like a quiet month until you read coverage.
- Sync again to refresh a month. A matching fingerprint does not rewrite the rows. An empty Acumatica response does not delete a month that already has rows.
- On a product-report year, machine sales and supply gaps come from the report item class and the product name. They do not depend on `cm_order_lines.is_machine`.
- The header document count on the page is the whole year for the selling branches this account can see. The cards follow the selling branch, month, item class, and document filters. `metrics.orders` and `metrics.orderTotal` include our companies. Customer sales, the customer ranking, and the Units card do not.
- Customer class, email, and phone on a sales-order year need `node scripts/sync-cm-customers.mjs`. A product-report year shows the salesperson from the report and leaves class, email, and phone empty.
- Acumatica credentials stay in `.env` and are used only on the server. Do not commit `.env` or the report workbooks.
- Report dates are read as Excel serials or as month/day/year. The sync request asks Acumatica for `M/D/YYYY 12:00:00 AM`.
