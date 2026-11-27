# Copyright 2026 Camptocamp SA (http://www.camptocamp.com)
# @author Simone Orsi <simone.orsi@camptocamp.com>
# License LGPL-3.0 or later (http://www.gnu.org/licenses/lgpl.html).

from odoo import fields, models


class FakeApp(models.Model):
    """Minimal app inheriting the sync mixin, loaded by the tests only."""

    _name = "app.shell.fake.app"
    _inherit = ["app.shell.mixin.sync"]
    _description = "App shell: fake app for the tests"

    name = fields.Char()

    def get_app_bus_channel(self):
        """Return the bus channel of the fake app."""
        return f"fake_app/{self.name}"

    def get_app_sync_data(self):
        """Return one key of data, the name of the app."""
        return {"config": {"name": self.name}}

    def get_app_sync_version(self):
        """Return a fixed version."""
        return "2"

    def is_app_client_supported(self, client_version):
        """Support every client but the one on the `old` version."""
        return client_version != "old"
