/** The page speaks plain English to everyone; boards and comments are in whatever language people write. */
export const t = {
  boards: 'Boards', none: 'No boards yet', noneHow: 'Ask your agent to “draw it with talkboard” and the board shows up here.',
  open: (n: number) => `Comments ${n}`, news: (n: number) => `New replies ${n}`, fresh: 'New',
  remove: 'Delete', removeAsk: (title: string) => `Move “${title}” to the trash?`, removeNote: 'You can restore it, with its comments, for 3 days. After that it is deleted for good.', removeYes: 'Move to trash', cancel: 'Cancel', removeFailed: 'Not deleted',
  rename: 'Rename', renameLabel: 'Name', renameNote: 'Your agent will not overwrite this name. The link and the ID stay the same.', save: 'Save', renameFailed: 'Not saved. Try again',
  export: 'Export', exportAsk: 'Save this board as one file?', exportNote: 'It opens in a browser without talkboard or a network. Whoever gets the file can read everything on the board, and what is only in its source, such as hidden words and notes in CSS or Mermaid. Comments, replies and older versions are not in it.', exportYes: 'Save file',
  exportPdf: 'PDF', exportHtml: 'Web page (HTML)', exportPdfAsk: 'Save this board as a PDF?', exportPdfNote: (slides: boolean) => `${slides ? 'One page per slide.' : 'The whole board on one long page.'} Comments are not included.`, exportPdfMaking: 'Making the PDF. This takes a few seconds.', exportNoBrowser: 'A PDF needs Chrome or Chromium on the computer where talkboard runs, and it did not start there.',
  exportSize: (bytes: number) => `Size: ${(bytes / 1e6).toFixed(1)} MB.`, exportKept: (n: number) => `Before you hand it on: what a camera or an editor wrote into ${n === 1 ? 'one picture' : `${n} pictures`}, such as the place of a photo, could not be taken out.`, exportFailed: 'The file could not be made.', again: 'Try again',
  id: 'ID', copyId: (id: string) => `Copy ID: ${id}`, copied: 'Copied', copyFailed: 'Not copied',
  favorite: 'Favorite', locked: 'Unstar to delete', favoriteFailed: 'Not changed. Try again',
  trash: 'Trash', trashNone: 'The trash is empty', trashNote: 'Boards stay here for 3 days, then they are deleted for good.', until: (at: string) => `Deletes ${at}`, restore: 'Restore', restoreFailed: 'Not restored. Try again',
  latest: ' (latest)', version: (n: number) => `Version ${n}`, changed: (n: number, at: number) => `See changes ${at ? `${at}/` : ''}${n}`,
  watching: 'Your agent is waiting', noticed: 'Your agent has read your comments', away: 'Your agent is away and will read this when it is back',
  talk: (n: number) => `Comments ${n}`, hint: 'Tap anything in the picture to comment on it.', whole: 'Whole board', wholeAsk: 'Comment on the whole board',
  ask: 'Comment', placeholder: 'e.g. I don’t get this. Why two of them?', reply: 'Reply', send: 'Send', keep: 'Send later', sendAll: (n: number) => `Send all ${n}`, kept: 'Not sent yet', drop: 'Delete',
  close: 'Close', you: 'You', agent: 'Agent', unread: 'Sent', read: 'Read', settle: 'Resolve', reopen: 'Reopen', settled: (n: number) => `Resolved ${n}`,
  gone: (n: number) => `No longer on the board (from version ${n})`, failed: 'Not sent. Your text is still here', lost: 'Connection lost. Reconnecting', missing: 'This board was deleted or does not exist yet', damaged: 'The server cannot read the record of this board. Ask your agent to run talkboard list, which says how to mend it', key: 'This needs a key. Open the address that talkboard url prints',
}
