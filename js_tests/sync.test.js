// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

import event_hub from "../app_shell_core/static/src/services/event_hub.esm.js";
import {start_sync} from "../app_shell_sync/static/src/services/sync.esm.js";

// Storage kept in memory, like `window.localStorage`
const memory_storage = () => {
    const data = new Map();
    return {
        getItem: (key) => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => data.set(key, String(value)),
    };
};

// Sync with no jitter, so that the pull is made right away
const make_sync = (options = {}) =>
    start_sync({
        event_hub,
        pull: vi.fn().mockResolvedValue({version: "1", data_hashes: {}}),
        loaded_version: "1",
        reload: vi.fn(),
        is_safe_to_reload: () => true,
        storage: memory_storage(),
        random: () => 0,
        ...options,
    });

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    event_hub.off();
});

describe("sync", () => {
    it("pulls the state when a notification of the app is received", async () => {
        const sync = make_sync();
        event_hub.emit("bus:app.sync", {});
        await vi.advanceTimersByTimeAsync(0);
        expect(sync.pull).toHaveBeenCalledTimes(1);
    });

    it("ignores the notifications carrying the identifier of another app", async () => {
        const sync = make_sync({app_id: "shopfloor.app:3"});
        event_hub.emit("bus:app.sync", {app_id: "shopfloor.app:4"});
        await vi.advanceTimersByTimeAsync(0);
        expect(sync.pull).not.toHaveBeenCalled();
    });

    it("pulls the state for a notification carrying the identifier of the app", async () => {
        const sync = make_sync({app_id: "shopfloor.app:3"});
        event_hub.emit("bus:app.sync", {app_id: "shopfloor.app:3"});
        await vi.advanceTimersByTimeAsync(0);
        expect(sync.pull).toHaveBeenCalledTimes(1);
    });

    it("pulls the state when the bus reconnects", async () => {
        const sync = make_sync();
        event_hub.emit("bus:reconnect");
        await vi.advanceTimersByTimeAsync(0);
        expect(sync.pull).toHaveBeenCalledTimes(1);
    });

    it("does not pull the state without a notification", async () => {
        const sync = make_sync();
        await vi.advanceTimersByTimeAsync(60000);
        expect(sync.pull).not.toHaveBeenCalled();
    });

    it("delays the pull by a jitter drawn between zero and the max", async () => {
        const sync = make_sync({random: () => 0.5, max_jitter: 10000});
        event_hub.emit("bus:app.sync");
        await vi.advanceTimersByTimeAsync(4999);
        expect(sync.pull).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(sync.pull).toHaveBeenCalledTimes(1);
    });

    it("merges the notifications received while a pull is waiting", async () => {
        const sync = make_sync({random: () => 0.5, max_jitter: 10000});
        event_hub.emit("bus:app.sync");
        event_hub.emit("bus:app.sync");
        await vi.advanceTimersByTimeAsync(10000);
        expect(sync.pull).toHaveBeenCalledTimes(1);
    });

    it("stores the baseline of the data hashes without emitting an update", async () => {
        const listener = vi.fn();
        event_hub.on("app.sync:update", listener);
        const sync = make_sync({
            pull: vi.fn().mockResolvedValue({version: "1", data_hashes: {config: "a"}}),
        });
        await sync.sync();
        expect(listener).not.toHaveBeenCalled();
    });

    it("emits the keys whose data hash changed", async () => {
        const listener = vi.fn();
        event_hub.on("app.sync:update", listener);
        const pull = vi
            .fn()
            .mockResolvedValueOnce({
                version: "1",
                data_hashes: {config: "a", menu: "b"},
            })
            .mockResolvedValueOnce({
                version: "1",
                data_hashes: {config: "c", menu: "b"},
            });
        const sync = make_sync({pull});
        await sync.sync();
        await sync.sync();
        expect(listener).toHaveBeenCalledWith(
            expect.objectContaining({keys: ["config"]})
        );
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it("emits the keys removed from the data", async () => {
        const listener = vi.fn();
        event_hub.on("app.sync:update", listener);
        const pull = vi
            .fn()
            .mockResolvedValueOnce({
                version: "1",
                data_hashes: {config: "a", menu: "b"},
            })
            .mockResolvedValueOnce({version: "1", data_hashes: {config: "a"}});
        const sync = make_sync({pull});
        await sync.sync();
        await sync.sync();
        expect(listener).toHaveBeenCalledWith(
            expect.objectContaining({keys: ["menu"]})
        );
    });

    it("reloads the page when the server runs another version", async () => {
        const sync = make_sync({
            pull: vi.fn().mockResolvedValue({version: "2", data_hashes: {}}),
        });
        await sync.sync();
        expect(sync.reload).toHaveBeenCalledTimes(1);
    });

    it("keeps the update pending while the app is busy", async () => {
        let safe = false;
        const sync = make_sync({
            is_safe_to_reload: () => safe,
            pull: vi.fn().mockResolvedValue({version: "2", data_hashes: {}}),
        });
        await sync.sync();
        expect(sync.reload).not.toHaveBeenCalled();
        expect(sync.pending_update).toEqual({version: "2", force: false});
        safe = true;
        sync.apply_pending_update();
        expect(sync.reload).toHaveBeenCalledTimes(1);
    });

    it("emits app.update:pending while the app is busy", () => {
        const listener = vi.fn();
        event_hub.on("app.update:pending", listener);
        const sync = make_sync({is_safe_to_reload: () => false});
        sync.request_update("2");
        expect(listener).toHaveBeenCalledWith("2");
        expect(sync.reload).not.toHaveBeenCalled();
    });

    it("reloads when the bus reports the code is outdated", () => {
        const sync = make_sync();
        event_hub.emit("bus:outdated");
        expect(sync.reload).toHaveBeenCalledTimes(1);
    });

    it("waits for the app to be idle on an outdated client when forced reload is off", () => {
        const sync = make_sync({
            is_safe_to_reload: () => false,
            force_reload_on_outdated: false,
        });
        event_hub.emit("app.version:outdated", "2");
        expect(sync.reload).not.toHaveBeenCalled();
        expect(sync.pending_update).toEqual({version: "2", force: false});
    });

    it("gives the pulled data with the changed keys to the update event", async () => {
        const listener = vi.fn();
        event_hub.on("app.sync:update", listener);
        const pull = vi
            .fn()
            .mockResolvedValueOnce({version: "1", data_hashes: {config: "a"}, data: {}})
            .mockResolvedValueOnce({
                version: "1",
                data_hashes: {config: "b"},
                data: {config: {lang: "fr"}},
            });
        const sync = make_sync({pull});
        await sync.sync();
        await sync.sync();
        expect(listener).toHaveBeenCalledWith({
            keys: ["config"],
            data: {config: {lang: "fr"}},
        });
    });

    it("reloads on an outdated client even when the app is busy", () => {
        const sync = make_sync({is_safe_to_reload: () => false});
        event_hub.emit("app.version:outdated", "2");
        expect(sync.reload).toHaveBeenCalledTimes(1);
    });

    it("emits the event before reloading, so that the app can flush data", () => {
        const order = [];
        event_hub.on("app.sync:beforeForceReload", () => order.push("before"));
        const sync = make_sync({reload: () => order.push("reload")});
        sync.request_update("2");
        expect(order).toEqual(["before", "reload"]);
    });

    it("reloads at most once per version within the reload interval", () => {
        let now = 0;
        const sync = make_sync({now: () => now, reload_interval: 1000});
        sync.request_update("2");
        sync.request_update("2");
        expect(sync.reload).toHaveBeenCalledTimes(1);
        now = 1000;
        sync.request_update("2");
        expect(sync.reload).toHaveBeenCalledTimes(2);
    });

    it("keeps an update blocked by the reload guard pending, then retries it", async () => {
        let now = 0;
        const sync = make_sync({now: () => now, reload_interval: 1000});
        sync.request_update("2");
        sync.request_update("2");
        expect(sync.reload).toHaveBeenCalledTimes(1);
        expect(sync.pending_update).toEqual({version: "2", force: false});
        now = 1000;
        await vi.advanceTimersByTimeAsync(1000);
        expect(sync.reload).toHaveBeenCalledTimes(2);
        expect(sync.pending_update).toBeNull();
    });

    it("keeps the forced reload when the guard blocks it and the app is busy", async () => {
        let now = 0;
        const sync = make_sync({
            now: () => now,
            reload_interval: 1000,
            is_safe_to_reload: () => false,
        });
        sync.request_update("2", {force: true});
        sync.request_update("2", {force: true});
        expect(sync.reload).toHaveBeenCalledTimes(1);
        now = 1000;
        await vi.advanceTimersByTimeAsync(1000);
        expect(sync.reload).toHaveBeenCalledTimes(2);
    });

    it("reloads for another version right away", () => {
        const sync = make_sync({now: () => 0});
        sync.request_update("2");
        sync.request_update("3");
        expect(sync.reload).toHaveBeenCalledTimes(2);
    });

    it("retries a failed pull with a growing delay", async () => {
        const pull = vi
            .fn()
            .mockRejectedValueOnce(new Error("down"))
            .mockRejectedValueOnce(new Error("down"))
            .mockResolvedValue({version: "1", data_hashes: {}});
        const sync = make_sync({pull, retry_base: 1000, retry_max: 60000});
        await sync.sync();
        expect(pull).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(999);
        expect(pull).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(pull).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(2000);
        expect(pull).toHaveBeenCalledTimes(3);
    });

    it("does not retry while the device is offline", async () => {
        const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
        const pull = vi.fn().mockRejectedValue(new Error("down"));
        const sync = make_sync({pull});
        await sync.sync();
        await vi.advanceTimersByTimeAsync(60000);
        expect(pull).toHaveBeenCalledTimes(1);
        online.mockRestore();
    });
});

describe("sync route", () => {
    let original_fetch = null;

    beforeEach(() => {
        original_fetch = window.fetch;
    });

    afterEach(() => {
        window.fetch = original_fetch;
    });

    const response = (status, body = {}) => ({
        status,
        ok: status >= 200 && status < 300,
        json: () => Promise.resolve(body),
    });

    const make_route_sync = (options = {}) =>
        make_sync({pull: undefined, sync_route: "/appshell/my.app:3/sync", ...options});

    it("posts to the sync route with the version of the code and the app headers", async () => {
        window.fetch = vi.fn().mockResolvedValue(response(200, {data_hashes: {}}));
        const sync = make_route_sync({get_headers: () => ({"API-KEY": "secret"})});
        await sync.sync();
        expect(window.fetch).toHaveBeenCalledWith("/appshell/my.app:3/sync", {
            method: "POST",
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json",
                "API-KEY": "secret",
                "APP-VERSION": "1",
            },
            body: "{}",
        });
    });

    it("applies the state pulled from the sync route", async () => {
        const listener = vi.fn();
        event_hub.on("app.sync:update", listener);
        window.fetch = vi
            .fn()
            .mockResolvedValueOnce(response(200, {data_hashes: {config: "a"}}))
            .mockResolvedValueOnce(
                response(200, {data_hashes: {config: "b"}, data: {config: 1}})
            );
        const sync = make_route_sync();
        await sync.sync();
        await sync.sync();
        expect(listener).toHaveBeenCalledWith({keys: ["config"], data: {config: 1}});
    });

    it("starts the update, without retry, when the server answers 409", async () => {
        window.fetch = vi.fn().mockResolvedValue(response(409, {version: "3"}));
        const sync = make_route_sync({is_safe_to_reload: () => false});
        await sync.sync();
        expect(sync.reload).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(60000);
        expect(window.fetch).toHaveBeenCalledTimes(1);
    });

    it("retries when the server answers an error", async () => {
        window.fetch = vi.fn().mockResolvedValue(response(500));
        const sync = make_route_sync({retry_base: 1000});
        await sync.sync();
        await vi.advanceTimersByTimeAsync(1000);
        expect(window.fetch).toHaveBeenCalledTimes(2);
    });

    it("needs a sync route or a pull", () => {
        expect(() => make_sync({pull: undefined})).toThrow("AppSync needs");
    });
});
