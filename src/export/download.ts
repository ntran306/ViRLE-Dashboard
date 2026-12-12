// Saving files from the browser: a Blob → a temporary link click. CSVs get a UTF-8 BOM so Excel reads them as UTF-8.

export { BOM, csvBlob } from './csvBlob.ts';

export function saveBlob(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
