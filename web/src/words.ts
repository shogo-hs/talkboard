/** The page speaks plain English to everyone; boards and comments are in whatever language people write. */
export const t = {
  boards: 'Boards', none: 'No boards yet', noneHow: 'Ask your agent to “draw it with talkboard” and the board shows up here.',
  open: (n: number) => `Comments ${n}`, answered: (n: number) => `Replies ${n}`,
  remove: 'Delete', removeAsk: (title: string) => `Delete “${title}”?`, removeNote: 'It leaves this list. If you need it again, your agent can bring back the board and its comments.', cancel: 'Cancel', removeFailed: 'Not deleted',
  rename: 'Rename', renameLabel: 'Name', renameNote: 'Your agent will not overwrite this name. The link stays the same.', save: 'Save', renameFailed: 'Not saved. Try again',
  latest: ' (latest)', version: (n: number) => `Version ${n}`, changed: (n: number, at: number) => `See changes ${at ? `${at}/` : ''}${n}`,
  watching: 'Your agent is waiting', noticed: 'Your agent has read your comments', away: 'Your agent is away and will read this when it is back',
  talk: (n: number) => `Comments ${n}`, hint: 'Tap anything in the picture to comment on it.', whole: 'Whole board', wholeAsk: 'Comment on the whole board',
  ask: 'Comment', placeholder: 'e.g. I don’t get this. Why two of them?', reply: 'Reply', send: 'Send', keep: 'Send later', sendAll: (n: number) => `Send all ${n}`, kept: 'Not sent yet', drop: 'Delete',
  close: 'Close', you: 'You', agent: 'Agent', unread: 'Sent', read: 'Read', settle: 'Resolve', reopen: 'Reopen', settled: (n: number) => `Resolved ${n}`,
  gone: (n: number) => `No longer on the board (from version ${n})`, failed: 'Not sent. Your text is still here', lost: 'Connection lost. Reconnecting', missing: 'This board was deleted or does not exist yet', key: 'This needs a key. Open the address that talkboard url prints',
}
