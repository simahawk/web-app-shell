On the model describing the app, inherit `app.shell.mixin.bus`, implement `get_app_bus_channel` and merge `get_app_bus_info()` into the app info:

    def get_app_bus_channel(self):
        return f"my_app/{self.tech_name}"

    def _make_app_info(self, demo=False):
        info = super()._make_app_info(demo=demo)
        info.update(self.get_app_bus_info())
        return info

The app info then provides `bus_channel` and `websocket_worker_version`. In the page, start the bus when the app wants one (eg: not in demo mode):

    import event_hub from "/app_shell_core/static/src/services/event_hub.esm.js";
    import {start_bus} from "/app_shell_bus/static/src/services/bus.esm.js";

    const bus = start_bus({
        name: app_info.bus_channel,
        worker_version: app_info.websocket_worker_version,
        channels: [app_info.bus_channel],
        event_hub,
    });
    event_hub.on("bus:my.type", (payload, {id}) => {});

Send a notification from Python with `self._send_app_bus_message("my.type", payload)` on a record of the app.

Notifications are logged at debug level in the console. Worker events (`bus:connect`, `bus:reconnect`, `bus:disconnect`, `bus:outdated`) are emitted on the event hub too.
