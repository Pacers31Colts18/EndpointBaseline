/**
 * Excel runs a cell that starts with = + - or @ as a formula, and imported files are untrusted,
 * so those cells get a leading quote. Plain numbers such as -1 are left alone.
 */
function cell(value: string): string {
  const text = /^[=+\-@\t\r]/.test(value) && !/^[+-]?\d+(\.\d+)?$/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Turns rows of text into CSV, with a byte order mark so Excel reads it as UTF-8. */
export function toCsv(rows: string[][]): string {
  return `﻿${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}
