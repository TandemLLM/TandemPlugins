"""Loads the plugin's engine modules the way the Lab host does, before the tests import them:
`engine/ext.py` as the package `tandem_lab_plugin_live_weights`, its siblings through it. The
engine's own modules (`server`, `engine`, `tools`) come from the TandemEngine checkout the tests run
against.
"""
import importlib.util
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PLUGIN = os.path.dirname(HERE)
PKG = "tandem_lab_plugin_live_weights"


def load_package():
    if PKG in sys.modules:
        return sys.modules[PKG]
    path = os.path.join(PLUGIN, "engine", "ext.py")
    spec = importlib.util.spec_from_file_location(PKG, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[PKG] = module
    spec.loader.exec_module(module)
    return module


load_package()
