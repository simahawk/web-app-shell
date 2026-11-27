# Copyright 2026 Camptocamp SA (http://www.camptocamp.com)
# @author Simone Orsi <simone.orsi@camptocamp.com>
# License LGPL-3.0 or later (http://www.gnu.org/licenses/lgpl.html).

import hashlib
import json

from odoo import _, api, fields, models
from odoo.exceptions import UserError


def _hash_value(value):
    """Return a stable hash of a JSON serializable value."""
    dumped = json.dumps(value, sort_keys=True, default=str)
    return hashlib.sha256(dumped.encode()).hexdigest()


class AppShellSyncMixin(models.AbstractModel):
    """Sync the state of a single page app with the server.

    Inherit this mixin on the model describing your app. Implement
    `get_app_sync_data` to return the data the app syncs, by key: the
    hashes and the notifications are computed from it.
    """

    _name = "app.shell.mixin.sync"
    _inherit = ["app.shell.mixin.bus"]
    _description = "App shell: sync"

    sync_on_config_change = fields.Boolean(
        string="Sync on config change",
        help="Notify the apps when their configuration changes, "
        "so that they sync it in background.",
    )
    force_reload_on_outdated = fields.Boolean(
        string="Force reload on outdated",
        default=True,
        groups="base.group_no_one",
        help="Technical setting, visible in debug mode only.\n"
        "When a client is outdated (the server answers 409), reload the page "
        "even if the app is busy, so that no stale client keeps running. "
        "Unset it only for an app that must never be interrupted: the "
        "outdated client then waits for the app to be idle.",
    )

    @api.model
    def get_app_from_identifier(self, app_id):
        """Return the app record of an app identifier.

        :param app_id: string `<model>:<id>`, eg: `shopfloor.app:3`
        :raises UserError: if the identifier does not match an app record
        :return: record of the app model
        """
        model_name, _sep, res_id = (app_id or "").partition(":")
        if model_name not in self.env or not res_id.isdigit():
            raise UserError(_("Unknown app: %s", app_id))
        if not hasattr(self.env[model_name], "get_app_sync_state"):
            raise UserError(_("Model %s is not an app", model_name))
        app = self.env[model_name].browse(int(res_id))
        if not app.exists():
            raise UserError(_("Unknown app: %s", app_id))
        return app

    def get_app_sync_data(self):
        """Return the data the app syncs, by key.

        Override it on the app model: the default is no data.

        :return: dict `{key: JSON serializable value}`
        """
        return {}

    def get_app_sync_state(self):
        """Return the state of the app pulled by the client.

        :return: dict with the `app_id`, the `data_hashes` of each key and
            the `data` itself
        """
        self.ensure_one()
        data = self.get_app_sync_data()
        return {
            "app_id": self.get_app_identifier(),
            "data_hashes": {key: _hash_value(value) for key, value in data.items()},
            "data": data,
        }

    def get_app_sync_info(self):
        """Return the sync settings to add to the app info.

        :return: dict with `force_reload_on_outdated`
        """
        self.ensure_one()
        # Technical setting readable in debug mode only: the client needs it
        # whoever the user is, so read it as superuser.
        return {"force_reload_on_outdated": self.sudo().force_reload_on_outdated}

    def _sync_notify(self, keys):
        """Notify the apps of the given data keys changed.

        Sent only to the apps with `sync_on_config_change` set.

        :param keys: list of the keys changed, eg: `["config"]`
        """
        for app in self.filtered("sync_on_config_change"):
            app._send_app_bus_message("app.sync", {"keys": list(keys)})
