export type Lang = 'de' | 'en'
const de = {
  tagline: 'Schieb sechs Kugeln in den Abgrund.',
  playAi: 'Gegen die KI', playOnline: 'Online mit Freund', guide: 'So geht’s', settings: 'Einstellungen', back: 'Zurück', close: 'Schließen',
  level: 'Stärke der KI', start: 'Spiel starten', layout: 'Aufstellung', daisy: 'Blüten', classic: 'Klassisch', stone: 'Deine Kugeln',
  black: 'Onyx', white: 'Perle', random: 'Zufall', blackFirst: 'Onyx beginnt.',
  l1: 'Funke', l2: 'Glut', l3: 'Flamme', l4: 'Inferno', l5: 'Hexodus',
  d1: 'Spielt drauflos und übersieht viel. Zum Lernen.', d2: 'Sieht deine nächste Antwort, patzt aber manchmal.', d3: 'Rechnet drei Züge weit. Ein ernster Gegner.', d4: 'Rechnet vier Züge weit und macht keine Fehler.', d5: 'Die volle Suche. Viel Glück.',
  name: 'Dein Name', namePh: 'Name', create: 'Einladung erstellen', or: 'oder mit Code beitreten', code: 'Code', join: 'Beitreten',
  waiting: 'Warte auf deinen Freund', waitingText: 'Schick ihm den Link. Sobald er ihn öffnet, geht es los.', share: 'Link teilen', copied: 'Link kopiert', cancel: 'Abbrechen',
  invited: 'Du wirst herausgefordert', invitedText: 'Sag kurz, wie du heißt, dann geht es los.', shareText: 'Spiel mit mir Hexodus:',
  you: 'Du', opponent: 'Gegner', yourTurn: 'am Zug', thinks: 'überlegt', wait: 'wartet', offline: 'nicht verbunden', lost: 'Verbindung unterbrochen. Neuer Versuch läuft.', elsewhere: 'Die Partie läuft in einem anderen Tab weiter.', rejoining: 'Du kommst zurück in deine Partie.',
  away: 'Dein Gegner ist weg. Er hat 3 Minuten, um zurückzukommen.', backAgain: 'Dein Gegner ist wieder da.', claim: 'Sieg beanspruchen',
  win: 'Sieg', lose: 'Niederlage', draw: 'Remis', winGoal: 'Sechs Kugeln im Abgrund. Das Brett gehört dir.', loseGoal: 'Sechs deiner Kugeln sind gefallen.',
  resignWin: 'Dein Gegner hat aufgegeben.', resignLose: 'Du hast aufgegeben.', awayWin: 'Dein Gegner ist nicht zurückgekommen.', awayLose: 'Du warst zu lange weg.',
  repetition: 'Dieselbe Stellung kam zum dritten Mal.', quiet: '100 Züge je Seite ohne gefallene Kugel.',
  again: 'Noch eine Partie', rematch: 'Revanche', rematchAsk: 'Dein Gegner will Revanche.', rematchSent: 'Revanche angeboten …', left: 'Dein Gegner ist gegangen.', menu: 'Menü', look: 'Brett ansehen',
  resign: 'Aufgeben', resignSure: 'Partie wirklich aufgeben?', leaveSure: 'Partie verlassen? Sie gilt dann als verloren.', yes: 'Ja', no: 'Weiterspielen', undo: 'Zug zurück', camera: 'Ansicht zurücksetzen', sound: 'Ton', soundOff: 'Ton aus',
  quality: 'Grafik', auto: 'Auto', low: 'Niedrig', medium: 'Mittel', high: 'Hoch', ultra: 'Ultra', volume: 'Lautstärke', language: 'Sprache',
  errNoRoom: 'Diesen Raum gibt es nicht mehr.', errRoomFull: 'Hier spielen schon zwei.', errVersion: 'Es gibt eine neue Version. Bitte lade die Seite neu.', errTooMany: 'Zu viele offene Räume. Versuch es später noch einmal.', errConnect: 'Der Server ist nicht erreichbar.', reload: 'Neu laden',
  update: 'Neue Version verfügbar', install: 'Installieren', imprint: 'Impressum', privacy: 'Datenschutz', board: 'Spielbrett',
  g1t: 'Ziehen', g1: 'Tippe eine deiner dunklen Kugeln an und dann das leuchtende Feld davor. Steht eine Reihe dahinter, zieht sie mit: bis zu drei Kugeln auf einmal.',
  g2t: 'Seitwärts', g2: 'Wische über zwei oder drei Kugeln in einer Reihe. Dann tippe schräg daneben: Die ganze Reihe rückt zur Seite, wenn dort alles frei ist.',
  g3t: 'Schieben', g3: 'Bist du in der Überzahl, schiebst du: zwei gegen eine, drei gegen eine oder zwei. Wähle deine Reihe und tippe die helle Kugel davor an.',
  g4t: 'In den Abgrund', g4: 'Hinter dieser hellen Kugel ist das Brett zu Ende. Schieb sie hinaus. Wer zuerst sechs versenkt, gewinnt.',
  gNot: 'Guter Zug, aber hier ist etwas anderes gemeint. Noch einmal.', gDone: 'Mehr Regeln gibt es nicht.', gPlay: 'Erste Partie spielen', skip: 'Überspringen', step: 'Schritt',
}
export type Key = keyof typeof de
const en: Record<Key, string> = {
  tagline: 'Push six marbles into the abyss.',
  playAi: 'Play the AI', playOnline: 'Play a friend online', guide: 'How to play', settings: 'Settings', back: 'Back', close: 'Close',
  level: 'AI strength', start: 'Start game', layout: 'Layout', daisy: 'Daisies', classic: 'Classic', stone: 'Your marbles',
  black: 'Onyx', white: 'Pearl', random: 'Random', blackFirst: 'Onyx moves first.',
  l1: 'Spark', l2: 'Ember', l3: 'Flame', l4: 'Inferno', l5: 'Hexodus',
  d1: 'Plays on instinct and misses a lot. Good for learning.', d2: 'Sees your next answer, but slips now and then.', d3: 'Looks three moves ahead. A serious opponent.', d4: 'Looks four moves ahead and makes no mistakes.', d5: 'The full search. Good luck.',
  name: 'Your name', namePh: 'Name', create: 'Create invitation', or: 'or join with a code', code: 'Code', join: 'Join',
  waiting: 'Waiting for your friend', waitingText: 'Send them the link. The game starts as soon as they open it.', share: 'Share link', copied: 'Link copied', cancel: 'Cancel',
  invited: 'You have been challenged', invitedText: 'Tell us your name and the game begins.', shareText: 'Play Hexodus with me:',
  you: 'You', opponent: 'Opponent', yourTurn: 'to move', thinks: 'thinking', wait: 'waiting', offline: 'disconnected', lost: 'Connection lost. Trying again.', elsewhere: 'The game continues in another tab.', rejoining: 'Taking you back to your game.',
  away: 'Your opponent is gone. They have 3 minutes to come back.', backAgain: 'Your opponent is back.', claim: 'Claim the win',
  win: 'Victory', lose: 'Defeat', draw: 'Draw', winGoal: 'Six marbles in the abyss. The board is yours.', loseGoal: 'Six of your marbles have fallen.',
  resignWin: 'Your opponent resigned.', resignLose: 'You resigned.', awayWin: 'Your opponent did not come back.', awayLose: 'You were away too long.',
  repetition: 'The same position came up for the third time.', quiet: '100 moves each without a marble falling.',
  again: 'Play again', rematch: 'Rematch', rematchAsk: 'Your opponent wants a rematch.', rematchSent: 'Rematch offered …', left: 'Your opponent has left.', menu: 'Menu', look: 'View the board',
  resign: 'Resign', resignSure: 'Really resign this game?', leaveSure: 'Leave the game? It counts as lost.', yes: 'Yes', no: 'Keep playing', undo: 'Undo move', camera: 'Reset view', sound: 'Sound', soundOff: 'Sound off',
  quality: 'Graphics', auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra', volume: 'Volume', language: 'Language',
  errNoRoom: 'This room no longer exists.', errRoomFull: 'Two people are already playing here.', errVersion: 'There is a new version. Please reload the page.', errTooMany: 'Too many open rooms. Try again later.', errConnect: 'The server cannot be reached.', reload: 'Reload',
  update: 'New version available', install: 'Install', imprint: 'Legal notice', privacy: 'Privacy', board: 'Game board',
  g1t: 'Move', g1: 'Tap one of your dark marbles, then the glowing cell in front of it. If a line stands behind it, it moves along: up to three marbles at once.',
  g2t: 'Sidestep', g2: 'Swipe across two or three marbles in a line. Then tap beside them: the whole line shifts sideways if every cell there is free.',
  g3t: 'Push', g3: 'With more marbles than your opponent you push: two against one, three against one or two. Pick your line and tap the light marble in front.',
  g4t: 'Into the abyss', g4: 'The board ends behind this light marble. Push it over. Whoever sinks six first wins.',
  gNot: 'A fine move, but not the one meant here. Try again.', gDone: 'That is all there is to it.', gPlay: 'Play your first game', skip: 'Skip', step: 'Step',
}
let lang: Lang = 'de'
export const setLang = (l: Lang): void => {
  lang = l
  document.documentElement.lang = l
}
export const getLang = (): Lang => lang
export const t = (k: Key): string => (lang === 'de' ? de : en)[k]
export const guessLang = (): Lang => ((navigator.languages ?? [navigator.language]).some((l) => l?.toLowerCase().startsWith('de')) ? 'de' : 'en')
