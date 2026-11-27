// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

import event_hub from "../app_shell_core/static/src/services/event_hub.esm.js";
import {start_bus} from "../app_shell_bus/static/src/services/bus.esm.js";

// Odoo's worker is replaced by a fake: the tests drive its messages
class FakeWorker {
    constructor(url, options) {
        this.url = url;
        this.options = options;
        this.sent = [];
        this.listeners = {};
        FakeWorker.instances.push(this);
    }

    addEventListener(type, fn) {
        this.listeners[type] = fn;
    }

    postMessage(message) {
        this.sent.push(message);
    }

    // Message from the worker to the client
    receive(type, data) {
        this.listeners.message({data: {type, data}});
    }
}
FakeWorker.instances = [];

const OPTIONS = {
    name: "my_app",
    worker_version: "1.2.3",
    channels: ["my_app/channel"],
};

beforeEach(() => {
    FakeWorker.instances = [];
    window.Worker = FakeWorker;
    window.localStorage.clear();
});

afterEach(() => {
    delete window.Worker;
    event_hub.off();
});

const worker = () => FakeWorker.instances[0];
const actions = () => worker().sent.map(({action}) => action);

describe("bus", () => {
    it("returns no bus when workers are not supported", () => {
        delete window.Worker;
        expect(start_bus({...OPTIONS, event_hub})).toBeNull();
    });

    it("starts Odoo's websocket worker at the expected version", () => {
        start_bus({...OPTIONS, event_hub});
        expect(FakeWorker.instances).toHaveLength(1);
        expect(worker().url).toBe("/bus/websocket_worker_bundle?v=1.2.3");
        expect(worker().options.name).toBe("app_shell_bus:my_app:websocket_worker");
    });

    it("initializes the connection with the websocket url of the version", () => {
        start_bus({...OPTIONS, event_hub});
        const [message] = worker().sent;
        expect(message.action).toBe("initialize_connection");
        expect(message.data.websocketURL).toBe(
            `${window.location.origin.replace(/^http/, "ws")}/websocket?version=1.2.3`
        );
    });

    it("resumes from the last notification stored for the bus", () => {
        window.localStorage.setItem("app_shell_bus_last_notification_id_my_app", "42");
        start_bus({...OPTIONS, event_hub});
        expect(worker().sent[0].data.lastNotificationId).toBe(42);
    });

    it("starts from zero when no notification was received yet", () => {
        start_bus({...OPTIONS, event_hub});
        expect(worker().sent[0].data.lastNotificationId).toBe(0);
    });

    it("adds the channels then starts once the worker is initialized", () => {
        start_bus({...OPTIONS, channels: ["a", "b"], event_hub});
        worker().sent = [];
        worker().receive("initialized");
        expect(worker().sent).toEqual([
            {action: "add_channel", data: "a"},
            {action: "add_channel", data: "b"},
            {action: "start", data: undefined},
        ]);
    });

    it("emits notifications on the event hub with their payload and id", () => {
        const listener = vi.fn();
        event_hub.on("bus:my.type", listener);
        start_bus({...OPTIONS, event_hub});
        worker().receive("notification", [
            {id: 7, message: {type: "my.type", payload: {n: 1}}},
        ]);
        expect(listener).toHaveBeenCalledWith({n: 1}, {id: 7});
    });

    it("stores the id of the last notification received", () => {
        start_bus({...OPTIONS, event_hub});
        worker().receive("notification", [
            {id: 7, message: {type: "a", payload: {}}},
            {id: 9, message: {type: "b", payload: {}}},
        ]);
        expect(
            window.localStorage.getItem("app_shell_bus_last_notification_id_my_app")
        ).toBe("9");
    });

    it("does not emit notifications on the events of other types", () => {
        const listener = vi.fn();
        event_hub.on("bus:other.type", listener);
        start_bus({...OPTIONS, event_hub});
        worker().receive("notification", [
            {id: 1, message: {type: "my.type", payload: {}}},
        ]);
        expect(listener).not.toHaveBeenCalled();
    });

    it("emits the worker connection events on the event hub", () => {
        const handlers = {
            connect: vi.fn(),
            reconnect: vi.fn(),
            disconnect: vi.fn(),
            outdated: vi.fn(),
        };
        Object.entries(handlers).forEach(([name, fn]) =>
            event_hub.on(`bus:${name}`, fn)
        );
        start_bus({...OPTIONS, event_hub});
        worker().receive("connect", "c");
        worker().receive("reconnect", "r");
        worker().receive("disconnect", "d");
        worker().receive("outdated", "o");
        expect(handlers.connect).toHaveBeenCalledWith("c");
        expect(handlers.reconnect).toHaveBeenCalledWith("r");
        expect(handlers.disconnect).toHaveBeenCalledWith("d");
        expect(handlers.outdated).toHaveBeenCalledWith("o");
    });

    it("keeps the state reported by the worker", () => {
        const bus = start_bus({...OPTIONS, event_hub});
        worker().receive("worker_state_updated", "CONNECTED");
        expect(bus.state).toBe("CONNECTED");
    });
});
