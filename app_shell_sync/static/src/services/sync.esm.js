/**
 * Copyright 2026 Camptocamp SA (http://www.camptocamp.com)
 * @author Simone Orsi <simone.orsi@camptocamp.com>
 * License LGPL-3.0 or later (http://www.gnu.org/licenses/lgpl.html).
 */

/*
 * Sync of a single page app with the server, without polling.
 *
 * A sync is started by events only:
 * - a bus notification of the app (`bus:<notification_type>`): a hint that
 *   something changed, the state is always pulled from the server;
 * - the bus reconnecting (`bus:reconnect`): notifications may have been missed;
 * - a version change: `app.version:changed` (eg: a response header differs)
 *   or `app.version:outdated` (the server answers 409 to an outdated client).
 *
 * The state is pulled with a POST to `sync_route`, given by the app info (the
 * app can serve it anywhere), or by the `pull()` of the app if it has its own
 * transport. It resolves with `{version, data_hashes, data}`. For each data
 * key whose hash changed, `app.sync:update` is emitted with `{keys, data}`:
 * the changed keys and the pulled data. The first pull only stores the
 * baseline. A failed pull is retried with backoff.
 *
 * A different version reloads the page, unless the app is busy
 * (`is_safe_to_reload`): the reload then waits for `apply_pending_update()`.
 * At most one automatic reload per version is made within `reload_interval`,
 * so that an old server answering after a deploy does not reload in a loop.
 */

const DATA_HASHES_KEY = "app_shell_sync_data_hashes";
const LAST_RELOAD_KEY = "app_shell_sync_last_reload";

export class AppSync {
    /**
     * @param {Object} options
     * @param {Object} options.event_hub: event hub used for the events
     * @param {String} [options.sync_route]: route of the sync endpoint, from the
     *  app info. Required unless the app gives its own `pull`.
     * @param {Function} [options.pull]: async () => ({version, data_hashes,
     *  data}), instead of the POST to `sync_route`. Resolves null when the client
     *  was told it is outdated.
     * @param {Function} [options.get_headers]: () => Object, headers added to
     *  the POST to `sync_route` (eg: the API key of the app)
     * @param {String} options.loaded_version: version of the code running
     * @param {Function} options.reload: reloads the page
     * @param {Function} options.is_safe_to_reload: () => Boolean, false when
     *  the user is busy (eg: in the middle of a scenario)
     * @param {String} [options.notification_type="app.sync"]: type of the bus
     *  notifications triggering a sync
     * @param {String} [options.app_id]: identifier of the app (eg:
     *  `shopfloor.app:3`). Notifications carrying another one are ignored.
     * @param {Boolean} [options.force_reload_on_outdated=true]: when the server
     *  answers 409, reload even if the app is busy. Set to false to wait for
     *  the app to be idle, as for any other update.
     * @param {Object} [options.storage]: `{getItem, setItem}`, default is
     *  `window.localStorage`. Sync state lives there, whatever the app storage.
     * @param {Function} [options.random=Math.random]: jitter source
     * @param {Function} [options.now=Date.now]: clock
     * @param {Number} [options.max_jitter=10000]: max delay (ms) before a sync
     *  triggered by a notification, so that all the devices do not pull at once
     * @param {Number} [options.retry_base=1000]: first retry delay (ms)
     * @param {Number} [options.retry_max=60000]: max retry delay (ms)
     * @param {Number} [options.reload_interval=300000]: min delay (ms) between
     *  two automatic reloads for the same version
     */
    constructor({
        event_hub,
        sync_route,
        pull,
        get_headers = () => ({}),
        loaded_version,
        reload,
        is_safe_to_reload,
        notification_type = "app.sync",
        app_id,
        force_reload_on_outdated = true,
        storage,
        random = Math.random,
        now = Date.now,
        max_jitter = 10000,
        retry_base = 1000,
        retry_max = 60000,
        reload_interval = 5 * 60 * 1000,
    }) {
        if (!pull && !sync_route) {
            throw new Error("AppSync needs a `sync_route` or a `pull`");
        }
        this.event_hub = event_hub;
        this.sync_route = sync_route;
        this.get_headers = get_headers;
        this.pull = pull || (() => this._pull_from_route());
        this.loaded_version = loaded_version;
        this.reload = reload;
        this.is_safe_to_reload = is_safe_to_reload;
        this.notification_type = notification_type;
        this.app_id = app_id;
        this.force_reload_on_outdated = force_reload_on_outdated;
        this.storage = storage || window.localStorage;
        this.random = random;
        this.now = now;
        this.max_jitter = max_jitter;
        this.retry_base = retry_base;
        this.retry_max = retry_max;
        this.reload_interval = reload_interval;
        // `{version}` of an update waiting for a safe moment, or null
        this.pending_update = null;
        this._sync_timer = null;
        this._retry_timer = null;
        this._failures = 0;
    }

    /**
     * Listen to the events starting a sync or an update.
     */
    start() {
        const hub = this.event_hub;
        hub.on(`bus:${this.notification_type}`, (payload) =>
            this._on_notification(payload)
        );
        hub.on("bus:reconnect", () => this.schedule_sync());
        hub.on("bus:outdated", () => this.request_update());
        hub.on("app.version:changed", (version) => this.request_update(version));
        hub.on("app.version:outdated", (version) =>
            this.request_update(version, {force: this.force_reload_on_outdated})
        );
    }

    /**
     * Start a sync for a notification of this app, ignore the others.
     *
     * @param {Object} payload: payload of the notification, with its `app_id`
     */
    _on_notification(payload) {
        const other_app =
            payload?.app_id && this.app_id && payload.app_id !== this.app_id;
        if (!other_app) {
            this.schedule_sync();
        }
    }

    /**
     * Pull the state from the server, after a random delay.
     *
     * Calls made while a sync is waiting are merged into it.
     */
    schedule_sync() {
        if (this._sync_timer) {
            return;
        }
        const delay = Math.floor(this.random() * this.max_jitter);
        this._sync_timer = setTimeout(() => {
            this._sync_timer = null;
            this.sync();
        }, delay);
    }

    /**
     * Pull the state now, and retry with backoff if it fails.
     *
     * @returns {Promise<Boolean>} true if the state was pulled
     */
    async sync() {
        clearTimeout(this._retry_timer);
        try {
            const state = await this.pull();
            this._failures = 0;
            if (state) {
                this._apply_state(state);
            }
            return Boolean(state);
        } catch (error) {
            this._failures += 1;
            console.warn("Sync: pull failed", error);
            this._schedule_retry();
            return false;
        }
    }

    /**
     * Pull the state with a POST to `sync_route`: the default pull.
     *
     * The call carries the version of the code run (`APP-VERSION`), so that the
     * server tells if it still supports this client: a 409 starts the update
     * (`app.version:outdated`) and there is no state to apply, nor retry.
     *
     * @returns {Promise<Object|null>} the state, null if the client is outdated
     */
    async _pull_from_route() {
        const headers = {"Content-Type": "application/json", ...this.get_headers()};
        if (this.loaded_version) {
            headers["APP-VERSION"] = this.loaded_version;
        }
        const response = await window.fetch(this.sync_route, {
            method: "POST",
            credentials: "same-origin",
            headers,
            body: "{}",
        });
        if (response.status === 409) {
            const body = await response.json().catch(() => ({}));
            this.event_hub.emit("app.version:outdated", body.version);
            return null;
        }
        if (!response.ok) {
            throw new Error(`Sync failed with status ${response.status}`);
        }
        return response.json();
    }

    /**
     * Update the app when it is safe, or as soon as it is.
     *
     * @param {String} version: version to load, unknown if omitted
     * @param {Object} options
     * @param {Boolean} options.force: reload even if the app is busy
     *  (eg: the server does not talk to the code anymore)
     */
    request_update(version, {force = false} = {}) {
        if (!force && !this.is_safe_to_reload()) {
            this.pending_update = {version, force: false};
            this.event_hub.emit("app.update:pending", version);
            return;
        }
        const remaining = this._reload_guard_remaining(version);
        if (remaining > 0) {
            // Reloaded for this version a moment ago: the page may have been
            // served by an old server during a deploy. Do not loop, but do not
            // stay outdated either: retry once the guard has expired.
            this.pending_update = {version, force};
            clearTimeout(this._guard_timer);
            this._guard_timer = setTimeout(
                () => this.apply_pending_update(),
                remaining
            );
            return;
        }
        this.pending_update = null;
        this.event_hub.emit("app.sync:beforeForceReload", version);
        this._store(LAST_RELOAD_KEY, {version: String(version), at: this.now()});
        this.reload();
    }

    /**
     * Apply an update postponed because the app was busy.
     *
     * Call it when the user reaches a safe place, eg: the home page.
     */
    apply_pending_update() {
        if (this.pending_update) {
            const {version, force} = this.pending_update;
            this.request_update(version, {force});
        }
    }

    _apply_state({version, data_hashes = {}, data = {}}) {
        if (version && this.loaded_version && version !== this.loaded_version) {
            this.request_update(version);
        }
        const stored = this._load(DATA_HASHES_KEY);
        if (stored) {
            const keys = new Set([...Object.keys(stored), ...Object.keys(data_hashes)]);
            const changed = [...keys].filter((key) => stored[key] !== data_hashes[key]);
            if (changed.length) {
                this.event_hub.emit("app.sync:update", {keys: changed, data});
            }
        }
        this._store(DATA_HASHES_KEY, data_hashes);
    }

    _schedule_retry() {
        // Offline: the bus reconnecting starts the next sync
        if (!navigator.onLine) {
            return;
        }
        const delay = Math.min(
            this.retry_max,
            this.retry_base * 2 ** (this._failures - 1)
        );
        this._retry_timer = setTimeout(() => this.sync(), delay);
    }

    _reload_guard_remaining(version) {
        // Time (ms) left before a new reload for this version is allowed
        const last = this._load(LAST_RELOAD_KEY);
        if (!last || last.version !== String(version)) {
            return 0;
        }
        return Math.max(0, this.reload_interval - (this.now() - last.at));
    }

    _load(key) {
        try {
            return JSON.parse(this.storage.getItem(key));
        } catch {
            return null;
        }
    }

    _store(key, value) {
        try {
            this.storage.setItem(key, JSON.stringify(value));
        } catch {
            // Storage not available: the reload guard and the baseline are lost
        }
    }
}

/**
 * Start the sync of the app.
 *
 * @param {Object} options: see `AppSync`
 * @returns {AppSync}
 */
export const start_sync = function (options) {
    const sync = new AppSync(options);
    sync.start();
    return sync;
};
