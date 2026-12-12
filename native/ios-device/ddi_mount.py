"""Route a verified developer image over the selected USB session or its RSD."""
import asyncio

import ddi_images
import image_service


class DeveloperDiskImageNotFoundError(ddi_images.DdiError):
    """No verified image is available for this release."""


class RSDRequiredError(Exception):
    """The Runner must mount on its own USB tunnel before launch."""

    def __init__(self, identifier, product_version):
        super().__init__('Image mounting requires RSD')
        self.identifier = identifier
        self.product_version = product_version


async def ensure_developer_image(lockdown, *, rsd=None) -> None:
    """Keep a mounted DDI. On USB, bind personalization to Runner's verified RSD."""
    from packaging.version import Version

    version = Version(lockdown.product_version)
    needs_rsd = version >= Version('27.0')
    if needs_rsd and not callable(getattr(lockdown, 'start_remote_service', None)):
        raise RSDRequiredError(lockdown.udid, lockdown.product_version)

    try:
        if version < Version('17.0'):
            async with image_service.DeveloperDiskImageMounter(lockdown=lockdown) as service:
                await service.raise_if_cannot_mount()
                release = f'{version.major}.{version.minor}'
                if release not in ddi_images._DEVELOPER_BLOBS:
                    raise DeveloperDiskImageNotFoundError()
                image, signature = await asyncio.to_thread(ddi_images.fetch_developer_ddi, release)
                await service.mount(image, signature)
            return

        cryptex = None
        async with image_service.PersonalizedImageMounter(lockdown=lockdown, rsd=rsd) as service:
            await service.raise_if_cannot_mount()
            if needs_rsd:
                import cryptex_service
                if cryptex_service.uses_cryptex_image(lockdown):
                    cryptex = cryptex_service.CryptexdService(lockdown)
            if cryptex is None:
                files = await asyncio.to_thread(ddi_images.fetch_personalized_ddi)
                await service.mount(*files)
                return

        # Resolve the endpoint after releasing the shim and before fetching.
        await cryptex.check_download()
        restore = await asyncio.to_thread(ddi_images.fetch_cryptex_ddi)
        await cryptex.auto_install_ddi(restore_dir=restore)
    except image_service.AlreadyMountedError:
        # Another client can finish the mount while our download is running.
        return
