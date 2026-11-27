## Server side

Inherit `app.shell.mixin.sync` on the model describing your app (it also brings `app.shell.mixin.bus`). Implement `get_app_sync_data` to return the data the app syncs, by key. The state pulled by the client holds the hash of each key and the data:

    class MyApp(models.Model):
        _name = "my.app"
        _inherit = ["app.shell.mixin.sync"]

        def get_app_sync_data(self):
            return {"config": self._get_config_data()}

Other parts of the server find the app of an identifier with `env["app.shell.mixin.sync"].get_app_from_identifier("my.app:3")`, which raises `UserError` when the identifier is not an app.

Two flags on the app record:

- `sync_on_config_change`: when set, `_sync_notify(keys)` sends an `app.sync` notification to the app channel, so that the clients sync in background;
- `force_reload_on_outdated`: set by default, a 409 from the server (the client is outdated) reloads the client even when it is busy (eg: in the middle of a scenario), so that no stale client keeps running. It is a technical setting, visible in debug mode only: unset it only for an app that must never be interrupted, the outdated client then waits for the app to be idle.

Both are given to the client through the app info (`get_app_sync_info` gives `force_reload_on_outdated`).

## Client side

Provide the pull of the state, which calls the sync endpoint and resolves with `{version, data_hashes, data}`, then start the sync:

    import event_hub from "/app_shell_core/static/src/services/event_hub.esm.js";
    import {start_sync} from "/app_shell_sync/static/src/services/sync.esm.js";

    const sync = start_sync({
        event_hub,
        pull: () => fetch_sync_state(),
        loaded_version: app_info.assets_version,
        reload: () => window.location.reload(),
        is_safe_to_reload: () => !in_scenario(),
        app_id: app_info.app_id,
        force_reload_on_outdated: app_info.force_reload_on_outdated,
    });

    event_hub.on("app.sync:update", ({keys, data}) => {});

Events:

- `app.sync:update`: `{keys, data}`, the keys whose data hash changed since the last pull, with the pulled data (the first pull only stores the baseline). This is the soft reload: the app refreshes its data without reloading the page;
- `app.sync:beforeForceReload`: emitted before the page is reloaded (the hard reload), to flush local data;
- `app.update:pending`: a new version is waiting because the app is busy. Call `sync.apply_pending_update()` when the user reaches a safe place (eg: home page).

Hard reload (new code) happens only when `is_safe_to_reload()` is true, or when a 409 comes with `force_reload_on_outdated` set. Otherwise it waits for `apply_pending_update()`. A reload blocked by the reload guard (one reload per version within 5 minutes, to avoid loops during a deploy) is not dropped: it is retried when the guard expires.

The sync starts on `bus:<notification_type>` (default `app.sync`), `bus:reconnect`, `bus:outdated`, `app.version:changed` (a response header differs) and `app.version:outdated` (409). Notifications carrying another `app_id` are ignored.

Failed pulls are retried with backoff, and not while the device is offline. At most one automatic reload is made per version within 5 minutes.
