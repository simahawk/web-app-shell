# Copyright 2026 Camptocamp SA (http://www.camptocamp.com)
# @author Simone Orsi <simone.orsi@camptocamp.com>
# License LGPL-3.0 or later (http://www.gnu.org/licenses/lgpl.html).

from odoo.tests import TransactionCase, tagged

APP_MODEL = "app.shell.fake.app"


class TestFakeAppTeardown(TransactionCase):
    """The fake app is gone once the test classes loading it are done.

    The test modules run in the alphabetical order: this one comes after the
    tests of the mixin, so it fails if their cleanup left the model behind.
    """

    def test_fake_app_is_not_in_the_registry(self):
        """The fake app model is not in the registry anymore."""
        self.assertNotIn(APP_MODEL, self.env.registry)

    def test_fake_app_is_not_a_child_of_the_mixin(self):
        """The mixin does not list the fake app among its children anymore."""
        mixin = self.env.registry["app.shell.mixin.sync"]
        self.assertNotIn(APP_MODEL, mixin._inherit_children)


@tagged("post_install", "-at_install")
class TestFakeAppTeardownPostInstall(TestFakeAppTeardown):
    """Same check after the tests of the route, which run post install."""

    # Odoo runs only the test methods defined on the class itself
    allow_inherited_tests_method = True
