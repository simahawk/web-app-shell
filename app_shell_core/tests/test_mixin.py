# Copyright 2026 Camptocamp SA (http://www.camptocamp.com)
# @author Simone Orsi <simone.orsi@camptocamp.com>
# License LGPL-3.0 or later (http://www.gnu.org/licenses/lgpl.html).

from odoo.tests.common import TransactionCase


class TestMixinLoaded(TransactionCase):
    def test_importmap_mixin_is_registered(self):
        """The module registers the import map mixin: apps can inherit it."""
        self.assertIn("app.shell.mixin.importmap", self.env.registry)
