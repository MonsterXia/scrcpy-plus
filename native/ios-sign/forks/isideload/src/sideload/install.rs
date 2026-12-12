use idevice::{
    IdeviceError, IdeviceService, RsdService,
    afc::{AfcClient, errors::AfcError},
    installation_proxy::{InstallationProxyClient, InstallationProxyError},
    provider::{IdeviceProvider, RsdProvider},
    rsd::RsdHandshake,
};
use plist_macro::plist;
use rootcause::option_ext::OptionExt;
use rootcause::prelude::*;

use crate::SideloadError as Error;
use std::pin::Pin;
use std::{future::Future, path::Path};

const AFC_UPLOAD_CHUNK_SIZE: usize = if cfg!(target_arch = "wasm32") {
    8 * 1024
} else {
    1024 * 1024
};

/// Installs an ***already signed*** app onto your device.
/// To sign and install an app, see [`crate::sideload::sideload_app`]
pub async fn install_app(
    provider: &impl IdeviceProvider,
    app_path: &Path,
    progress_callback: impl Fn(u64) + Send + Sync,
) -> Result<(), Report> {
    let mut afc_client = AfcClient::connect(provider)
        .await
        .map_err(Error::IdeviceError)?;

    install_staged(
        &mut afc_client,
        InstallationProxyClient::connect(provider),
        app_path,
        progress_callback,
        None,
    )
    .await
}

/// Installs an ***already signed*** app onto your device.
/// To sign and install an app, see [`crate::sideload::sideload_app`]
pub async fn install_app_rsd(
    provider: &mut impl RsdProvider,
    handshake: &mut RsdHandshake,
    app_path: &Path,
    progress_callback: impl Fn(u64) + Send + Sync,
) -> Result<(), Report> {
    let mut afc_client = AfcClient::connect_rsd(provider, handshake)
        .await
        .map_err(Error::IdeviceError)?;

    install_staged(
        &mut afc_client,
        InstallationProxyClient::connect_rsd(provider, handshake),
        app_path,
        progress_callback,
        None,
    )
    .await
}

/// Keep the signed bundle name, but give every attempt its own AFC parent.
/// A journal is private to one host profile and device. Its contents are
/// diagnostic only and never authorize removal of a previous attempt.
pub async fn install_staged(
    afc: &mut AfcClient,
    connect_proxy: impl Future<Output = Result<InstallationProxyClient, IdeviceError>>,
    app_path: &Path,
    progress_callback: impl Fn(u64) + Send + Sync,
    journal: Option<&Path>,
) -> Result<(), Report> {
    use std::io::Write;
    let id = uuid::Uuid::new_v4();
    let root = format!("PublicStaging/scrcpy-plus-{id}");
    let name = app_path.file_name().ok_or_report()?.to_string_lossy();
    let dir = format!("{root}/{name}");
    let total_size = get_dir_size(app_path).unwrap_or(1) as f64;
    let mut record = None;
    // Never reuse or remove a parent whose creation was not acknowledged.
    afc.mk_dir(&root).await.map_err(Error::IdeviceError)?;
    let mut can_remove = true;
    let result: Result<(), Report> = async {
        if let Some(journal) = journal {
            let path = journal.join(format!("{id}.uploading"));
            let mut file = std::fs::File::create_new(&path)?;
            record = Some(path);
            file.write_all(dir.as_bytes())?;
            file.sync_all()?;
        }
        let mut uploaded = 0;
        let cb = |progress: f64| progress_callback((progress * 70.0) as u64);
        afc_upload_dir(afc, app_path, &dir, &cb, &mut uploaded, total_size).await?;
        let mut proxy = connect_proxy.await.map_err(Error::IdeviceError)?;
        if let Some(path) = &mut record {
            let pending = path.with_extension("pending");
            std::fs::rename(&*path, &pending)?;
            *path = pending;
        }
        let options = plist!(dict { "PackageType": "Developer" });
        let outcome = proxy
            .install_with_callback(
                dir,
                Some(plist::Value::Dictionary(options)),
                async |(percentage, _)| {
                    progress_callback((70.0 + 0.3 * percentage as f64) as u64);
                },
                (),
            )
            .await;
        // A broken connection may mean the installer is still reading the
        // upload. Keep both the bundle and the pending record in that case.
        can_remove = matches!(
            outcome,
            Ok(())
                | Err(IdeviceError::InstallationProxy(
                    InstallationProxyError::OperationFailed(_)
                ))
                // read_plist translates explicit Error dictionaries before
                // the installation service can read ErrorDescription.
                | Err(IdeviceError::UnknownErrorType(_)
                    | IdeviceError::ApplicationVerificationFailed(_)
                    | IdeviceError::DeviceLocked
                    | IdeviceError::DeveloperModeNotEnabled
                    | IdeviceError::CanceledByUser
                    | IdeviceError::InternalError(_)
                    | IdeviceError::MalformedCommand
                    | IdeviceError::GetProhibited
                    | IdeviceError::InvalidHostID
                    | IdeviceError::SessionInactive)
        );
        outcome.map_err(Error::IdeviceError)?;
        Ok(())
    }
    .await;

    if can_remove {
        let cleanup =
            tokio::time::timeout(std::time::Duration::from_secs(5), afc.remove_all(&root)).await;
        if matches!(
            cleanup,
            Ok(Ok(()) | Err(IdeviceError::Afc(AfcError::ObjectNotFound)))
        ) {
            if let Some(path) = record {
                let _ = std::fs::remove_file(path);
            }
        } else {
            tracing::warn!("AFC staging cleanup was not confirmed");
        }
    }
    result
}

fn get_dir_size(path: &Path) -> Result<u64, Report> {
    let mut size = 0;
    for entry in isideload_vfs::fs::read_dir(path)? {
        let entry = entry?;
        let path = entry.path();
        let meta = isideload_vfs::fs::metadata(&path)?;
        if meta.is_dir() {
            size += get_dir_size(&path)?;
        } else {
            size += meta.len();
        }
    }
    Ok(size)
}

fn afc_upload_dir<'a>(
    afc_client: &'a mut AfcClient,
    path: &'a Path,
    afc_path: &'a str,
    cb: &'a (dyn Fn(f64) + Send + Sync),
    uploaded: &'a mut u64,
    total: f64,
) -> Pin<Box<dyn Future<Output = Result<(), Report>> + Send + 'a>> {
    Box::pin(async move {
        let entries = isideload_vfs::fs::read_dir(path)?;
        afc_client
            .mk_dir(afc_path)
            .await
            .map_err(Error::IdeviceError)?;

        for entry in entries {
            let entry = entry?;
            let path = entry.path();
            if isideload_vfs::fs::metadata(&path)?.is_dir() {
                let new_afc_path = format!(
                    "{}/{}",
                    afc_path,
                    path.file_name().ok_or_report()?.to_string_lossy()
                );
                afc_upload_dir(afc_client, &path, &new_afc_path, cb, uploaded, total).await?;
            } else {
                let mut file_handle = afc_client
                    .open(
                        format!(
                            "{}/{}",
                            afc_path,
                            path.file_name().ok_or_report()?.to_string_lossy()
                        ),
                        idevice::afc::opcode::AfcFopenMode::WrOnly,
                    )
                    .await
                    .map_err(Error::IdeviceError)?;

                let bytes = isideload_vfs::fs::read(&path)?;
                for chunk in bytes.chunks(AFC_UPLOAD_CHUNK_SIZE) {
                    file_handle
                        .write_entire(chunk)
                        .await
                        .map_err(Error::IdeviceError)?;
                    *uploaded += chunk.len() as u64;
                    cb(*uploaded as f64 / total);
                }
                file_handle.close().await.map_err(Error::IdeviceError)?;
            }
        }
        Ok(())
    })
}
