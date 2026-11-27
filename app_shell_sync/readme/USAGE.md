## Server side

Inherit `app.shell.mixin.sync` on the model describing your app (it also brings `app.shell.mixin.bus`). Implement `get_app_sync_data` to return the data the app syncs, by key, and `get_app_sync_version` to return the version of the code served. The state pulled by the client holds the version, the hash of each key and the data:

    class MyApp(models.Model):
        _name = "my.app"
        _inherit = ["app.shell.mixin.sync"]

        def get_app_bus_channel(self):
            return f"my_app/{self.tech_name}"

        def get_app_sync_data(self):
            return {"config": self._get_config_data()}

        def get_app_sync_version(self):
            return self._get_assets_version()

        def _make_app_info(self, demo=False):
            info = super()._make_app_info(demo=demo)
            info.update(self.get_app_bus_info())
            info.update(self.get_app_sync_info())
            return info

Two flags on the app record:

- `sync_on_config_change`: when set, `_sync_notify(keys)` sends an `app.sync` notification to the app channel, so that the clients sync in background;
- `force_reload_on_outdated`: set by default, a 409 from the server (the client is outdated) reloads the client even when it is busy (eg: in the middle of a scenario), so that no stale client keeps running. It is a technical setting, visible in debug mode only: unset it only for an app that must never be interrupted, the outdated client then waits for the app to be idle.

## The sync route

The default route is `POST /appshell/<app_id>/sync`, where `app_id` is the identifier of the app, `<model>:<id>` (eg: `shopfloor.app:3`). It returns the state as JSON. The client sends the version of its code in the `APP-VERSION` header.

| Status | Meaning |
|---|---|
| 200 | the state of the app |
| 403 | the user cannot sync the app |
| 404 | no app matches the identifier (a record that is not an app is not distinguished) |
| 409 | the server does not support this client version, the body gives the `version` to load |

The route is public: the app decides who can sync with `check_app_sync_access`. By default only authenticated users who can read the app get the state. Override it for another authentication (eg: API key).

The server supports every client by default. When a release breaks the API, override `is_app_client_supported(client_version)` on the app to answer `False` to the old ones.

An app can serve the sync anywhere else. Override `get_app_sync_route` on the app model: the route goes to the client with the app info (`get_app_sync_info`). Then bind the route in your own controller, with `AppSyncEndpointMixin`, which is not a controller: it holds the logic of the endpoint and works on an environment, so it can be bound to any route or JSON dispatcher, and tested without HTTP:

    from odoo import http
    from odoo.addons.app_shell_sync.controllers.sync import AppSyncEndpointMixin

    class MyAppSync(AppSyncEndpointMixin, http.Controller):
        @http.route("/my/api/<string:tech_name>/sync", type="http", auth="public", methods=["POST"], csrf=False)
        def sync(self, tech_name):
            ...

        def _sync_get_app(self, env, app_id):
            return env["my.app"].search([("tech_name", "=", app_id)], limit=1)

`AppOutdatedError` (a 409) is the only error raised by the logic besides Odoo's `MissingError` and `AccessDenied`: the binding turns them into responses.

## Client side

Start the sync with the sync route of the app info. The state is pulled with a POST to it, the headers of `get_headers` being added (eg: the API key):

    import event_hub from "/app_shell_core/static/src/services/event_hub.esm.js";
    import {start_sync} from "/app_shell_sync/static/src/services/sync.esm.js";

    const sync = start_sync({
        event_hub,
        sync_route: app_info.sync_route,
        get_headers: () => ({"API-KEY": api_key}),
        loaded_version: app_info.assets_version,
        reload: () => window.location.reload(),
        is_safe_to_reload: () => !in_scenario(),
        app_id: app_info.app_id,
        force_reload_on_outdated: app_info.force_reload_on_outdated,
    });

    event_hub.on("app.sync:update", ({keys, data}) => {});

An app with its own transport passes a `pull` function instead of `sync_route`: it resolves with `{version, data_hashes, data}`, or `null` when the client was told it is outdated.

Events:

- `app.sync:update`: `{keys, data}`, the keys whose data hash changed since the last pull, with the pulled data (the first pull only stores the baseline). This is the soft reload: the app refreshes its data without reloading the page;
- `app.sync:beforeForceReload`: emitted before the page is reloaded (the hard reload), to flush local data;
- `app.update:pending`: a new version is waiting because the app is busy. Call `sync.apply_pending_update()` when the user reaches a safe place (eg: home page).

Hard reload (new code) happens only when `is_safe_to_reload()` is true, or when a 409 comes with `force_reload_on_outdated` set. Otherwise it waits for `apply_pending_update()`. A reload blocked by the reload guard (one reload per version within 5 minutes, to avoid loops during a deploy) is not dropped: it is retried when the guard expires.

The sync starts on `bus:<notification_type>` (default `app.sync`), `bus:reconnect`, `bus:outdated`, `app.version:changed` (a response header differs) and `app.version:outdated` (a 409). Notifications carrying another `app_id` are ignored.

Failed pulls are retried with backoff, and not while the device is offline.
