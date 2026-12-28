import {defineTheme} from '@astryxdesign/core/theme';
import {neutralTheme} from '@astryxdesign/theme-neutral';

/**
 * The frame around a board stays quiet: white paper, ink, one gray ground.
 * Shu (vermilion) is the ink a Japanese editor corrects with. Here it marks only what the person said, and sending it.
 * The agent's words are indigo. The same two colours are used for the marks on the board (board/board.css).
 */
export const talkboardTheme = defineTheme({
  name: 'talkboard',
  extends: neutralTheme,
  typography: {
    scale: {base: 16, ratio: 1.15},
    body: {family: 'talkboard letters', fallbacks: "'talkboard marks', 'talkboard', sans-serif"},
    heading: {family: 'talkboard letters', fallbacks: "'talkboard marks', 'talkboard', sans-serif"},
  },
  tokens: {
    '--color-text-primary': ['#1D2329', '#E8EBEE'],
    '--color-text-secondary': ['#56616B', '#A9B3BC'],
    '--color-border': ['#D5DBE0', '#3A424A'],
    '--color-background-body': ['#FFFFFF', '#1B1F24'],
    '--color-background-surface': ['#FFFFFF', '#1B1F24'],
    '--color-background-card': ['#FFFFFF', '#1B1F24'],
    '--color-background-muted': ['#F1F4F6', '#23282E'],
    '--color-accent': ['#CF3A24', '#FF7A63'],
    '--color-text-accent': ['#C23520', '#FF7A63'],
    '--color-on-accent': ['#FFFFFF', '#1B1F24'],
    '--font-weight-medium': '400',
    '--font-weight-semibold': '700',
    '--size-element-lg': '44px',
  },
});
