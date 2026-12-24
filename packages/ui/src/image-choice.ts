import {
  imageAssetFromBlob,
  pickImageFiles,
  raiseImageNotice,
  type Editor,
  type ImageAssetInput,
} from '@vector-studio/react';

/**
 * The panels' "Choose image…" (V32-H3): opens the file chooser and reads the first chosen file as
 * an image. Null when none was chosen or, after the image notice, when it is no supported image.
 * Call it from a click, whose user activation the chooser needs. `pick` is for tests.
 */
export async function chooseImageAsset(
  editor: Editor,
  pick: () => ReturnType<typeof pickImageFiles> = () => pickImageFiles(),
): Promise<ImageAssetInput | null> {
  const file = (await pick())[0];
  if (file === undefined) return null;
  const asset = await imageAssetFromBlob(file).catch(() => null);
  if (asset === null) raiseImageNotice(editor, [file.name]);
  return asset;
}
