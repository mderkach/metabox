import type { ConnectionRow, ConnectionSourceLabel } from '@entities/Connection';

import { MIME, type ExportFormat } from '../model/ConnectionExport.constants';
import { toExportBody } from './ConnectionExport.serialize';

/** `2026-09-13T15:04:05` is ISO without milliseconds and zone: a file name, not a timestamp. */
const ISO_SECONDS_LENGTH = 19;

/**
 * Exports filtered connections client-side via Blob URL. Appends the anchor to the document
 * and revokes the URL on the next animation frame so Firefox starts reading before cleanup.
 */
export function downloadConnections(
  rows: ConnectionRow[],
  format: ExportFormat,
  stamp: Date,
  sourceLabel: ConnectionSourceLabel
) {
  const body = toExportBody(rows, format, sourceLabel);
  // react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke -- the revoke is in the frame below, beyond the rule's analysis boundary
  const url = URL.createObjectURL(new Blob([body], { type: MIME[format] }));
  const link = document.createElement('a');

  link.href = url;
  link.download = `metabox-connections-${stamp.toISOString().slice(0, ISO_SECONDS_LENGTH).replaceAll(':', '-')}.${format}`;
  link.hidden = true;
  document.body.append(link);
  link.click();

  globalThis.requestAnimationFrame(function releaseBlob() {
    link.remove();
    URL.revokeObjectURL(url);
  });
}
