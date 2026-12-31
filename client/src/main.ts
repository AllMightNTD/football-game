import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/be-vietnam-pro/700.css'
import '@fontsource/be-vietnam-pro/900.css'

const root = document.querySelector<HTMLElement>('#app')!
if (location.pathname !== '/training') document.body.classList.add('city')
if (location.pathname === '/training') {
  document.body.classList.add('training')
  if (import.meta.env.DEV && new URLSearchParams(location.search).get('lab') === 'dribble') {
    void import('./dribble/lab.ts').then(({ showDribbleLab }) => showDribbleLab(root))
  } else {
    void import('./training.ts').then(({ showTraining }) => showTraining(root))
  }
} else if (location.pathname === '/characters') {
  void import('./characters.ts').then(({ showCharacters }) => showCharacters(root))
} else if (location.pathname === '/admin') {
  void import('./admin.ts').then(({ showAdmin }) => showAdmin(root))
} else {
  void import('./lobby.ts').then(({ showLobby }) => showLobby(root))
}
