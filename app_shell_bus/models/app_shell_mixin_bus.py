# Copyright 2026 Camptocamp SA (http://www.camptocamp.com)
# @author Simone Orsi <simone.orsi@camptocamp.com>
# License LGPL-3.0 or later (http://www.gnu.org/licenses/lgpl.html).

from odoo import models

from odoo.addons.bus.controllers.websocket import WebsocketConnectionHandler


class AppShellBusMixin(models.AbstractModel):
    """Connect a single page app to Odoo's bus.

    Inherit this mixin on the model describing your app, implement
    `get_app_bus_channel` and merge `get_app_bus_info()` into the app info,
    so that the client knows the channel and the version of the websocket
    worker expected by the server.
    """

    _name = "app.shell.mixin.bus"
    _description = "App shell: bus"

    def get_app_bus_channel(self):
        """Return the bus channel of the app.

        Required: implement it on the model inheriting the mixin.
        The channel is public: anybody can subscribe to it, even without
        a session (eg: with API key auth the websocket is not authenticated).
        Send only non-sensitive notifications to it.

        :return: string
        """
        raise NotImplementedError(
            f"`get_app_bus_channel` is not implemented on `{self._name}`"
        )

    def get_app_bus_info(self):
        """Return the bus settings to add to the app info.

        :return: dict with `websocket_worker_version` and `bus_channel`
        """
        self.ensure_one()
        return {
            # The websocket worker refuses to connect if its version
            # does not match the one of the server
            "websocket_worker_version": WebsocketConnectionHandler._VERSION,
            "bus_channel": self.get_app_bus_channel(),
        }

    def _send_app_bus_message(self, message_type, payload):
        """Send a notification to the bus channel of the app.

        :param message_type: string, eg: `app.sync`
        :param payload: JSON serializable dict, sent as is to the clients
        """
        self.ensure_one()
        self.env["bus.bus"]._sendone(
            self.get_app_bus_channel(), message_type, payload
        )
