/** What the dashboard offers. Claude's names always point to the latest version of each model. */
export const MODELS = [
  { id: 'haiku', name: 'Claude Haiku' },
  { id: 'sonnet', name: 'Claude Sonnet' },
  { id: 'opus', name: 'Claude Opus' },
  { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite' },
  { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash' },
]

export const isGemini = (model: string) => model.startsWith('gemini')
