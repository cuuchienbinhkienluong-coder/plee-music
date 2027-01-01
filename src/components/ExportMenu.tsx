import { FileDown, FileJson, FileText, Printer } from 'lucide-react';
import { printSheet, saveList, type ListFormat } from '../lib/exportList';
import { inApp } from '../lib/native';
import { toast } from '../lib/store';
import type { Track } from '../lib/types';
import { Menu } from './ui';

/** "Export" on an album or a playlist: save it as an M3U8, XSPF or JSPF file, or print it (or save it as a PDF) as a track sheet. */
export default function ExportMenu({ title, by, tracks, className }: { title: string; /** Whose it is, for the sheet's heading. */ by: string; tracks: Track[]; className: string }) {
  const save = (f: ListFormat) => {
    if (!tracks.length) return toast('There are no songs to export', 'info');
    toast(`Saved as ${saveList(f, title, tracks)}`, 'ok');
  };
  return (
    <Menu
      label={`Export ${title}`}
      align="left"
      triggerClass={className}
      items={[
        { label: 'M3U8 playlist file', icon: <FileDown />, onSelect: () => save('m3u8') },
        { label: 'XSPF playlist file', icon: <FileText />, onSelect: () => save('xspf') },
        { label: 'JSPF playlist file', icon: <FileJson />, onSelect: () => save('jspf') },
        {
          label: 'Print or save as PDF',
          icon: <Printer />,
          // The Android app's web view has no print box of its own.
          onSelect: () => (!tracks.length ? toast('There are no songs to print', 'info') : inApp ? toast('Printing needs a browser: open Plee Music in Chrome to print or save a PDF', 'info') : printSheet(title, by, tracks)),
        },
      ]}
    >
      <FileDown className="h-[18px] w-[18px]" /> Export
    </Menu>
  );
}
