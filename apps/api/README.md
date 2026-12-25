# @pulseos/api

One NestJS build that runs as `api`, `worker` or `all` (`PROCESS_ROLE`). See the
[main README](../../README.md) for setup and layout.

Responses are `{ "success": true, "data": ... }`. Sign in with the session
cookie or `Authorization: Bearer <API key>`. Every `/brands/:brandId` route
checks that the brand is yours in one place, `auth/auth.guard.ts`.
