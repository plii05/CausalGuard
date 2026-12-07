"""CausalGuard public API."""
from .analysis import diagnose
from .report import render_html

__all__ = ["diagnose", "render_html"]
