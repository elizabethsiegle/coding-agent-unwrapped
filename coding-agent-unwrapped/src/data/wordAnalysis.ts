export interface WordCount {
  term: string
  count: number
  sessions: number
}

export interface WordAnalysis {
  sessions: number
  turns: number
  excerpts: number
  since: string
  until: string
  words: WordCount[]
  observation: string | null
  model: string | null
}
