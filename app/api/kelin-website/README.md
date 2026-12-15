# Kelin Website Inquiry API

MySQL-backed inquiry CMS API living inside KGS Purchase.

## Database

- Database: `MYSQL_PURCHASE_DATABASE` (`db_purchase`)
- Tables added (no existing purchase data removed):
  - `admin_users`
  - `inquiries`
  - `inquiry_messages`
  - `inquiry_export_log`

## Endpoints

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/kelin-website/health` | public |
| POST | `/api/kelin-website/admin/login` | public |
| POST | `/api/kelin-website/admin/logout` | cookie/jwt |
| GET | `/api/kelin-website/admin/me` | cookie/jwt/api-key |
| GET/POST | `/api/kelin-website/inquiries` | POST public, GET admin |
| GET/PATCH | `/api/kelin-website/inquiries/:id` | admin |
| POST | `/api/kelin-website/inquiries/:id/reply` | admin |
| GET | `/api/kelin-website/inquiries/export` | admin |
| GET | `/api/kelin-website/inquiries/stats` | admin |
| GET/POST | `/api/kelin-website/inquiry-reply/:token` | public |

## Auth

- Cookie / Bearer JWT from login (`KELIN_WEBSITE_JWT_SECRET` or `ADMIN_JWT_SECRET`)
- Or header `x-kelin-website-key` / `x-api-key` matching `KELIN_WEBSITE_API_KEY` / `SYNC_SECRET`

## Migrate

```bash
node --env-file=.env scripts/migrate-kelin-website-to-purchase.mjs
```
