import base64
import binascii
from io import BytesIO

from fastapi import HTTPException
from PIL import Image, ImageOps

from .config import PHOTO_BYTES


def listing_photo(encoded):
    try:
        raw = base64.b64decode(encoded, validate=True)
        if len(raw) > PHOTO_BYTES:
            raise ValueError()
        with Image.open(BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]) as image:
            if image.width * image.height > 16_000_000:
                raise ValueError()
            image = ImageOps.exif_transpose(image).convert("RGB")
            image.thumbnail((1600, 1600))
            output = BytesIO()
            image.save(output, "JPEG", quality=85)
            return output.getvalue()
    except (ValueError, OSError, binascii.Error, Image.DecompressionBombError):
        raise HTTPException(
            422, "Choose a PNG, JPEG or WebP under 3 MB and 16 megapixels."
        ) from None
