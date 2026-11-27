Connect a single page app to Odoo's bus (WebSocket), without Odoo's web client.

The client reuses Odoo's websocket worker (`/bus/websocket_worker_bundle`), so connection handling (reconnection, keep-alive, missed notifications) stays in sync with Odoo. Each app has its own public bus channel, and the app receives its notifications on the event hub of `app_shell_core`.
