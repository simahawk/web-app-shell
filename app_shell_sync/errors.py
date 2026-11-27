# Copyright 2026 Camptocamp SA (http://www.camptocamp.com)
# @author Simone Orsi <simone.orsi@camptocamp.com>
# License LGPL-3.0 or later (http://www.gnu.org/licenses/lgpl.html).

from werkzeug.exceptions import Conflict


class AppOutdatedError(Conflict):
    """The client runs a version of the app the server does not support.

    It's a plain 409: any HTTP binding turns it into a response, a JSON
    dispatcher included (it adds `rest_json_info` to the body).
    """

    description = "The app is outdated, it must be reloaded."

    def __init__(self, version=None):
        """Keep the version the client must load.

        :param version: version of the app served by the server
        """
        super().__init__()
        self.version = version
        self.rest_json_info = {"version": version}
