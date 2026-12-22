import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { uploadManager } from '#lib/managers/upload-manager.svelte.ts';
import { addAssetsToAlbumsMutation } from '#lib/queries/album.query.ts';
import { executeMutation } from '#lib/queries/client.ts';
import { uploadAssetsStore } from '#lib/stores/upload.ts';
import { UploadState } from '#lib/types.ts';
import { uploadRequest } from '#lib/utils.ts';
import { chunkedUpload, shouldUseChunkedUpload } from '#lib/utils/chunked-upload.ts';
import { ExecutorQueue } from '#lib/utils/executor-queue.ts';
import { asQueryString } from '#lib/utils/shared-links.ts';
import { makeUploadThumbnail } from '#lib/utils/upload-thumbnail.ts';
import { getVideoDuration, isVideoTooLong } from '#lib/utils/video-cap.ts';
import {
  AssetMediaStatus,
  AssetUploadAction,
  AssetVisibility,
  checkBulkUpload,
  getBaseUrl,
  type AssetMediaResponseDto,
} from '@immich/sdk';
import { toastManager } from '@immich/ui';
import { tick } from 'svelte';
import { t, type MessageFormatter } from 'svelte-i18n';
import { get } from 'svelte/store';
import { handleError } from './handle-error';

export const uploadExecutionQueue = new ExecutorQueue({ concurrency: 2 });

type FilePickerParam = { multiple?: boolean; extensions?: string[] };
type FileUploadParam = { multiple?: boolean; albumId?: string };

export const openFilePicker = async (options: FilePickerParam = {}) => {
  const { multiple = true, extensions } = options;

  return new Promise<File[]>((resolve, reject) => {
    try {
      const fileSelector = document.createElement('input');

      fileSelector.type = 'file';
      fileSelector.multiple = multiple;

      if (extensions) {
        fileSelector.accept = extensions.join(',');
      }

      fileSelector.addEventListener(
        'change',
        (e: Event) => {
          fileSelector.remove();

          const target = e.target as HTMLInputElement;
          if (!target.files) {
            return;
          }

          const files = Array.from(target.files);
          resolve(files);
        },
        { passive: true },
      );

      fileSelector.addEventListener('cancel', () => fileSelector.remove(), { passive: true });

      // Safari requires the file selector to be mounted
      fileSelector.hidden = true;
      document.body.append(fileSelector);
      fileSelector.click();
    } catch (error) {
      console.log('Error selecting file', error);
      reject(error);
    }
  });
};

export const openFileUploadDialog = async (options: FileUploadParam = {}) => {
  const { albumId, multiple = true } = options;
  const extensions = uploadManager.getExtensions();
  const files = await openFilePicker({
    multiple,
    extensions,
  });

  return fileUploadHandler({ files, albumId });
};

type FileUploadHandlerParams = Omit<FileUploaderParams, 'deviceAssetId' | 'assetFile'> & {
  files: File[];
};

export const fileUploadHandler = async ({
  files,
  albumId,
  isLockedAssets = false,
}: FileUploadHandlerParams): Promise<string[]> => {
  const extensions = uploadManager.getExtensions();
  const $t = get(t);
  const promises = [];
  for (const file of files) {
    const name = file.name.toLowerCase();
    if (!extensions.some((extension) => name.endsWith(extension))) {
      toastManager.warning($t('unsupported_file_type', { values: { file: file.name, type: file.type } }), {
        timeout: 10_000,
      });
      continue;
    }

    // Gallery (2026-12-22): the 2-minute video cap — read the clip's length when it is picked and refuse a
    // longer one with a message naming the fix (trim it in Photos), before anything is sent. A length the
    // browser cannot read is allowed through.
    const duration = await getVideoDuration(file);
    if (isVideoTooLong(duration)) {
      toastManager.warning($t('upload_video_too_long'));
      continue;
    }

    const deviceAssetId = getDeviceAssetId(file);
    uploadAssetsStore.addItem({ id: deviceAssetId, file, albumId });
    promises.push(
      uploadExecutionQueue.addTask(() =>
        uploadFile({ deviceAssetId, assetFile: file, albumId, isLockedAssets, duration }),
      ),
    );
  }

  const results = await Promise.all(promises);
  return results.filter((result): result is string => !!result);
};

function getDeviceAssetId(asset: File) {
  return 'web-' + asset.name + '-' + asset.lastModified;
}

export function hashFile(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const worker = new Worker(new URL('../workers/hash-file.ts', import.meta.url), { type: 'module' });

    worker.addEventListener('message', ({ data }: MessageEvent<{ result?: string; error?: string }>) => {
      worker.terminate();

      if (data.error) {
        reject(new Error(data.error));
      } else {
        resolve(data.result!);
      }
    });

    worker.addEventListener('error', (event) => {
      worker.terminate();

      reject(new Error(event.message));
    });

    worker.postMessage(file);
  });
}

type FileUploaderParams = {
  assetFile: File;
  albumId?: string;
  replaceAssetId?: string;
  isLockedAssets?: boolean;
  // TODO rework the asset uploader and remove this
  deviceAssetId: string;
  /** Length in seconds, read when a video is picked (the 2-minute cap's reading). */
  duration?: number;
};

type UploadedResponse = { id: string; status: AssetMediaStatus; isTrashed?: boolean };

/** The part both upload paths share once the asset exists: album add, counters and the item's final state. */
async function finishUploadedFile(
  deviceAssetId: string,
  responseData: UploadedResponse,
  albumId: string | undefined,
  $t: MessageFormatter,
): Promise<string> {
  if (responseData.status === AssetMediaStatus.Duplicate) {
    uploadAssetsStore.track('duplicate');
  } else {
    uploadAssetsStore.track('success');
  }

  if (albumId && !authManager.isSharedLink) {
    uploadAssetsStore.updateItem(deviceAssetId, { message: $t('asset_adding_to_album') });
    await executeMutation(() => addAssetsToAlbumsMutation({ notify: false }), {
      albumIds: [albumId],
      assetIds: [responseData.id],
    });
    uploadAssetsStore.updateItem(deviceAssetId, { message: $t('asset_added_to_album') });
  }

  uploadAssetsStore.updateItem(deviceAssetId, {
    state: responseData.status === AssetMediaStatus.Duplicate ? UploadState.DUPLICATED : UploadState.DONE,
    assetId: responseData.id,
    isTrashed: responseData.isTrashed,
  });

  if (responseData.status !== AssetMediaStatus.Duplicate) {
    setTimeout(() => {
      uploadAssetsStore.removeItem(deviceAssetId);
    }, 1000);
  }

  return responseData.id;
}

/**
Gallery (2026-12-22): files larger than 8 MiB go up in pieces, so a locked phone or a dropped connection can
continue from what the server already has; everything else (and shared-link uploads) keeps today's request.
*/
async function uploadFile(params: FileUploaderParams): Promise<string | undefined> {
  if (!authManager.isSharedLink && shouldUseChunkedUpload(params.assetFile)) {
    return chunkedFileUploader(params);
  }

  return fileUploader(params);
}

async function chunkedFileUploader({
  assetFile,
  deviceAssetId,
  albumId,
  isLockedAssets = false,
  duration,
}: FileUploaderParams): Promise<string | undefined> {
  const $t = get(t);
  const wasInitiallyLoggedIn = !!authManager.authenticated;

  uploadAssetsStore.markStarted(deviceAssetId);

  try {
    uploadAssetsStore.updateItem(deviceAssetId, { message: $t('asset_hashing') });
    await tick();

    let checksum: string;
    try {
      checksum = await hashFile(assetFile);
    } catch (error) {
      console.error(`Error calculating sha1 file=${assetFile.name})`, error);
      // the checksum is what names the session and lets a re-picked file resume, so there is nothing to do without it
      throw new Error($t('errors.unable_to_upload_file'));
    }

    // the same duplicate check as a single upload: a file the server already has is never sent
    const {
      results: [checkUploadResult],
    } = await checkBulkUpload({ assetBulkUploadCheckDto: { assets: [{ id: assetFile.name, checksum }] } });

    let responseData: UploadedResponse | undefined;
    if (checkUploadResult && checkUploadResult.action === AssetUploadAction.Reject && checkUploadResult.assetId) {
      responseData = {
        status: AssetMediaStatus.Duplicate,
        id: checkUploadResult.assetId,
        isTrashed: checkUploadResult.isTrashed,
      };
    }

    if (!responseData) {
      uploadAssetsStore.updateItem(deviceAssetId, { message: $t('asset_uploading') });
      // the preview is for the paused reminder only; a format the browser cannot draw simply has none
      const thumbnail = await makeUploadThumbnail(assetFile);
      responseData = await chunkedUpload({
        file: assetFile,
        checksum,
        albumId,
        isLockedAssets,
        durationSeconds: duration,
        thumbnail,
        onProgress: (loaded, total) => uploadAssetsStore.updateProgress(deviceAssetId, loaded, total),
        onPaused: (paused) =>
          uploadAssetsStore.updateItem(deviceAssetId, {
            message: paused ? $t('upload_paused') : $t('asset_uploading'),
          }),
      });
    }

    return await finishUploadedFile(deviceAssetId, responseData, albumId, $t);
  } catch (error) {
    // If the user store no longer holds a user, it means they have logged out
    // In this case don't bother reporting any errors.
    if (wasInitiallyLoggedIn && !authManager.authenticated) {
      return;
    }

    const errorMessage = handleError(error, $t('errors.unable_to_upload_file'));
    uploadAssetsStore.track('error');
    uploadAssetsStore.updateItem(deviceAssetId, { state: UploadState.ERROR, error: errorMessage });
    return;
  }
}

// TODO: should probably use the @api SDK
async function fileUploader({
  assetFile,
  deviceAssetId,
  albumId,
  isLockedAssets = false,
  duration,
}: FileUploaderParams): Promise<string | undefined> {
  const fileCreatedAt = new Date(assetFile.lastModified).toISOString();
  const $t = get(t);
  const wasInitiallyLoggedIn = !!authManager.authenticated;

  uploadAssetsStore.markStarted(deviceAssetId);

  try {
    const formData = new FormData();
    for (const [key, value] of Object.entries({
      fileCreatedAt,
      fileModifiedAt: new Date(assetFile.lastModified).toISOString(),
      isFavorite: 'false',
      assetData: new File([assetFile], assetFile.name),
    })) {
      formData.append(key, value);
    }

    if (duration !== undefined) {
      formData.append('duration', String(Math.round(duration * 1000)));
    }

    if (isLockedAssets) {
      formData.append('visibility', AssetVisibility.Locked);
    }

    let responseData: { id: string; status: AssetMediaStatus; isTrashed?: boolean } | undefined;
    if (!authManager.isSharedLink) {
      uploadAssetsStore.updateItem(deviceAssetId, { message: $t('asset_hashing') });
      await tick();
      try {
        const checksum = await hashFile(assetFile);

        const {
          results: [checkUploadResult],
        } = await checkBulkUpload({ assetBulkUploadCheckDto: { assets: [{ id: assetFile.name, checksum }] } });
        if (checkUploadResult && checkUploadResult.action === AssetUploadAction.Reject && checkUploadResult.assetId) {
          responseData = {
            status: AssetMediaStatus.Duplicate,
            id: checkUploadResult.assetId,
            isTrashed: checkUploadResult.isTrashed,
          };
        }
      } catch (error) {
        console.error(`Error calculating sha1 file=${assetFile.name})`, error);
      }
    }

    if (!responseData) {
      const queryParams = asQueryString(authManager.params);

      uploadAssetsStore.updateItem(deviceAssetId, { message: $t('asset_uploading') });
      const response = await uploadRequest<AssetMediaResponseDto>({
        url: getBaseUrl() + '/assets' + (queryParams ? `?${queryParams}` : ''),
        data: formData,
        onUploadProgress: (event) => uploadAssetsStore.updateProgress(deviceAssetId, event.loaded, event.total),
      });

      if (![200, 201].includes(response.status)) {
        throw new Error($t('errors.unable_to_upload_file'));
      }

      responseData = response.data;
    }

    return await finishUploadedFile(deviceAssetId, responseData, albumId, $t);
  } catch (error) {
    // If the user store no longer holds a user, it means they have logged out
    // In this case don't bother reporting any errors.
    if (wasInitiallyLoggedIn && !authManager.authenticated) {
      return;
    }

    const errorMessage = handleError(error, $t('errors.unable_to_upload_file'));
    uploadAssetsStore.track('error');
    uploadAssetsStore.updateItem(deviceAssetId, { state: UploadState.ERROR, error: errorMessage });
    return;
  }
}
