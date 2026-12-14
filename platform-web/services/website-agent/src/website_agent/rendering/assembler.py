from __future__ import annotations

import re
from datetime import UTC, datetime
from pathlib import Path
from xml.etree import ElementTree as ET

from defusedxml.common import DefusedXmlException
from defusedxml.ElementTree import fromstring, tostring
from jinja2 import Environment, FileSystemLoader, select_autoescape

from website_agent.domain.spec import SiteSpec

TEMPLATES_DIR = Path(__file__).parent / "templates"
STATIC_DIR = Path(__file__).parent / "static"


class LayoutAssembler:
    """Assembles SiteSpec into a production-ready file tree of static HTML/CSS/assets."""

    def __init__(self) -> None:
        self._env = Environment(
            loader=FileSystemLoader(str(TEMPLATES_DIR)),
            autoescape=select_autoescape(["html", "xml"]),
        )
        self._base_css = self._read_file(STATIC_DIR / "base.css")

    def _read_file(self, path: Path) -> str:
        if path.exists():
            return path.read_text(encoding="utf-8")
        return ""

    def _load_theme_css(self, theme_name: str) -> str:
        theme_path = STATIC_DIR / "themes" / f"{theme_name}.css"
        return self._read_file(theme_path)

    def _sanitize_svg(self, svg: str) -> str:
        if len(svg.encode("utf-8")) > 50_000:
            raise ValueError("SVG exceeds 50 KB")
        try:
            root = fromstring(svg)
        except (ET.ParseError, DefusedXmlException) as exc:
            raise ValueError("SVG is not safe, well-formed XML") from exc

        allowed_tags = {
            "svg",
            "g",
            "path",
            "circle",
            "rect",
            "ellipse",
            "line",
            "polyline",
            "polygon",
            "title",
            "desc",
        }
        allowed_attributes = {
            "xmlns",
            "viewBox",
            "width",
            "height",
            "x",
            "y",
            "x1",
            "x2",
            "y1",
            "y2",
            "cx",
            "cy",
            "r",
            "rx",
            "ry",
            "d",
            "points",
            "fill",
            "fill-rule",
            "stroke",
            "stroke-width",
            "stroke-linecap",
            "stroke-linejoin",
            "opacity",
            "transform",
        }
        if root.tag.rsplit("}", 1)[-1] != "svg":
            raise ValueError("SVG root element is required")

        def clean(element: ET.Element) -> ET.Element:
            tag = element.tag.rsplit("}", 1)[-1]
            if tag not in allowed_tags:
                raise ValueError(f"Unsupported SVG element: {tag}")
            sanitized = ET.Element(tag)
            for name, value in element.attrib.items():
                attribute = name.rsplit("}", 1)[-1]
                if attribute not in allowed_attributes:
                    continue
                if attribute in {"fill", "stroke"} and not re.fullmatch(
                    r"(?:none|currentColor|#[0-9A-Fa-f]{3,8}|[a-zA-Z]{1,24})",
                    value,
                ):
                    continue
                if "url(" in value.casefold() or "javascript:" in value.casefold():
                    continue
                sanitized.set(attribute, value)
            sanitized.text = element.text
            sanitized.tail = element.tail
            for child in list(element):
                sanitized.append(clean(child))
            return sanitized

        sanitized_root = clean(root)
        sanitized_root.set("xmlns", "http://www.w3.org/2000/svg")
        if "viewBox" not in sanitized_root.attrib and not (
            "width" in sanitized_root.attrib and "height" in sanitized_root.attrib
        ):
            raise ValueError("SVG requires a viewBox or dimensions")
        return tostring(sanitized_root, encoding="unicode")

    def assemble(self, site: SiteSpec) -> dict[str, str]:
        """Returns dict of {relative_file_path: file_content}."""
        files: dict[str, str] = {}
        theme_css = self._load_theme_css(site.theme.value)
        current_year = datetime.now(UTC).year

        template = self._env.get_template("base.html")

        # 1. Render all HTML pages
        for page in site.pages:
            html = template.render(
                site=site,
                page=page,
                theme_css=theme_css,
                base_css=self._base_css,
                current_year=current_year,
            )
            filename = f"{page.slug}.html" if not page.slug.endswith(".html") else page.slug
            files[filename] = html

        # 2. Add site.css (for standalone reference or CDN caching)
        files["assets/site.css"] = f"{theme_css}\n{self._base_css}"

        # 3. Add logo asset if provided
        if site.brand.logo_svg:
            safe_svg = self._sanitize_svg(site.brand.logo_svg)
            if safe_svg:
                files["assets/logo.svg"] = safe_svg

        # 4. Add robots.txt
        files["robots.txt"] = "User-agent: *\nAllow: /\nSitemap: /sitemap.xml\n"

        # 5. Add sitemap.xml
        if site.custom_domain:
            base_url = f"https://{site.custom_domain}"
        elif site.subdomain:
            base_url = f"https://{site.subdomain}.cre8ivedistrict.app"
        else:
            base_url = "https://cre8ivedistrict.app"
        sitemap_items = "\n".join(
            f"  <url><loc>{base_url}/{p.slug}.html</loc><changefreq>weekly</changefreq></url>"
            for p in site.pages
        )
        files["sitemap.xml"] = (
            f'<?xml version="1.0" encoding="UTF-8"?>\n'
            f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
            f"{sitemap_items}\n"
            f"</urlset>"
        )

        return files
