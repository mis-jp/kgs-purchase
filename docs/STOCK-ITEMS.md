# Stock Items masterlist

The Stock Items page is the product catalog. It lists one row per inventory ID, with the description, item class, price, status, weight, and whether a size or weight has been saved. The cards at the top count those products, add up warehouse quantity, and count how many products have dimensions.

The page reads MySQL. It does not call Acumatica while those tables have data. Acumatica is only a backup when MySQL has no rows for the query, or when the database query itself fails for a reason other than the database being unreachable.

Two databases on the same MySQL server are involved. Their names come from the app environment. If those settings are left at the defaults, they are `db_purchase` and `db_kelin_inventory`.

| Database | What it holds for this page |
|---|---|
| db_purchase | The product list and the warehouse quantities |
| db_kelin_inventory | Saved sizes and weights, and the older product table used when you open one item |

## Where each part of the screen comes from

| What you see | Database | Table | How it is read |
|---|---|---|---|
| Inventory ID | db_purchase | forecast_item_stock | `inventory_id` on the catalog row |
| Description | db_purchase | forecast_item_stock | `item_name` |
| Item class | db_purchase | forecast_item_stock | `item_class` |
| All Item Classes filter | db_purchase | forecast_item_stock | Distinct `item_class` values on catalog rows |
| Price | db_purchase | forecast_item_stock | `default_price` on the catalog row |
| Status | db_purchase | forecast_item_stock | `item_status` on the catalog row |
| Product types | db_purchase | forecast_item_stock | Count of catalog rows, one per inventory ID |
| On-hand stock | db_purchase | forecast_item_stock | Sum of `on_hand` on the warehouse rows |
| Low stock / Out of stock flag | db_purchase | forecast_item_stock | The same on-hand sum. Under 10 is low. Zero is out |
| Weight | db_kelin_inventory | item_dimensions | Box weight times the on-hand quantity |
| Dims set / Dims not set | db_kelin_inventory | item_dimensions | Whether any dimension column is filled |
| MOQ | — | — | Not loaded on this list. The column stays blank |
| Unit | — | — | Not loaded on this list. The column stays blank |

Search looks at the inventory ID and the item name on the catalog row. Choosing an item class keeps only catalog rows with that class. The dimension filter keeps or drops catalog rows based on `item_dimensions`.

## One stock table, two kinds of rows

`forecast_item_stock` lives in `db_purchase`. The same table stores the product master and the quantities, and the warehouse column tells them apart.

| Row kind | warehouse_id | What it is for |
|---|---|---|
| Catalog | `__catalog__` | One row per product. This is the masterlist |
| Warehouse | A real warehouse, such as a branch site | The quantity on hand at that warehouse |

The product list, the product-type count, the item-class dropdown, the price, and the status all use catalog rows only. A product is still listed when its only extra rows are warehouse rows. The catalog row is what makes it a product.

The On-hand stock card adds `on_hand` from the warehouse rows only. Catalog rows are left out of that sum, so the card is the total of warehouse units, not a second copy of the product master. The number on each list row is that same sum for that one inventory ID. Under 10 units the row is marked Low stock. Zero is marked Out of stock.

Each row is uniquely identified by company, inventory ID, and warehouse. The usual company on this screen is `main`.

| Column | Meaning |
|---|---|
| company_id | Company the row belongs to. The Stock Items page uses `main` unless the session is on another company |
| inventory_id | Product ID shown in the first column |
| warehouse_id | `__catalog__` for the product, or the warehouse that holds the quantity |
| branch_id | Branch stored with a warehouse row |
| site_id | Site stored with a warehouse row |
| item_name | Description |
| item_class | Item class, and the values in All Item Classes |
| default_price | Price |
| on_hand | Quantity counted by the On-hand stock card and by the row flag |
| available | Available quantity. The list card uses on-hand, not this column |
| item_status | Status pill, such as Active |
| last_sync | When that row was last copied in |

This table is the source the Stock Items list trusts. It was originally filled by copying older product rows, and it is refreshed when stock is synced from Acumatica. Damage and discounted locations are not copied into it.

## Sizes and weights

`item_dimensions` lives in `db_kelin_inventory`. There is one row per inventory ID. These values are entered or imported on this page. They are not the Acumatica on-hand quantity.

| Column | What it stores |
|---|---|
| inventory_id | Matches the inventory ID on the masterlist |
| pcs_per_box | Pieces in one box |
| length_m | Length in meters |
| height_m | Height in meters |
| width_m | Width in meters |
| weight_kg | Weight of one box, in kilograms |
| cbm | Volume |
| updated_at | When the row was last saved |

An item is **Dims set** when any of pieces per box, length, height, width, weight, or volume has a value. **Dims not set** is a catalog product with no such row, or a row where all of those columns are empty. The two cards are that count against the current product list. If the inventory database does not answer, the cards show a dash and the dimension filter is not applied, so the list stays the full catalog.

The Weight column is calculated. It shows box weight times the on-hand quantity. When pieces per box is filled, the smaller note is the weight of one piece, which is box weight divided by pieces per box. A blank weight means no box weight has been saved.

Import writes this table. The inventory ID must already exist as a stock item. Unknown IDs are skipped. A blank cell does not erase a saved value. Fill mode only writes empty fields. Replace mode overwrites saved numbers with the numbers in the file, and still keeps the saved value when the cell is blank.

## Opening one product

Choosing a row opens the product detail. That panel does not read `forecast_item_stock`. It reads `product_inventory_items` in `db_kelin_inventory`, using the rows whose warehouse is not the catalog marker. Those rows supply the branch list: branch, site, on hand, and available. The header on that panel (description, class, price, status, unit) also comes from that older table.

Saved notes on the item are in `user_annotations` in `db_purchase`, for the inventory module. The size form on the panel reads and writes `item_dimensions`.

If `product_inventory_items` has no warehouse rows for that ID, the detail call falls back to Acumatica.

| What the detail panel shows | Database | Table |
|---|---|---|
| Description, class, price, status, unit | db_kelin_inventory | product_inventory_items |
| Quantity by branch | db_kelin_inventory | product_inventory_items |
| Sizes and weight | db_kelin_inventory | item_dimensions |
| Notes | db_purchase | user_annotations |

Because the list and the detail panel use different tables, the on-hand total on the list can be newer than the branch split inside the product. The list follows `forecast_item_stock`. The branch split follows `product_inventory_items` until that older table is empty, and only then follows Acumatica.

## Missing sizes on open purchase orders

The Missing sizes button is a separate read. It looks for products that still have quantity to receive and do not have a usable size or weight.

| What it checks | Database | Table |
|---|---|---|
| Open purchase order lines and the quantity still open | db_purchase | purchase_order_details |
| Purchase order status, date, and supplier | db_purchase | purchase_history |
| Whether size and weight exist | db_kelin_inventory | item_dimensions |

A line is included when the purchase order is open, the line still has quantity to receive, and the item is missing a size or a weight. Missing size means there is no dimension row that can produce a volume. Missing weight means box weight is empty or zero.

## When the main table is empty

If `forecast_item_stock` has no catalog rows for the company, the list falls back to `product_inventory_items` in `db_kelin_inventory`. In that mode the list is grouped by inventory ID, on-hand is summed from that table, and sold quantity comes from `product_periodic_sales` in `db_purchase`. The screen you see while the catalog is populated does not use the sales table. Sold quantity on the current list is left at zero.

If MySQL returns no items and the query was not a search or a filter, or if the query fails because of something other than a dead connection, the page asks Acumatica for stock items instead. The chip on the page then says the data is the live ERP backup. If the inventory database cannot be reached at all, the page shows an error and does not call Acumatica.

`product_inventory_items` is the older catalog. It keeps one row per inventory ID for the CMS catalog, so it is the wrong place to read a quantity per warehouse. That is why the masterlist uses `forecast_item_stock`.
