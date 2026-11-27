Provide the pull of the state, which calls the sync endpoint of the app and resolves with `{version, data_hashes}`, then start the sync:

    import event_hub from "/app_shell_core/static/src/services/event_hub.esm.js";
    import {start_sync} from "/app_shell_sync/static/src/services/sync.esm.js";

    const sync = start_sync({
        event_hub,
        pull: () => fetch_sync_state(),
        loaded_version: app_info.assets_version,
        reload: () => window.location.reload(),
        is_safe_to_reload: () => !in_scenario(),
    });

    event_hub.on("app.sync:update", (changed_keys) => {});

Events:

- `app.sync:update`: the keys whose data hash changed since the last pull (the first pull only stores the baseline);
- `app.sync:beforeForceReload`: emitted before the page is reloaded, to flush local data;
- `app.update:pending`: a new version is waiting because the app is busy, call `sync.apply_pending_update()` when the user reaches a safe place (eg: home page).

The sync starts on `bus:<notification_type>` (default `app.sync`), `bus:reconnect`, `bus:outdated`, `app.version:changed` (a response header differs) and `app.version:outdated` (the server answers 409 to an outdated client, the page is reloaded even when the app is busy).

Failed pulls are retried with backoff, and not while the device is offline. At most one automatic reload is made per version within 5 minutes.
