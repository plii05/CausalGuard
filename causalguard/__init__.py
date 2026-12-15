"""CausalGuard public API."""
from ._version import __version__
from .analysis import diagnose
from .report import render_html, render_brief

__all__ = ["__version__", "diagnose", "render_html", "render_brief"]
