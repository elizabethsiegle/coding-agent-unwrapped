import { CardFrame, Headline, Sub, type UnwrappedCardProps } from "./CardFrame"

/**
 * The spec's word-count card needs checkpoint transcripts, and no transcript text reaches this
 * page: the profile carries none, and /me/recap and /me/activity do not expose prompt bodies.
 * A deck that promises checkable numbers cannot invent this one, so the card says so instead.
 */
export function WordsCard({ profile }: UnwrappedCardProps) {
  return (
    <CardFrame
      label="Words"
      index={5}
      mark="circle"
      colour="slate"
      proof={
        <span data-testid="words-proof">
          No source. Word counts and quoted prompts need checkpoint transcripts, which are not
          available to this page, so nothing is counted here.
        </span>
      }
    >
      <Headline>Your words are not in this deck.</Headline>

      <Sub>
        What you typed lives in your checkpoint transcripts. This page reads /me/recap and
        /me/activity, and neither carries prompt text, so there is nothing here to rank. The deck
        would rather hold an empty frame than a number it cannot show you the source of.
      </Sub>

      <p className="border border-dashed border-subtle px-4 py-6 font-mono text-note leading-6 text-muted">
        Reserved for {profile.handle}&apos;s most-typed words and one quoted prompt, once transcript
        text has a source this page is allowed to read. Quoted prompts stay on the deck and out of
        any export.
      </p>
    </CardFrame>
  )
}
