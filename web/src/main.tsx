import '@astryxdesign/core/reset.css'
import '@astryxdesign/core/astryx.css'
import { Theme } from '@astryxdesign/core/theme'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './themes/talkboard/talkboard.css'
import { talkboardTheme } from './themes/talkboard/talkboard.js'
import './app.css'
import { BoardPage } from './BoardPage.tsx'
import { Home, Trash } from './Home.tsx'

const slug = decodeURIComponent(location.pathname.slice(1))
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Theme theme={talkboardTheme}>{slug ? <BoardPage slug={slug} /> : new URLSearchParams(location.search).has('trash') ? <Trash /> : <Home />}</Theme>
  </StrictMode>,
)
