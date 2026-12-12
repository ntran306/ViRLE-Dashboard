// A CSV file's bytes: a UTF-8 BOM (so Excel reads it as UTF-8) then the text. No DOM: tests use it too.

export const BOM = '﻿';

export function csvBlob(text: string): Blob {
  return new Blob([BOM, text], { type: 'text/csv;charset=utf-8' });
}
