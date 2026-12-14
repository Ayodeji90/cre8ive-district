import ipaddress
import socket
from urllib.parse import urlparse

import httpx

MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_IMAGE_PIXELS = 25_000_000


def validate_https_url(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise ValueError("Only approved HTTPS URLs may be fetched")

    try:
        addresses = socket.getaddrinfo(parsed.hostname, 443, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise ValueError("Image host could not be resolved") from exc

    for *_, sockaddr in addresses:
        address = ipaddress.ip_address(sockaddr[0])
        if (
            address.is_private
            or address.is_loopback
            or address.is_link_local
            or address.is_reserved
            or address.is_multicast
            or address.is_unspecified
        ):
            raise ValueError("Private or link-local image hosts are not allowed")


async def download_bounded(url: str, timeout_seconds: float = 60.0) -> tuple[bytes, str]:
    validate_https_url(url)
    async with httpx.AsyncClient(
        timeout=httpx.Timeout(timeout_seconds, connect=10.0),
        follow_redirects=False,
    ) as client:
        response = await client.get(url)
        if response.status_code in (301, 302, 303, 307, 308):
            raise ValueError("Redirects are not allowed for provider image downloads")
        response.raise_for_status()
        content_type = response.headers.get("content-type", "").lower()
        content_length = response.headers.get("content-length")
        if content_length and int(content_length) > MAX_IMAGE_BYTES:
            raise ValueError("Image response exceeds the size limit")
        data = response.content
        if len(data) > MAX_IMAGE_BYTES:
            raise ValueError("Image response exceeds the size limit")
        if not content_type.startswith("image/"):
            raise ValueError("Provider response is not an image")
        return data, content_type
