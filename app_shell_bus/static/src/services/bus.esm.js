/**
 * Copyright 2026 Camptocamp SA (http://www.camptocamp.com)
 * @author Simone Orsi <simone.orsi@camptocamp.com>
 * License LGPL-3.0 or later (http://www.gnu.org/licenses/lgpl.html).
 */

/*
 * Client for Odoo's bus (WebSocket) in a single page app, without Odoo's
 * web client.
 *
 * It reuses Odoo's websocket worker (`/bus/websocket_worker_bundle`), a
 * self-contained bundle which handles the connection: reconnection with
 * backoff, keep-alive, subscription, missed notifications, version check.
 * This module only talks to the worker, like Odoo's `bus_service` does.
 *
 *   import {start_bus} from "/app_shell_bus/static/src/services/bus.esm.js";
 *
 *   const bus = start_bus({
 *       name: "my_app",
 *       worker_version: "...",
 *       channels: ["my_app/channel"],
 *       event_hub,
 *   });
 *
 * Notifications are emitted on the event hub as `bus:<type>`, with their
 * payload and `{id}`, eg: `event_hub.on("bus:app.sync", (payload) => ...)`.
 * Worker events are emitted as `bus:connect`, `bus:reconnect`,
 * `bus:disconnect` and `bus:outdated`.
 *
 * The event hub is given, not imported: the module works with any copy of it.
 */

// Slightly delay the reconnection when coming back online
// as the network is not ready yet. Same as Odoo's bus_service.
const BACK_ONLINE_RECONNECT_DELAY = 5000;

const LAST_ID_STORAGE_PREFIX = "app_shell_bus_last_notification_id_";

export class AppBus {
    /**
     * @param {Object} options
     * @param {String} options.name: unique name of the bus (eg: app tech name).
     *  It names the worker: one worker (hence one connection) per name.
     * @param {String} options.worker_version: version of Odoo's websocket worker
     * @param {Array} options.channels: channels to subscribe to
     * @param {Object} options.event_hub: event hub receiving the events
     */
    constructor({name, worker_version, channels = [], event_hub}) {
        this.name = name;
        this.worker_version = worker_version;
        this.channels = channels;
        this.event_hub = event_hub;
        this.state = "IDLE";
        this.worker = null;
        this.port = null;
        this._use_shared_worker = "SharedWorker" in window;
        this._initialized = false;
        this._back_online_timeout = null;
    }

    start() {
        if (this.worker) {
            return;
        }
        this._start_worker();
        window.addEventListener("online", () => {
            this._back_online_timeout = window.setTimeout(
                () => this._post("start"),
                BACK_ONLINE_RECONNECT_DELAY
            );
        });
        window.addEventListener("offline", () => {
            window.clearTimeout(this._back_online_timeout);
            this._post("stop");
        });
        window.addEventListener("pagehide", ({persisted}) => {
            if (!persisted) {
                // Page is unloaded: disconnect this client from the worker
                this._post("leave");
            }
        });
    }

    stop() {
        this._post("leave");
    }

    _start_worker() {
        const url = `/bus/websocket_worker_bundle?v=${this.worker_version}`;
        // NOTE: the worker relies on its name to know if it's shared.
        // Each bus has its own worker: the worker sends every notification
        // to all its clients, w/o the channel.
        if (this._use_shared_worker) {
            this.worker = new window.SharedWorker(url, {
                name: `app_shell_bus:${this.name}:websocket_shared_worker`,
            });
            this.port = this.worker.port;
        } else {
            this.worker = new window.Worker(url, {
                name: `app_shell_bus:${this.name}:websocket_worker`,
            });
            this.port = this.worker;
        }
        this.worker.addEventListener("error", () => {
            if (!this._initialized && this._use_shared_worker) {
                console.warn("Bus: SharedWorker failed, fallback on Worker.");
                this._use_shared_worker = false;
                this.worker = null;
                this._start_worker();
            }
        });
        this.port.addEventListener("message", (ev) => this._on_message(ev.data));
        if (this._use_shared_worker) {
            this.port.start();
        }
        const ws_base = window.location.origin.replace(/^http/, "ws");
        this._post("initialize_connection", {
            websocketURL: `${ws_base}/websocket?version=${this.worker_version}`,
            db: undefined,
            debug: "",
            lastNotificationId: this._get_last_notification_id(),
            // Undefined = user not known: do not reset the connection
            // when other clients of the worker have a different user.
            uid: undefined,
            startTs: Date.now(),
        });
    }

    _post(action, data) {
        if (this.port) {
            this.port.postMessage({action, data});
        }
    }

    _on_message({type, data}) {
        switch (type) {
            case "initialized":
                this._initialized = true;
                this.channels.forEach((channel) => this._post("add_channel", channel));
                this._post("start");
                break;
            case "worker_state_updated":
                this.state = data;
                break;
            case "notification":
                this._handle_notifications(data);
                break;
            case "connect":
            case "reconnect":
            case "disconnect":
            case "outdated":
                this.event_hub.emit("bus:" + type, data);
                break;
        }
    }

    _handle_notifications(notifications) {
        this._set_last_notification_id(notifications[notifications.length - 1].id);
        for (const {id, message} of notifications) {
            console.debug("Bus: notification", message.type, message.payload, {id});
            this.event_hub.emit("bus:" + message.type, message.payload, {id});
        }
    }

    _get_last_notification_id() {
        try {
            return Number(
                window.localStorage.getItem(LAST_ID_STORAGE_PREFIX + this.name) || 0
            );
        } catch {
            return 0;
        }
    }

    _set_last_notification_id(id) {
        try {
            window.localStorage.setItem(LAST_ID_STORAGE_PREFIX + this.name, id);
        } catch {
            // Storage not available: missed notifications are not recovered
        }
    }
}

/**
 * Start a bus, if the browser supports workers.
 *
 * Whether the app should have a bus (eg: not in demo mode) is up to the app:
 * it calls this function only when it wants one.
 *
 * @param {Object} options: see `AppBus`
 * @returns {AppBus|null} the bus, null if workers are not supported
 */
export const start_bus = function (options) {
    if (!("Worker" in window)) {
        return null;
    }
    const bus = new AppBus(options);
    bus.start();
    return bus;
};
