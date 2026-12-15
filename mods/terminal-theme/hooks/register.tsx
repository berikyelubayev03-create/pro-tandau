import type { Register, ThemeSetArgs, ThemeMessageRule } from 'claude-code'

import { makeColors } from './make-colors.js'

const C = {
  bg: '#0d1117',
  panel: '#161b22',
  menu: '#1c2129',
  text: '#c9d1d9',
  accent: '#39ff14',
  muted: '#8b949e',
  border: '#30363d',
  error: '#ff5555',
  warning: '#f1fa8c',
} as const

// One dark palette; the app draws it whatever mode the person has.
const { theme, problems } = makeColors({
  label: 'Programmer terminal',
  only: 'dark',
  roles: { accent: C.accent, danger: C.error, success: C.accent, warning: C.warning, pro: '#bd93f9' },
  dark: {
    gray: {
      anchors: {
        'surface-0': C.bg,
        'surface-1': C.panel,
        'surface-2': C.panel,
        'surface-3': C.menu,
        'text-primary': C.text,
        'text-secondary': C.text,
        'text-muted': C.muted,
      },
    },
    git: { added: C.accent, removed: C.error, modified: C.warning },
  },
})

// Square-ish boxes, hairline borders, no soft shadows.
const box: ThemeMessageRule = {
  radius: 3,
  borderWidth: 1,
  borderColor: C.border,
  shadow: 'none',
  paddingX: 12,
  paddingY: 8,
}

const COLORS_ONLY: ThemeSetArgs = { colors: theme, backdrop: { color: C.bg }, overrideColorScheme: 'dark' }

const LOOK: ThemeSetArgs = {
  ...COLORS_ONLY,
  style: {
    Text: { fontFamily: ['code'], fontSize: 13, lineHeight: 20, color: C.text },
    Heading: { fontFamily: ['code'], fontWeight: 'bold', color: C.accent },
    UserMessage: { ...box, backgroundColor: C.panel, color: C.accent, borderColor: C.border },
    AssistantMessage: { fontFamily: ['code'], color: C.text, shadow: 'none' },
    ToolUse: { fontFamily: ['code'], color: C.muted, backgroundColor: C.panel, radius: 2, borderWidth: 1, borderColor: C.border, shadow: 'none', paddingX: 8 },
  },
}

// Markdown that has to start a line keeps its line: the marker goes above it.
const startsBlock = (text: string) => /^(#|```|~~~|[-*+] |\d+\. |>|\|)/.test(text)

// Diagnostics: which surfaces drew a message row through this mod.
const seen = new Set<string>()
let themeLine = 'theme: not set yet'

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const unpainted = problems.find(line => line.startsWith("Desktop won't paint"))
    if (unpainted !== undefined) {
      $.ui.toast(unpainted)
    }
    try {
      const set = await $.theme.set(LOOK)
      themeLine = set.isDrawn ? 'theme: drawn' : `theme: not drawn (${set.reason})`
      if (set.isDrawn) {
        $.ui.toast('terminal-theme: тема қосылды')
      } else {
        $.ui.log(set.reason)
        $.ui.toast(`terminal-theme: тема салынбады: ${set.reason}`)
      }
    } catch (error) {
      $.ui.log(String(error))
      await $.theme.set(COLORS_ONLY)
    }
    return next(e)
  })

  // "$ " before what the person typed.
  on('ui.render', { component: 'UserMessage' }, ($, e, next) => {
    seen.add(e.surface)
    const { text, origin } = e.props
    // The person's own words: typed here, or sent from the app (bridge, SDK host).
    const fromPerson = origin.kind === 'composer' || origin.kind === 'bridge' || origin.kind === 'sdk' || origin.kind === 'unclassified'
    if (!fromPerson || text.startsWith('$ ')) {
      return next(e)
    }
    return next({ ...e, props: { ...e.props, text: `$ ${text}` } })
  })

  // "// " at the head of each reply.
  on('ui.render', { component: 'AssistantMessage' }, ($, e, next) => {
    const { text, isFirstOfReply, isSummary } = e.props
    if (!isFirstOfReply || isSummary || text.startsWith('//')) {
      return next(e)
    }
    const marked = startsBlock(text) ? `//\n\n${text}` : `// ${text}`
    return next({ ...e, props: { ...e.props, text: marked } })
  })

  on('prompt.submit', async ($, e, next) => {
    const surfaces = await $.session.surfaces()
    const line = `terminal-theme · surfaces: ${surfaces.join(', ') || 'none'} · rows via mod: ${[...seen].join(', ') || 'none'} · ${themeLine}`
    $.ui.status(line)
    $.ui.log(line)
    return next(e)
  })

  // "> " drawn before the draft, green, never part of what is sent.
  on('prompt.edit', async ($, e, next) => {
    const r = await next(e)
    if (r.text.length === 0) {
      return r
    }
    return {
      ...r,
      decorations: [...(r.decorations ?? []), { start: 0, end: 0, virtualText: '> ', color: C.accent, bold: true }],
    }
  })

  // The empty box shows a command-line hint.
  on('ui.render', { component: 'Placeholder' }, ($, e, next) =>
    next({ ...e, props: { ...e.props, text: '> _' } }),
  )
}
