const ja = {
  boards: '図の一覧', none: 'まだ図がありません', noneHow: 'エージェントに「talkboard で図にして」と頼むと、ここに並びます。',
  open: (n: number) => `コメント ${n}`, answered: (n: number) => `返事あり ${n}`,
  remove: '削除', removeAsk: (title: string) => `「${title}」を削除しますか？`, removeNote: '一覧から消えます。あとで要るようになったら、エージェントに頼めば、図もコメントも元に戻せます。', cancel: 'やめる', removeFailed: '削除できませんでした',
  latest: '（最新）', version: (n: number) => `第 ${n} 版`, changed: (n: number, at: number) => `変わった所を見る ${at ? `${at}/` : ''}${n}`,
  watching: 'エージェントが待っています', noticed: 'エージェントがコメントを読みました', away: 'エージェントは今いません。送ると、次に来たとき読みます',
  talk: (n: number) => `コメント ${n}`, hint: '図の中の気になる物を押すと、そこにコメントできます。', whole: '図全体', wholeAsk: '図全体にコメントする',
  ask: 'コメント', placeholder: '例: ここが分からない。なぜ 2 つに分けた？', reply: '続けて書く', send: '送る', keep: 'あとで送る', sendAll: (n: number) => `まとめて送る ${n}`, kept: 'まだ送っていないコメント', drop: '消す',
  close: '閉じる', you: 'あなた', agent: 'エージェント', unread: '送りました', read: '読まれました', settle: '解決にする', reopen: '解決を取り消す', settled: (n: number) => `解決したコメント ${n}`,
  gone: (n: number) => `今の図には無い物（第 ${n} 版へのコメント）`, failed: '送れませんでした。書いた文は残してあります', lost: 'つながりません。つなぎ直しています', missing: 'この図は削除されたか、まだありません', key: '鍵が要ります。talkboard url が出すアドレスから開いてください',
}
const en: typeof ja = {
  boards: 'Boards', none: 'No boards yet', noneHow: 'Ask your agent to “draw it with talkboard” and the board shows up here.',
  open: (n) => `Comments ${n}`, answered: (n) => `Replies ${n}`,
  remove: 'Delete', removeAsk: (title) => `Delete “${title}”?`, removeNote: 'It leaves this list. If you need it again, your agent can bring back the board and its comments.', cancel: 'Cancel', removeFailed: 'Not deleted',
  latest: ' (latest)', version: (n) => `Version ${n}`, changed: (n, at) => `See changes ${at ? `${at}/` : ''}${n}`,
  watching: 'Your agent is waiting', noticed: 'Your agent has read your comments', away: 'Your agent is away and will read this when it is back',
  talk: (n) => `Comments ${n}`, hint: 'Tap anything in the picture to comment on it.', whole: 'Whole board', wholeAsk: 'Comment on the whole board',
  ask: 'Comment', placeholder: 'e.g. I don’t get this. Why two of them?', reply: 'Add to this', send: 'Send', keep: 'Send later', sendAll: (n) => `Send all ${n}`, kept: 'Not sent yet', drop: 'Delete',
  close: 'Close', you: 'You', agent: 'Agent', unread: 'Sent', read: 'Read', settle: 'Resolve', reopen: 'Reopen', settled: (n) => `Resolved ${n}`,
  gone: (n) => `No longer on the board (from version ${n})`, failed: 'Not sent. Your text is still here', lost: 'Connection lost. Reconnecting', missing: 'This board was deleted or does not exist yet', key: 'This needs a key. Open the address that talkboard url prints',
}
const lang = navigator.language.startsWith('ja') ? 'ja' : 'en'
document.documentElement.lang = lang
export const t = lang === 'ja' ? ja : en
