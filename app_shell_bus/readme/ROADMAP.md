Draft, not tested in a running app yet.

Done: Python mixin `app.shell.mixin.bus` (channel and worker version in the app info, sending a notification), and the bus client `AppBus` / `start_bus`, moved from `shopfloor_mobile_base` with the app-specific parts removed (the app passes its name, channels and event hub). Unit tests of the client (Vitest) with a fake worker.

Next:
- Unit tests of the mixin, once a model inheriting it can be used in the tests.
- Derive the connection state from connect, reconnect and disconnect (also needed for Odoo 16, see the compatibility item in app_shell_core's roadmap).
- Shopfloor adopts it: its `bus.esm.js` becomes a call to `start_bus`, and its app info keeps `bus_channel` for the Cypress bus spec.
